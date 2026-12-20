import { ASPECT_RATIOS } from './source-model.mjs';
import { fail } from './vendor/source-project-store.mjs';

const ALLOWED_QUERY_KEYS = new Set(['aspectRatio', 'q', 'limit']);
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;
const MAX_FILTER_LEN = 128;

/** Validate strictly allowlisted filter query parameters and reject unknown or scope-spoofing keys. */
export function parseSourceExportQuery(rawQuery) {
  const query = rawQuery && typeof rawQuery === 'object' ? rawQuery : {};
  for (const key of Object.keys(query)) {
    if (!ALLOWED_QUERY_KEYS.has(key)) fail(400, 'source_invalid_query');
  }
  const rawRatio = typeof query.aspectRatio === 'string' ? query.aspectRatio.trim() : '';
  if (rawRatio && !ASPECT_RATIOS.includes(rawRatio)) fail(400, 'source_invalid_query');
  const rawQ = typeof query.q === 'string' ? query.q.trim() : '';
  if (rawQ.length > MAX_FILTER_LEN) fail(400, 'source_invalid_query');
  let limit = 64;
  if (query.limit !== undefined && String(query.limit).trim() !== '') {
    const rawLimit = String(query.limit).trim();
    if (!/^[1-9][0-9]*$/.test(rawLimit)) fail(400, 'source_invalid_query');
    const parsed = Number(rawLimit);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 64) fail(400, 'source_invalid_query');
    limit = parsed;
  }
  return { aspectRatio: rawRatio, q: rawQ, limit };
}

function effectiveSceneDuration(scene) {
  const duration = Number.isFinite(scene?.duration) ? scene.duration : 0;
  const trimIn = Number.isFinite(scene?.trimIn) ? scene.trimIn : 0;
  const trimOut = Number.isFinite(scene?.trimOut) ? scene.trimOut : duration;
  return Math.max(0, trimOut - trimIn);
}

function projectDescriptor(entry) {
  const model = entry?.model ?? {};
  const aspectRatio = ASPECT_RATIOS.includes(model.aspectRatio) ? model.aspectRatio : '16:9';
  const scenes = (Array.isArray(model.scenes) ? model.scenes : []).map((scene, index) => ({
    index: index + 1,
    id: String(scene.id ?? ''),
    title: String(scene.title ?? ''),
    text: String(scene.text ?? ''),
    duration: Number(scene.duration ?? 0),
    effectiveDuration: effectiveSceneDuration(scene),
  }));
  const notes = String(model.notes ?? '');
  const wordCount = (notes.trim().match(/\S+/g) || []).length;
  const totalDurationSeconds = scenes.reduce((sum, s) => sum + s.effectiveDuration, 0);
  return {
    id: String(entry.id ?? ''),
    title: String(entry.title ?? model.title ?? 'Untitled brief'),
    revision: Number(entry.revision ?? 1),
    aspectRatio,
    sceneCount: scenes.length,
    totalDurationSeconds,
    wordCount,
    branded: Boolean(model.brandKit),
    notes,
    updatedAt: entry.updatedAt ? new Date(entry.updatedAt).toISOString() : null,
    scenes,
  };
}

/** Build a strictly allowlisted, credential-free summary across an owner's saved source projects. */
export function summarizeSourceProjects(hydratedProjects, filter = {}) {
  const aspectRatio = filter.aspectRatio || '';
  const q = filter.q || '';
  const limit = Number.isInteger(filter.limit) && filter.limit > 0 ? Math.min(filter.limit, 64) : 64;
  const all = (Array.isArray(hydratedProjects) ? hydratedProjects : []).map(projectDescriptor);
  const countsByAspectRatio = Object.fromEntries(ASPECT_RATIOS.map(r => [r, 0]));
  for (const item of all) countsByAspectRatio[item.aspectRatio] = (countsByAspectRatio[item.aspectRatio] || 0) + 1;
  const needle = q.toLowerCase();
  const matched = all.filter(item => {
    if (aspectRatio && item.aspectRatio !== aspectRatio) return false;
    if (!needle) return true;
    const hay = [item.title, item.notes, item.aspectRatio, ...item.scenes.flatMap(s => [s.title, s.text])].join(' ').toLowerCase();
    return hay.includes(needle);
  }).slice(0, limit);
  return {
    totalProjects: all.length,
    filteredProjects: matched.length,
    totalScenes: matched.reduce((sum, p) => sum + p.sceneCount, 0),
    totalDurationSeconds: matched.reduce((sum, p) => sum + p.totalDurationSeconds, 0),
    countsByAspectRatio,
    activeFilter: { aspectRatio, q },
    projects: matched,
  };
}

/** Escape one RFC-4180 CSV field while neutralizing spreadsheet formula triggers in strings. */
export function formatCsvField(value) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  let text = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (FORMULA_TRIGGER.test(text)) text = `'${text}`;
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

/** Render a formula-safe RFC-4180 CSV export of filtered Creative Studio projects and scenes. */
export function formatSourceProjectsCsv(summary) {
  const header = 'project_id,title,revision,aspect_ratio,scene_count,total_duration_seconds,scene_index,scene_title,scene_duration_seconds,scene_text';
  const rows = [];
  for (const project of summary.projects ?? []) {
    if (!project.scenes.length) {
      rows.push([
        project.id, project.title, project.revision, project.aspectRatio,
        0, 0, '', '', '', project.notes,
      ].map(formatCsvField).join(','));
      continue;
    }
    for (const scene of project.scenes) {
      rows.push([
        project.id, project.title, project.revision, project.aspectRatio,
        project.sceneCount, project.totalDurationSeconds,
        scene.index, scene.title, scene.effectiveDuration, scene.text,
      ].map(formatCsvField).join(','));
    }
  }
  return `${[header, ...rows].join('\r\n')}\r\n`;
}

/** Render a plain Markdown storyboard brief digest of filtered Creative Studio projects. */
export function formatSourceProjectsMarkdown(summary) {
  const lines = [
    '# Creative Studio Storyboard Summary',
    '',
    `- Projects: ${summary.filteredProjects} of ${summary.totalProjects}`,
    `- Scenes: ${summary.totalScenes}`,
    `- Total duration: ${summary.totalDurationSeconds}s`,
  ];
  if (summary.activeFilter?.aspectRatio || summary.activeFilter?.q) {
    lines.push(`- Active filter: aspectRatio=${summary.activeFilter.aspectRatio || 'all'}, q=${summary.activeFilter.q || '(none)'}`);
  }
  lines.push('');
  if (!summary.projects.length) {
    lines.push('_No saved story briefs match the active filter._', '');
    return `${lines.join('\n')}\n`;
  }
  for (const project of summary.projects) {
    lines.push(`## ${project.title} (rev ${project.revision} · ${project.aspectRatio} · ${project.totalDurationSeconds}s)`, '');
    if (project.notes) lines.push(project.notes, '');
    if (!project.scenes.length) {
      lines.push('- _No scenes added yet._', '');
    } else {
      for (const scene of project.scenes) {
        lines.push(`- **${scene.index}. ${scene.title} (${scene.effectiveDuration}s):** ${scene.text || '(empty)'}`);
      }
      lines.push('');
    }
  }
  return `${lines.join('\n')}\n`;
}

/** Render a credential-free UTF-8 JSON export of filtered Creative Studio projects. */
export function formatSourceProjectsJson(summary) {
  return `${JSON.stringify(summary, null, 2)}\n`;
}

/** Load and hydrate all of the current caller's owned source projects inside one read-only tx. */
export async function loadHydratedOwnerProjects(store) {
  return store.tx('read', false, async (c, o) => {
    const listed = (await c.query(
      `SELECT id,title,current_revision,updated_at FROM ${store.prefix}_projects WHERE owner_key=$1 ORDER BY updated_at DESC LIMIT 64`,
      o,
    )).rows;
    const hydrated = [];
    for (const item of listed) {
      const full = await store.row(c, o, item.id);
      hydrated.push({ ...full, updatedAt: item.updated_at });
    }
    return hydrated;
  });
}

const EXPORT_FORMATS = Object.freeze({
  json: { contentType: 'application/json; charset=utf-8', ext: 'json', format: formatSourceProjectsJson },
  csv: { contentType: 'text/csv; charset=utf-8', ext: 'csv', format: formatSourceProjectsCsv },
  md: { contentType: 'text/markdown; charset=utf-8', ext: 'md', format: formatSourceProjectsMarkdown },
});

/** Mount owner-scoped summary and native GET/HEAD JSON/CSV/Markdown export endpoints on the source router. */
export function mountSourceExportRoutes(router, run) {
  router.get('/source-projects/summary', run(async (req, res, store) => {
    const filter = parseSourceExportQuery(req.query);
    const hydrated = await loadHydratedOwnerProjects(store);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.json({ ok: true, ...summarizeSourceProjects(hydrated, filter) });
  }));
  const serveExport = (kind, headOnly) => run(async (req, res, store) => {
    const spec = EXPORT_FORMATS[kind];
    const filter = parseSourceExportQuery(req.query);
    const hydrated = await loadHydratedOwnerProjects(store);
    const summary = summarizeSourceProjects(hydrated, filter);
    const body = spec.format(summary);
    const bytes = Buffer.byteLength(body, 'utf8');
    res.setHeader('Content-Type', spec.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="creative-studio-projects.${spec.ext}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(bytes));
    if (headOnly) { res.status(200).end(); return; }
    res.status(200).send(body);
  });
  for (const kind of Object.keys(EXPORT_FORMATS)) {
    router.get(`/source-projects/export.${kind}`, serveExport(kind, false));
    if (typeof router.head === 'function') router.head(`/source-projects/export.${kind}`, serveExport(kind, true));
  }
}
