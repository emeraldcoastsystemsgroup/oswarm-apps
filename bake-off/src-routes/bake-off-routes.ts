/**
 * AI Bake-Off — the HTTP surface: lane roster, job CRUD, out-of-band runs, and the report.
 *
 * AUTH POSTURE. The manifest mounts this router with `requiresAuth: true`, and every handler ALSO
 * resolves `callerSub(req)` and refuses without one. Both, deliberately: the mount is the wall,
 * the per-handler check is what makes each read owner-scoped, and every store query is
 * parameterised on that sub (with owner-or-operator RLS underneath as the backstop). Nothing here
 * is anonymously callable, because everything here either exposes the caller's prompts and
 * outputs or spends their money on an LLM.
 *
 * Long work never runs on the request path (the kalshi lesson — a 23-second scan on a GET). A
 * bake-off is N model calls plus N grades, so `POST /jobs/:id/run` answers 202 with a run id and
 * the surface polls the report.
 *
 *
 * @module bake-off-routes
 */

import { Router, type Request, type RequestHandler, type Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import type { Pool } from 'pg';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { BotNodeClient, createRegistryEndpointResolver } from '@/features/agent-management';
import { executeBotOrInline } from '@/app/routes/inline-bot-execution';
import { callerSub } from '@/app/routes/caller-sub';
import { BAKE_OFF_DEFAULTS, BAKE_OFF_LIMITS, buildReport, validateJobSpec, type BakeOffSpec } from './bake-off-scoring';
import { BAKE_OFF_ANALYST_AGENT_ID, discoverLanes, inFlightRun, laneAvailability, runBakeOff, selectLanes } from './bake-off-engine';
import {
  deleteJob, ensureBakeOffSchema, getJob, getRun, insertJob, listJobs, listResults, listRuns, updateJob,
} from './bake-off-store';
import {
  type BakeOffExportFormat,
  filterJobs,
  findCallerOverrideHeader,
  jobsToCsv,
  jobsToMarkdown,
  reportToCsv,
  reportToMarkdown,
  sanitizeExportJob,
  scrubBakeOffText,
  summarizeJobsPortfolio,
  VALID_EXPORT_FORMATS,
  VALID_LANE_SCOPES,
  validateStrictQuery,
} from './bake-off-export';

const log = createChildLogger({ module: 'bake-off-routes' });
const botClient = new BotNodeClient(createRegistryEndpointResolver());

/** Load-time-only fallback for frameworks predating ctx.appPackageDir (ADR-085 D10). */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';

/**
 * @description Resolve the bundled surface directory, captured at FACTORY time.
 *
 * Never read the env var inside a handler: it points at whichever package mounted last, so with
 * two apps installed the wrong surface is served (BUILDING-EXTENSIONS.md §"Bundled assets").
 *
 * @param appPackageDir - This package's directory from the per-package context.
 * @returns The first candidate directory that actually holds bake-off.html.
 */
function surfaceDir(appPackageDir: string | undefined): string {
  const candidates = [
    appPackageDir ? path.join(appPackageDir, 'tools') : '',
    LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, 'tools') : '',
    path.resolve(__dirname, '../tools'),
  ].filter(Boolean) as string[];
  return candidates.find((d) => fs.existsSync(path.join(d, 'bake-off.html'))) || candidates[candidates.length - 1];
}

function setPrivateNoStore(res: Response): void {
  if (typeof (res as any)?.setHeader === 'function') {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
}

/** Resolve the caller or answer 403/401. Returns null when it has already replied. */
function requireSub(req: Request, res: Response): string | null {
  const overrideHeader = findCallerOverrideHeader(req?.headers);
  if (overrideHeader) {
    setPrivateNoStore(res);
    res.status(403).json({ error: 'caller_override_refused', detail: `caller identity header ${overrideHeader} is not accepted` });
    return null;
  }
  const sub = callerSub(req);
  if (!sub) {
    setPrivateNoStore(res);
    res.status(401).json({ error: 'authentication required' });
    return null;
  }
  return sub;
}

/** Wrap a handler so every throw is logged at ERROR and answered as a 500, never swallowed. */
function guarded(name: string, fn: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err: any) {
      log.error({ err, stack: err?.stack, route: name, url: req.originalUrl }, 'bake-off route failed');
      if (!res.headersSent) res.status(500).json({ error: err?.message || 'internal error' });
    }
  };
}

/** GET /lanes — the harness × provider lanes this caller may race. */
function handleLanes(): RequestHandler {
  return guarded('GET /lanes', async (req, res) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const lanes = discoverLanes(req);
    res.json({ lanes, maxLanes: BAKE_OFF_DEFAULTS.maxLanes, limits: BAKE_OFF_LIMITS, defaults: BAKE_OFF_DEFAULTS, ...laneAvailability() });
  });
}

/** The 409 code PATCH answers when an edit would change what an existing run measured. */
export const SPEC_HAS_RUNS = 'spec-has-runs';

/**
 * @description Whether an edit changes what a run grades: the prompt raced, the rubric and the reference.
 *
 * Name, quality bar, volume and lane choice are not measured by a run (the report applies the bar to
 * the scores it recorded), so changing them leaves a run's evidence true.
 *
 * @param current - The stored job.
 * @param next - The validated replacement spec.
 * @returns True when the replacement grades differently from the stored job.
 */
export function measuredSpecChanged(current: BakeOffSpec, next: BakeOffSpec): boolean {
  return current.prompt !== next.prompt
    || (current.reference ?? '') !== (next.reference ?? '')
    || JSON.stringify(current.rubric) !== JSON.stringify(next.rubric);
}

/**
 * PATCH /jobs/:id — replace the caller's own job spec, keeping its id and run history. A body that
 * names no lanes keeps the job's current lane selection rather than silently resetting it. A job that
 * already has a run keeps its prompt, rubric and reference: its runs were graded on them and do not
 * record them, so the report would present the old scores as a measurement of the new spec.
 */
function handleUpdate(pool: Pool): RequestHandler {
  return guarded('PATCH /jobs/:id', async (req, res) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const jobId = String(req.params.id);
    const current = await getJob(pool, sub, jobId);
    if (!current) { res.status(404).json({ error: 'not found' }); return; }
    const input = { ...(req.body ?? {}) };
    if (input.laneAgentIds === undefined) input.laneAgentIds = current.laneAgentIds;
    const parsed = validateJobSpec(input);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    if (measuredSpecChanged(current, parsed.spec) && await getRun(pool, sub, jobId, null)) {
      res.status(409).json({
        code: SPEC_HAS_RUNS,
        error: 'This job already has a run graded on its current prompt, rubric and reference. Save your changes as a new job so that run stays a true measurement.',
      });
      return;
    }
    const job = await updateJob(pool, sub, jobId, parsed.spec, measuredSpecChanged(current, parsed.spec));
    if (!job) { res.status(404).json({ error: 'not found' }); return; }
    res.json({ job });
  });
}

/** GET /jobs + POST /jobs — the caller's own jobs. */
function handleJobs(pool: Pool): { list: RequestHandler; create: RequestHandler; remove: RequestHandler } {
  return {
    list: guarded('GET /jobs', async (req, res) => {
      const sub = requireSub(req, res);
      if (!sub) return;
      res.json({ jobs: await listJobs(pool, sub) });
    }),
    create: guarded('POST /jobs', async (req, res) => {
      const sub = requireSub(req, res);
      if (!sub) return;
      const parsed = validateJobSpec(req.body);
      if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
      res.status(201).json({ job: await insertJob(pool, sub, parsed.spec) });
    }),
    remove: guarded('DELETE /jobs/:id', async (req, res) => {
      const sub = requireSub(req, res);
      if (!sub) return;
      const removed = await deleteJob(pool, sub, String(req.params.id));
      if (!removed) { res.status(404).json({ error: 'not found' }); return; }
      res.json({ ok: true });
    }),
  };
}

/** POST /jobs/:id/run — start an out-of-band race; 202 with the run id. */
function handleRun(ctx: AppContext, pool: Pool): RequestHandler {
  return guarded('POST /jobs/:id/run', async (req, res) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const job = await getJob(pool, sub, String(req.params.id));
    if (!job) { res.status(404).json({ error: 'not found' }); return; }

    const open = inFlightRun(job.id);
    if (open) { res.status(202).json({ runId: open, alreadyRunning: true }); return; }

    const lanes = selectLanes(discoverLanes(req), job.laneAgentIds);
    if (lanes.length < 2) {
      res.status(409).json({
        error: `a bake-off needs at least two lanes; ${lanes.length} available to you. Install or start a bot on a second harness/provider pairing, then try again.`,
        lanes,
      });
      return;
    }
    const runId = await runBakeOff(ctx, sub, job, lanes);
    res.status(202).json({ runId, lanes: lanes.length });
  });
}

/** The marker a report carries when its run measured an earlier prompt, rubric or reference than the job has now. */
export interface StaleRun { editedAt: string; runStartedAt: string; message: string }

/**
 * @description Whether a run measured an earlier version of its job. The job's updated_at moves only when its
 * prompt, rubric or reference changes, so a job updated after the run started was graded on something else.
 * @param job - The stored job.
 * @param run - The run the report shows.
 * @returns The stale marker, or null when the run measured the job as it is now.
 */
export function staleRun(job: { updatedAt: string }, run: { startedAt: string }): StaleRun | null {
  const edited = Date.parse(job.updatedAt);
  const started = Date.parse(run.startedAt);
  if (!Number.isFinite(edited) || !Number.isFinite(started) || edited <= started) return null;
  return {
    editedAt: job.updatedAt,
    runStartedAt: run.startedAt,
    message: 'This job was edited after this run started, so these results may not measure its current prompt, rubric or reference. Run it again for current results.',
  };
}

/** GET /jobs/:id/report — the deterministic table + recommendation for one run. */
function handleReport(pool: Pool): RequestHandler {
  return guarded('GET /jobs/:id/report', async (req, res) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const valid = validateStrictQuery(req.query, ['runId']);
    if (!valid.ok) { setPrivateNoStore(res); res.status(400).json({ error: 'invalid_query', detail: valid.detail }); return; }
    const job = await getJob(pool, sub, String(req.params.id));
    if (!job) { res.status(404).json({ error: 'not found' }); return; }
    const run = await getRun(pool, sub, job.id, valid.values.runId || null);
    if (!run) { res.json({ job, run: null, stale: null, report: null }); return; }
    const rows = await listResults(pool, sub, run.id, false);
    res.json({
      job, run,
      stale: staleRun(job, run),
      report: buildReport(rows, { qualityBar: job.qualityBar, monthlyVolume: job.monthlyVolume }),
      // Per-lane run tracing is the framework's, not this app's — deep-link rather than re-derive.
      traceHint: '/api/trace/',
    });
  });
}

/** GET /jobs/:id/runs and GET /runs/:runId/output/:agentId — history and one lane's raw output. */
function handleHistory(pool: Pool): { runs: RequestHandler; output: RequestHandler } {
  return {
    runs: guarded('GET /jobs/:id/runs', async (req, res) => {
      const sub = requireSub(req, res);
      if (!sub) return;
      const job = await getJob(pool, sub, String(req.params.id));
      if (!job) { res.status(404).json({ error: 'not found' }); return; }
      res.json({ runs: await listRuns(pool, sub, job.id) });
    }),
    output: guarded('GET /runs/:runId/output/:agentId', async (req, res) => {
      const sub = requireSub(req, res);
      if (!sub) return;
      // Owner-scoped read: a run the caller does not own yields no rows, so a foreign runId is
      // indistinguishable from a missing one (no existence leak).
      const rows = await listResults(pool, sub, String(req.params.runId), true);
      const row = rows.find((r) => r.laneAgentId === String(req.params.agentId));
      if (!row) { res.status(404).json({ error: 'not found' }); return; }
      res.json({
        lane: { bot: row.laneBot, harness: row.laneHarness, provider: row.laneProvider, model: row.observedModel },
        ok: row.ok, output: row.output, error: row.error,
        judge: { score: row.judgeScore, mode: row.judgeMode, rationale: row.judgeRationale, dimensions: row.dimensions },
        cost: { usd: row.costUsd, totalTokens: row.totalTokens, durationMs: row.durationMs },
        taskId: row.taskId,
      });
    }),
  };
}

/** The verdict prompt — the analyst reads the SAME computed table the human sees. */
function verdictPrompt(job: { name: string; qualityBar: number; monthlyVolume: number }, report: unknown): string {
  return [
    `Bake-off verdict for the job "${job.name}".`,
    `Quality bar: ${job.qualityBar}/100. Assumed volume: ${job.monthlyVolume} runs/month.`,
    'The table below is already computed and is authoritative — do not recompute it, do not pick a',
    'different winner, and do not soften a `blocked` reason. Write 4-8 sentences for the person who',
    'pays the bill: what to switch to, what it saves, and which caveat would most change the answer.',
    'If `blocked` is set, explain what has to change before a recommendation is possible.',
    '',
    JSON.stringify(report),
  ].join('\n');
}

/** POST /jobs/:id/verdict — the analyst narrates the report. Explicit, because it spends. */
function handleVerdict(ctx: AppContext, pool: Pool): RequestHandler {
  return guarded('POST /jobs/:id/verdict', async (req, res) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const job = await getJob(pool, sub, String(req.params.id));
    if (!job) { res.status(404).json({ error: 'not found' }); return; }
    const run = await getRun(pool, sub, job.id, req.body?.runId ? String(req.body.runId) : null);
    if (!run) { res.status(409).json({ error: 'no run to narrate — start a run first' }); return; }
    const rows = await listResults(pool, sub, run.id, false);
    const report = buildReport(rows, { qualityBar: job.qualityBar, monthlyVolume: job.monthlyVolume });
    try {
      const result = await executeBotOrInline(ctx, botClient, BAKE_OFF_ANALYST_AGENT_ID, {
        text: verdictPrompt(job, report), taskId: `bakeoff-verdict-${run.id}`,
        workspaceFolderId: 'bake-off', agentId: BAKE_OFF_ANALYST_AGENT_ID,
        userSub: sub, direct: true, agenticMode: false,
      } as any);
      res.json({ verdict: String(result.response ?? ''), costUsd: result.cost ?? 0, model: result.model ?? null });
    } catch (err: any) {
      // A missing narrator must not hide the evidence: the table stands on its own.
      log.error({ err, stack: err?.stack, sub, jobId: job.id }, 'Bake-off verdict narration failed');
      res.status(503).json({
        error: 'the bake-off analyst is unavailable — the table and recommendation above stand on their own',
        detail: err?.message || String(err),
      });
    }
  });
}

/** Send a private no-store native file attachment response for GET or HEAD export routes. */
function sendAttachment(res: Response, format: BakeOffExportFormat, baseName: string, body: string, headOnly: boolean): void {
  const mime = format === 'csv'
    ? 'text/csv; charset=utf-8'
    : format === 'md'
      ? 'text/markdown; charset=utf-8'
      : 'application/json; charset=utf-8';
  setPrivateNoStore(res);
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `attachment; filename="${baseName}.${format}"`);
  res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
  if (headOnly) { res.status(200).end(); return; }
  res.status(200).send(body);
}

/** GET/HEAD /summary — owner-scoped summary of saved bake-off jobs. */
function handleSummary(pool: Pool, forceHead: boolean): RequestHandler {
  return guarded('GET /summary', async (req, res) => {
    setPrivateNoStore(res);
    const sub = requireSub(req, res);
    if (!sub) return;
    const valid = validateStrictQuery(req.query, ['q', 'laneScope'], { laneScope: VALID_LANE_SCOPES });
    if (!valid.ok) { res.status(400).json({ error: 'invalid_query', detail: valid.detail }); return; }
    const filtered = filterJobs(await listJobs(pool, sub), valid.values.q || '', valid.values.laneScope || 'all');
    const payload = { generatedAt: new Date().toISOString(), ...summarizeJobsPortfolio(filtered) };
    const body = JSON.stringify(payload);
    if (typeof (res as any)?.setHeader === 'function') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    }
    if (forceHead || req.method === 'HEAD') { res.status(200).end(); return; }
    res.json(payload);
  });
}

/** GET/HEAD /jobs/export — export caller-owned saved jobs as formula-safe CSV, JSON, or Markdown. */
function handleJobsExport(pool: Pool, forceHead: boolean): RequestHandler {
  return guarded('GET /jobs/export', async (req, res) => {
    setPrivateNoStore(res);
    const sub = requireSub(req, res);
    if (!sub) return;
    const valid = validateStrictQuery(req.query, ['format', 'q', 'laneScope'], { format: VALID_EXPORT_FORMATS, laneScope: VALID_LANE_SCOPES });
    if (!valid.ok) { res.status(400).json({ error: 'invalid_query', detail: valid.detail }); return; }
    const format = (valid.values.format ? valid.values.format.toLowerCase() : 'csv') as BakeOffExportFormat;
    const q = (valid.values.q || '').slice(0, 120);
    const laneScope = valid.values.laneScope || 'all';
    const jobs = filterJobs(await listJobs(pool, sub), q, laneScope);
    const body = format === 'csv'
      ? jobsToCsv(jobs)
      : format === 'md'
        ? jobsToMarkdown(jobs)
        : JSON.stringify({
          generatedAt: new Date().toISOString(),
          query: q,
          laneScope,
          exported: jobs.length,
          summary: summarizeJobsPortfolio(jobs),
          jobs: jobs.map(sanitizeExportJob),
        }, null, 2);
    sendAttachment(res, format, 'bake-off-jobs', body, forceHead || req.method === 'HEAD');
  });
}

/** GET/HEAD /jobs/:id/report/export — export one computed owner-scoped report as CSV, JSON, or Markdown. */
function handleReportExport(pool: Pool, forceHead: boolean): RequestHandler {
  return guarded('GET /jobs/:id/report/export', async (req, res) => {
    setPrivateNoStore(res);
    const sub = requireSub(req, res);
    if (!sub) return;
    const valid = validateStrictQuery(req.query, ['format', 'runId'], { format: VALID_EXPORT_FORMATS });
    if (!valid.ok) { res.status(400).json({ error: 'invalid_query', detail: valid.detail }); return; }
    const format = (valid.values.format ? valid.values.format.toLowerCase() : 'csv') as BakeOffExportFormat;
    const job = await getJob(pool, sub, String(req.params.id));
    if (!job) { res.status(404).json({ error: 'not found' }); return; }
    const run = await getRun(pool, sub, job.id, valid.values.runId || null);
    if (!run) { res.status(409).json({ error: 'no run to export — start a run first' }); return; }
    const rows = await listResults(pool, sub, run.id, false);
    const stale = staleRun(job, run);
    const report = buildReport(rows, { qualityBar: job.qualityBar, monthlyVolume: job.monthlyVolume });
    const body = format === 'csv'
      ? reportToCsv(job, run, report, Boolean(stale))
      : format === 'md'
        ? reportToMarkdown(job, run, report, Boolean(stale))
        : JSON.stringify({
          generatedAt: new Date().toISOString(),
          job: { id: job.id, name: scrubBakeOffText(job.name), qualityBar: job.qualityBar, monthlyVolume: job.monthlyVolume },
          run,
          stale,
          report,
        }, null, 2);
    sendAttachment(res, format, 'bake-off-report', body, forceHead || req.method === 'HEAD');
  });
}

/**
 * @description Build the /api/bake-off router.
 *
 * Mounted by the app loader at activation per the manifest (`requiresAuth: true`,
 * `requiresContext: true`). The schema is ensured once here at factory time rather than per
 * request, and a failure is logged loudly — the routes still mount so the surface can report the
 * problem instead of 404ing.
 *
 * @param ctx - The framework app context (pool, orchestrator, appPackageDir).
 * @returns The Express router for this package.
 */
export function createBakeOffRoutes(ctx: AppContext): Router {
  const router = Router();
  const pool = ctx.pool as Pool;
  const dir = surfaceDir(ctx.appPackageDir);

  ensureBakeOffSchema(pool).catch((err: any) =>
    log.error({ err, stack: err?.stack }, 'bake-off schema bootstrap failed — the surface will report empty state'));

  const jobs = handleJobs(pool);
  const history = handleHistory(pool);

  router.get(['/', '/app'], (_req: Request, res: Response) => res.sendFile(path.join(dir, 'bake-off.html')));
  router.get('/lanes', handleLanes());
  if (typeof router.head === 'function') router.head('/summary', handleSummary(pool, true));
  router.get('/summary', handleSummary(pool, false));
  router.get('/jobs', jobs.list);
  if (typeof router.head === 'function') router.head('/jobs/export', handleJobsExport(pool, true));
  router.get('/jobs/export', handleJobsExport(pool, false));
  router.post('/jobs', jobs.create);
  router.patch('/jobs/:id', handleUpdate(pool));
  router.delete('/jobs/:id', jobs.remove);
  router.post('/jobs/:id/run', handleRun(ctx, pool));
  router.get('/jobs/:id/report', handleReport(pool));
  if (typeof router.head === 'function') router.head('/jobs/:id/report/export', handleReportExport(pool, true));
  router.get('/jobs/:id/report/export', handleReportExport(pool, false));
  router.get('/jobs/:id/runs', history.runs);
  router.get('/runs/:runId/output/:agentId', history.output);
  router.post('/jobs/:id/verdict', handleVerdict(ctx, pool));

  log.info({ surfaceDir: dir }, 'bake-off routes mounted');
  return router;
}
