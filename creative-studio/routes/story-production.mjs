import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { exact, uuid, integer, text, fail, identity, ownerKey } from './vendor/source-project-store.mjs';
import { saveStoryVideoPackage, streamStoryVideoClip } from './story-video-handoff.mjs';
import {
  DEFAULT_PRODUCTION_OPTIONS,
  buildStoryboardScenes,
  decorateLibrary,
  findLibraryStory,
  formatProductionSummary,
  normalizeProductionOptions,
  normalizeSceneCount,
  normalizeShape,
  shapeToOrientation,
} from './story-library.mjs';

const APP = 'creative-studio';
const PREFIX = 'story_source';
const VIDS_BOT_AGENT_ID = 'b00e0000-0000-0000-0000-000000000001';
const NO_WORKER_MSG = 'No Vids worker is online right now — connect a worker or save/edit your story script below.';
const FORBIDDEN_SCOPE_KEYS = ['tenant', 'tenantId', 'owner', 'ownerSub', 'ownerKey', 'userSub', 'principalId', 'issuer', 'workspace'];
const requireCjs = createRequire(import.meta.url);
const iso = value => { const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toISOString() : new Date().toISOString(); };

function checkScopeSpoof(req) {
  for (const key of FORBIDDEN_SCOPE_KEYS) {
    if (req.query?.[key] !== undefined) fail(400, 'source_personal_scope_only');
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body) && req.body[key] !== undefined) {
      fail(400, 'source_personal_scope_only');
    }
  }
  if (req.headers?.['x-oshal-tenant-id'] !== undefined || req.headers?.['x-tenant-id'] !== undefined) {
    fail(400, 'source_personal_scope_only');
  }
}

export async function authorizeStoryAction(ctx, mode, expected) {
  if (!['read', 'execute'].includes(mode)) fail(403, 'story_permission_denied');
  if (JSON.stringify(identity(ctx)) !== JSON.stringify(expected)) fail(403, 'source_actor_changed');
  const authority = await ctx.intent('auth.application', {});
  const p = authority?.principal;
  if (authority?.app !== APP || !p || String(p.id) !== expected.principalId || p.issuer !== expected.issuer || p.subject !== expected.sub || p.tenant !== expected.tenant || p.state !== 'active') {
    fail(403, 'story_permission_denied');
  }
  const perms = ['app.open', mode === 'execute' ? 'legacy.execute' : 'legacy.read'];
  for (const permission of perms) {
    if ((await ctx.authorization?.authorize?.({ permission }))?.allowed !== true) fail(403, 'story_permission_denied');
  }
  if (JSON.stringify(identity(ctx)) !== JSON.stringify(expected)) fail(403, 'source_actor_changed');
}

async function storyTx(ctx, mode, write, fn) {
  const original = identity(ctx);
  const owner = ownerKey(original);
  await authorizeStoryAction(ctx, mode, original);
  const c = await ctx.pool.connect();
  let begun = false;
  try {
    await c.query(write ? 'BEGIN' : 'BEGIN READ ONLY');
    begun = true;
    await c.query("SET LOCAL statement_timeout='5s'");
    await c.query("SET LOCAL lock_timeout='2s'");
    await c.query(`SELECT set_config('${PREFIX}.owner_key',$1,true)`, [owner]);
    if (write) await c.query('SELECT pg_advisory_xact_lock($1::bigint)', [BigInt('0x' + owner.slice(0, 15)).toString()]);
    const out = await fn(c, owner, original);
    await authorizeStoryAction(ctx, mode, original);
    await c.query('COMMIT');
    begun = false;
    return out;
  } catch (error) {
    if (begun) await c.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    c.release();
  }
}

function getWorkerRegistry(ctx) {
  if (ctx?.vidsWorkerRegistry) return ctx.vidsWorkerRegistry;
  try {
    const mod = requireCjs('@/app/routes/remote-client-routes');
    return mod?.remoteClientRegistry || null;
  } catch {
    return null;
  }
}

function isVidsWorker(client) {
  const caps = Array.isArray(client?.capabilities) ? client.capabilities : [];
  const tags = Array.isArray(client?.tags) ? client.tags : [];
  return caps.includes('vids.generate') || caps.includes('content.next') || caps.includes('content.produce') || tags.includes('vids') || tags.includes('creative');
}

export function listVidsWorkers(ctx) {
  const registry = getWorkerRegistry(ctx);
  if (!registry || typeof registry.listClients !== 'function') return [];
  try {
    return registry.listClients().filter(isVidsWorker);
  } catch {
    return [];
  }
}

function pickOnlineWorker(ctx) {
  const workers = listVidsWorkers(ctx);
  if (!workers.length) return null;
  return workers.find(w => w.status === 'online' || w.healthy) || workers[0];
}

function parseModel(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return null; }
  }
  return typeof raw === 'object' ? raw : null;
}

function jobView(row, linked = null) {
  const model = linked?.model || null;
  const productionOptions = model?.productionOptions
    ? normalizeProductionOptions(model.productionOptions)
    : { ...DEFAULT_PRODUCTION_OPTIONS };
  return {
    id: row.id,
    projectId: row.project_id ?? null,
    projectRevision: linked?.revision ?? null,
    storySlug: row.story_slug ?? null,
    title: row.title,
    script: row.script,
    sceneCount: Number(row.scene_count),
    shape: row.shape,
    orientation: shapeToOrientation(row.shape),
    productionOptions,
    scenes: Array.isArray(model?.scenes) ? model.scenes : null,
    reviewState: row.status === 'draft_recorded' ? 'pending_review' : 'approved',
    status: row.status,
    workerId: row.worker_id ?? null,
    detail: row.detail || '',
    source: 'creative-studio',
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function vidsJobView(row) {
  const shape = row.orientation === 'Portrait' ? '9:16' : row.orientation === 'Square' ? '1:1' : '16:9';
  return {
    id: String(row.job_id),
    projectId: null,
    storySlug: null,
    title: String(row.idea || 'Untitled story').replace(/^story:\s*/i, ''),
    script: '',
    sceneCount: 10,
    shape,
    orientation: row.orientation || 'Landscape',
    status: String(row.status || 'queued'),
    workerId: row.client_id ?? null,
    detail: 'Vids story ledger',
    source: 'vids',
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

async function readOptionalVidsStoryJobs(ctx, userSub, limit) {
  if (!ctx?.pool?.query || !userSub) return [];
  try {
    const res = await ctx.pool.query(
      "SELECT job_id, status, idea, orientation, client_id, created_at, updated_at FROM vids_jobs WHERE user_sub = $1 AND insert_mode = 'story' ORDER BY updated_at DESC, job_id LIMIT $2",
      [userSub, limit],
    );
    return (res?.rows || []).map(vidsJobView);
  } catch {
    return [];
  }
}

async function loadLinkedModels(c, owner, rows) {
  const byProject = new Map();
  const projectIds = [...new Set(rows.map(r => r.project_id).filter(Boolean))];
  for (const pid of projectIds) {
    const proj = (await c.query('SELECT id, current_revision FROM story_source_projects WHERE owner_key=$1 AND id=$2', [owner, pid])).rows[0];
    if (!proj) continue;
    const rev = (await c.query('SELECT model FROM story_source_revisions WHERE owner_key=$1 AND project_id=$2 AND revision=$3', [owner, pid, proj.current_revision])).rows[0];
    const model = parseModel(rev?.model);
    if (model) byProject.set(pid, { revision: Number(proj.current_revision), model });
  }
  return byProject;
}

export async function listStoryJobs(ctx, rawLimit) {
  const parsed = rawLimit === undefined || rawLimit === '' ? 50 : Number(rawLimit);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 100) fail(400, 'invalid_jobs_limit');
  const { local, original } = await storyTx(ctx, 'read', false, async (c, owner, actor) => {
    const rows = (await c.query('SELECT * FROM story_production_jobs WHERE owner_key=$1 ORDER BY created_at DESC, id LIMIT $2', [owner, parsed])).rows;
    const linked = await loadLinkedModels(c, owner, rows);
    return { local: rows.map(row => jobView(row, row.project_id ? linked.get(row.project_id) : null)), original: actor };
  });
  const vids = await readOptionalVidsStoryJobs(ctx, original.sub, parsed);
  const jobs = [...local, ...vids].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, parsed);
  const workers = listVidsWorkers(ctx);
  return { jobs, workerOnline: workers.length > 0, workerCount: workers.length };
}

export async function getStoryLibrary(ctx) {
  const { jobs, workerOnline, workerCount } = await listStoryJobs(ctx, 100);
  const { stories, nextStory } = decorateLibrary(jobs);
  return { stories, nextStory, workerOnline, workerCount };
}

async function createOptionalSourceProject(ctx, makeStore, spec) {
  try {
    if ((await ctx.authorization?.authorize?.({ permission: 'source.create' }))?.allowed !== true) return null;
    const store = makeStore(ctx);
    const created = await store.create({
      requestKey: randomUUID(),
      model: {
        version: 1,
        kind: 'story',
        title: spec.title.slice(0, 120),
        notes: spec.script.slice(0, 2000),
        sourceUrl: '',
        mode: 'episode',
        aspectRatio: spec.shape,
        productionOptions: normalizeProductionOptions(spec.productionOptions),
        scenes: spec.scenes || buildStoryboardScenes(spec.title, spec.script, spec.sceneCount),
      },
    });
    return created?.project || null;
  } catch {
    return null;
  }
}

async function dispatchToWorker(ctx, worker, userSub, toolName, spec) {
  const registry = getWorkerRegistry(ctx);
  if (!worker || !registry || typeof registry.enqueueTask !== 'function') return null;
  const opts = normalizeProductionOptions(spec.productionOptions);
  const args = {
    ...(spec.storySlug && !spec.customScenes ? { storyId: spec.storySlug } : { title: spec.title, script: spec.script }),
    beats: spec.sceneCount,
    orientation: shapeToOrientation(spec.shape),
    voice: opts.voice,
    captions: opts.captions,
    music: opts.music,
    language: opts.language,
    ...(Array.isArray(spec.scenes) ? { scenes: spec.scenes.map(s => ({ id: s.id, title: s.title, text: s.text, duration: s.duration })) } : {}),
  };
  const task = await registry.enqueueTask(worker.clientId, {
    taskId: randomUUID(),
    correlationId: randomUUID(),
    fromAgentId: VIDS_BOT_AGENT_ID,
    toAgentId: worker.agentId ?? worker.clientId,
    userSub,
    intent: 'mcp.call-tool',
    input: { name: toolName, arguments: args },
    createdAt: new Date().toISOString(),
  });
  return task?.taskId || randomUUID();
}

async function insertStoryJob(ctx, spec, { project, status, workerId, detail }) {
  return storyTx(ctx, 'execute', true, async (c, owner, original) => {
    const nowIso = new Date().toISOString();
    const row = (await c.query(
      `INSERT INTO story_production_jobs(id,owner_key,owner_issuer,owner_sub,project_id,story_slug,title,script,scene_count,shape,status,worker_id,detail,created_at,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14) RETURNING *`,
      [randomUUID(), owner, original.issuer, original.sub, project?.id ?? null, spec.storySlug, spec.title, spec.script, spec.sceneCount, spec.shape, status, workerId, detail.slice(0, 500), nowIso],
    )).rows[0];
    return jobView(row, project ? { revision: project.revision, model: project.model } : null);
  });
}

export async function produceNextStory(ctx, makeStore, rawBody) {
  const body = rawBody && typeof rawBody === 'object' ? rawBody : {};
  exact(body, [], ['sceneCount', 'beats', 'shape', 'orientation', 'recordOnly', 'reviewBeforeRender', 'voice', 'captions', 'music', 'language']);
  if (body.recordOnly !== undefined && typeof body.recordOnly !== 'boolean') fail(400, 'source_invalid_input');
  if (body.reviewBeforeRender !== undefined && typeof body.reviewBeforeRender !== 'boolean') fail(400, 'source_invalid_input');
  const original = identity(ctx);
  await authorizeStoryAction(ctx, 'execute', original);
  const { nextStory } = await getStoryLibrary(ctx);
  if (!nextStory) fail(500, 'story_library_empty');
  const sceneCount = normalizeSceneCount(body.sceneCount ?? body.beats, nextStory.sceneCount);
  const shape = normalizeShape(body.shape ?? body.orientation, nextStory.defaultShape);
  const productionOptions = normalizeProductionOptions(body);
  const reviewOnly = body.reviewBeforeRender === true;
  const worker = pickOnlineWorker(ctx);
  if (!worker && body.recordOnly !== true && !reviewOnly) {
    return {
      status: 503,
      body: {
        error: 'worker_unavailable',
        message: NO_WORKER_MSG,
        workerOnline: false,
        nextStory: { id: nextStory.id, slug: nextStory.slug, title: nextStory.title, sceneCount, shape, productionOptions },
      },
    };
  }
  const scenes = buildStoryboardScenes(nextStory.title, nextStory.script, sceneCount);
  const spec = { storySlug: nextStory.slug, title: nextStory.title, script: nextStory.script, sceneCount, shape, productionOptions, scenes };
  const project = await createOptionalSourceProject(ctx, makeStore, spec);
  const shouldDispatch = Boolean(worker) && !reviewOnly;
  const taskId = shouldDispatch ? await dispatchToWorker(ctx, worker, original.sub, 'content.next', spec) : null;
  const status = shouldDispatch ? 'queued' : 'draft_recorded';
  const summary = formatProductionSummary(productionOptions);
  const detail = reviewOnly
    ? `Pending scene review · ${summary}`
    : shouldDispatch
      ? `Queued on ${worker.clientId}${taskId ? ` (${taskId.slice(0, 8)})` : ''} · ${summary}`
      : `Recorded storyboard draft · ${summary}`;
  const job = await insertStoryJob(ctx, spec, { project, status, workerId: shouldDispatch ? worker.clientId : null, detail });
  return {
    status: 201,
    body: {
      ok: true,
      status,
      reviewRequired: reviewOnly,
      dispatched: shouldDispatch,
      workerOnline: Boolean(worker),
      job,
      project,
      scenes: project?.model?.scenes ?? scenes,
      productionOptions,
      message: reviewOnly
        ? `Staged "${spec.title}" (${sceneCount} scenes, ${shape}) for scene review before rendering.`
        : shouldDispatch
          ? `Queued "${spec.title}" (${sceneCount} scenes, ${shape}) on the Vids worker.`
          : `Recorded "${spec.title}" (${sceneCount} scenes, ${shape}) in Recorded work.`,
    },
  };
}

function resolveProduceSpec(body) {
  exact(body, [], ['story', 'storyId', 'storyName', 'title', 'script', 'sceneCount', 'beats', 'shape', 'orientation', 'voice', 'captions', 'music', 'language', 'reviewBeforeRender']);
  if (body.reviewBeforeRender !== undefined && typeof body.reviewBeforeRender !== 'boolean') fail(400, 'source_invalid_input');
  const productionOptions = normalizeProductionOptions(body);
  const libraryRef = body.story ?? body.storyId ?? body.storyName;
  if (libraryRef !== undefined && libraryRef !== null && libraryRef !== '') {
    if (typeof libraryRef !== 'string') fail(400, 'story_not_found');
    const found = findLibraryStory(libraryRef);
    if (!found) fail(400, 'story_not_found');
    return {
      storySlug: found.slug,
      title: found.title,
      script: found.script,
      sceneCount: normalizeSceneCount(body.sceneCount ?? body.beats, found.sceneCount),
      shape: normalizeShape(body.shape ?? body.orientation, found.defaultShape),
      productionOptions,
      reviewBeforeRender: body.reviewBeforeRender === true,
    };
  }
  const hasTitle = typeof body.title === 'string' && body.title.trim().length > 0;
  const hasScript = typeof body.script === 'string' && body.script.trim().length > 0;
  if (!hasTitle || !hasScript) fail(400, 'story_title_and_script_required');
  return {
    storySlug: null,
    title: text(body.title.trim(), 120),
    script: text(body.script.trim(), 4000),
    sceneCount: normalizeSceneCount(body.sceneCount ?? body.beats, 4),
    shape: normalizeShape(body.shape ?? body.orientation, '16:9'),
    productionOptions,
    reviewBeforeRender: body.reviewBeforeRender === true,
  };
}

export async function produceStory(ctx, makeStore, rawBody) {
  const body = rawBody && typeof rawBody === 'object' ? rawBody : {};
  const original = identity(ctx);
  await authorizeStoryAction(ctx, 'execute', original);
  const spec = resolveProduceSpec(body);
  const scenes = buildStoryboardScenes(spec.title, spec.script, spec.sceneCount);
  const fullSpec = { ...spec, scenes };
  const worker = pickOnlineWorker(ctx);
  const project = await createOptionalSourceProject(ctx, makeStore, fullSpec);
  const reviewOnly = spec.reviewBeforeRender;
  const shouldDispatch = Boolean(worker) && !reviewOnly;
  const taskId = shouldDispatch ? await dispatchToWorker(ctx, worker, original.sub, 'content.produce', fullSpec) : null;
  const status = reviewOnly ? 'draft_recorded' : shouldDispatch ? 'queued' : 'awaiting_worker';
  const summary = formatProductionSummary(spec.productionOptions);
  const detail = reviewOnly
    ? `Pending scene review · ${summary}`
    : shouldDispatch
      ? `Queued on ${worker.clientId}${taskId ? ` (${taskId.slice(0, 8)})` : ''} · ${summary}`
      : `Saved storyboard; awaiting Vids worker · ${summary}`;
  const job = await insertStoryJob(ctx, fullSpec, { project, status, workerId: shouldDispatch ? worker.clientId : null, detail });
  const message = reviewOnly
    ? `Staged "${spec.title}" (${spec.sceneCount} scenes, ${spec.shape}) for scene review before rendering.`
    : shouldDispatch
      ? `Queued "${spec.title}" (${spec.sceneCount} scenes, ${spec.shape}) on the Vids worker.`
      : `Saved "${spec.title}" (${spec.sceneCount} scenes, ${spec.shape}). ${NO_WORKER_MSG}`;
  return {
    status: 201,
    body: {
      ok: true,
      status,
      reviewRequired: reviewOnly,
      dispatched: shouldDispatch,
      workerOnline: Boolean(worker),
      job,
      project,
      scenes: project?.model?.scenes ?? scenes,
      productionOptions: spec.productionOptions,
      message,
    },
  };
}

function normalizeApprovedScenes(rawScenes, fallbackScenes) {
  if (rawScenes === undefined) return fallbackScenes;
  if (!Array.isArray(rawScenes) || rawScenes.length < 1 || rawScenes.length > 12) fail(400, 'invalid_scene_count');
  return rawScenes.map((entry, idx) => {
    exact(entry, ['title', 'text'], ['id', 'duration']);
    return {
      id: entry.id ? uuid(entry.id) : randomUUID(),
      title: text(String(entry.title).trim(), 120),
      text: text(String(entry.text).trim(), 2000, { empty: true }),
      duration: entry.duration === undefined ? 6 : integer(entry.duration, 1, 120),
    };
  });
}

async function syncApprovedProject(ctx, makeStore, projectId, updates) {
  if (!projectId) return null;
  if ((await ctx.authorization?.authorize?.({ permission: 'source.change' }))?.allowed !== true) return null;
  const store = makeStore(ctx);
  const current = await store.get(projectId);
  const ops = [
    { op: 'set-brief', values: { title: updates.title.slice(0, 120), notes: updates.script.slice(0, 2000), productionOptions: updates.productionOptions } },
    { op: 'replace-scenes', scenes: updates.scenes },
  ];
  const saved = await store.save(projectId, { baseRevision: current.project.revision, requestKey: randomUUID(), operations: ops });
  return saved?.project || current.project;
}

async function loadJobForApproval(ctx, jid) {
  const loaded = await storyTx(ctx, 'read', false, async (c, owner) => {
    const row = (await c.query('SELECT * FROM story_production_jobs WHERE owner_key=$1 AND id=$2', [owner, jid])).rows[0];
    if (!row) fail(404, 'story_job_missing');
    const linked = await loadLinkedModels(c, owner, [row]);
    return { row, linked: row.project_id ? linked.get(row.project_id) : null };
  });
  if (!['draft_recorded', 'awaiting_worker'].includes(loaded.row.status)) fail(409, 'story_job_already_dispatched');
  return loaded;
}

export async function approveStoryJob(ctx, makeStore, jobId, rawBody) {
  const jid = uuid(jobId);
  const body = rawBody && typeof rawBody === 'object' ? rawBody : {};
  exact(body, [], ['id', 'title', 'script', 'scenes', 'voice', 'captions', 'music', 'language']);
  if (body.id !== undefined && uuid(body.id) !== jid) fail(400, 'source_path_body_mismatch');
  const original = identity(ctx);
  await authorizeStoryAction(ctx, 'execute', original);
  const loaded = await loadJobForApproval(ctx, jid);
  const existingModel = loaded.linked?.model || null;
  const baseOpts = existingModel?.productionOptions ? normalizeProductionOptions(existingModel.productionOptions) : { ...DEFAULT_PRODUCTION_OPTIONS };
  const productionOptions = normalizeProductionOptions(body, baseOpts);
  const nextTitle = body.title !== undefined ? text(String(body.title).trim(), 120) : (existingModel?.title || loaded.row.title);
  const fallbackScenes = existingModel?.scenes?.length
    ? existingModel.scenes
    : buildStoryboardScenes(nextTitle, loaded.row.script, Number(loaded.row.scene_count));
  const scenes = normalizeApprovedScenes(body.scenes, fallbackScenes);
  const nextScript = body.script !== undefined
    ? text(String(body.script).trim(), 4000)
    : (body.scenes !== undefined ? scenes.map(s => s.text).filter(Boolean).join(' ').slice(0, 4000) || loaded.row.script : (existingModel?.notes || loaded.row.script));
  const sceneCount = Math.min(12, Math.max(1, scenes.length));
  const project = await syncApprovedProject(ctx, makeStore, loaded.row.project_id, { title: nextTitle, script: nextScript, scenes, productionOptions });
  const worker = pickOnlineWorker(ctx);
  const dispatchSpec = { storySlug: loaded.row.story_slug, customScenes: true, title: nextTitle, script: nextScript, sceneCount, shape: loaded.row.shape, productionOptions, scenes };
  const taskId = worker ? await dispatchToWorker(ctx, worker, original.sub, 'content.produce', dispatchSpec) : null;
  const status = worker ? 'queued' : 'awaiting_worker';
  const summary = formatProductionSummary(productionOptions);
  const detail = worker
    ? `Approved & queued on ${worker.clientId}${taskId ? ` (${taskId.slice(0, 8)})` : ''} · ${summary}`
    : `Approved storyboard; awaiting Vids worker · ${summary}`;
  const updatedJob = await storyTx(ctx, 'execute', true, async (c, owner) => {
    const row = (await c.query(
      'UPDATE story_production_jobs SET title=$3, script=$4, scene_count=$5, status=$6, worker_id=$7, detail=$8, updated_at=$9 WHERE owner_key=$1 AND id=$2 RETURNING *',
      [owner, jid, nextTitle, nextScript, sceneCount, status, worker?.clientId ?? null, detail.slice(0, 500), new Date().toISOString()],
    )).rows[0];
    if (!row) fail(404, 'story_job_missing');
    return jobView(row, project ? { revision: project.revision, model: project.model } : loaded.linked);
  });
  const message = worker
    ? `Approved "${nextTitle}" (${sceneCount} scenes, ${loaded.row.shape}) and queued render on the Vids worker.`
    : `Approved "${nextTitle}" (${sceneCount} scenes, ${loaded.row.shape}). ${NO_WORKER_MSG}`;
  return { ok: true, status, dispatched: Boolean(worker), workerOnline: Boolean(worker), job: updatedJob, project, scenes, productionOptions, message };
}

export async function deleteStoryJob(ctx, id) {
  const jid = uuid(id);
  return storyTx(ctx, 'execute', true, async (c, owner) => {
    const row = (await c.query('DELETE FROM story_production_jobs WHERE owner_key=$1 AND id=$2 RETURNING id', [owner, jid])).rows[0];
    if (!row) fail(404, 'story_job_missing');
    return { deleted: true, id: row.id };
  });
}

async function loadOwnedStoryJob(ctx, mode, jid) {
  return storyTx(ctx, mode, false, async (c, owner) => {
    const row = (await c.query('SELECT * FROM story_production_jobs WHERE owner_key=$1 AND id=$2', [owner, jid])).rows[0];
    if (!row) fail(404, 'story_job_missing');
    const linked = await loadLinkedModels(c, owner, [row]);
    return { owner, row, model: row.project_id ? linked.get(row.project_id)?.model ?? null : null };
  });
}

export async function prepareStoryVideoEdit(ctx, jobId, rawBody) {
  const jid = uuid(jobId);
  const body = rawBody && typeof rawBody === 'object' ? rawBody : {};
  exact(body, [], ['id']);
  if (body.id !== undefined && uuid(body.id) !== jid) fail(400, 'source_path_body_mismatch');
  const loaded = await loadOwnedStoryJob(ctx, 'execute', jid);
  return saveStoryVideoPackage(loaded.owner, jid, loaded.row, loaded.model);
}

export async function downloadStoryVideoClip(ctx, jobId, res) {
  const jid = uuid(jobId);
  const loaded = await loadOwnedStoryJob(ctx, 'read', jid);
  return streamStoryVideoClip(loaded.owner, jid, res);
}

export function mountStoryProductionRoutes(r, parse, ctx, makeStore, sendModule) {
  r.use('/stories', (_req, res, next) => { res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }); next(); });
  const wrap = fn => async (req, res) => {
    try {
      checkScopeSpoof(req);
      await fn(req, res);
    } catch (error) {
      res.status(error.status || 500).json({ error: error.status ? error.code || error.message : 'story_production_unavailable' });
    }
  };
  r.get('/creative-studio-stories.mjs', sendModule('tools/creative-studio-stories.mjs'));
  r.get('/stories/library', wrap(async (_req, res) => res.json(await getStoryLibrary(ctx))));
  r.get('/stories/jobs', wrap(async (req, res) => res.json(await listStoryJobs(ctx, req.query?.limit))));
  r.post('/stories/next', parse, wrap(async (req, res) => {
    const out = await produceNextStory(ctx, makeStore, req.body);
    res.status(out.status).json(out.body);
  }));
  r.post('/stories/produce', parse, wrap(async (req, res) => {
    const out = await produceStory(ctx, makeStore, req.body);
    res.status(out.status).json(out.body);
  }));
  r.post('/stories/jobs/:id/approve', parse, wrap(async (req, res) => {
    res.json(await approveStoryJob(ctx, makeStore, req.params.id, req.body));
  }));
  r.post('/stories/jobs/:id/video-package', parse, wrap(async (req, res) => {
    res.status(201).json(await prepareStoryVideoEdit(ctx, req.params.id, req.body));
  }));
  r.get('/stories/jobs/:id/video-package/clip.mp4', wrap(async (req, res) => {
    await downloadStoryVideoClip(ctx, req.params.id, res);
  }));
  r.delete('/stories/jobs/:id', wrap(async (req, res) => res.json(await deleteStoryJob(ctx, req.params.id))));
}
