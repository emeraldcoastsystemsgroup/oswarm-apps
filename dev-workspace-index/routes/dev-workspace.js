
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { DevModeRegistry, isDevWorkspaceQueryAllowed, refusalReason } = require('../tools/workspace-policy');
const { readDeclaredManifest } = require('../tools/workspace-manifest');

const DEFAULT_INDEX = path.join('data', 'dev-workspace-index.json');
const TOOL_NAME = 'dev_workspace_search';
const TOOL_INPUT_KEYS = Object.freeze(['query', 'limit']);
const MAX_QUERY_LENGTH = 200;
const MAX_LIMIT = 10;
const MAX_CATALOG_LIMIT = 200;
const EXCERPT_LENGTH = 420;
const VALID_SOURCES = new Set(['all', 'checkout', 'local-notes']);
const CALLER_OVERRIDE_HEADERS = Object.freeze([
  'x-oshal-owner',
  'x-owner',
  'x-user-sub',
  'x-caller-sub',
  'x-actor-sub',
  'x-forwarded-user',
  'x-impersonate-user',
]);
const ALLOWED_DOCS_QUERY_KEYS = new Set(['source', 'q', 'limit']);
const ALLOWED_SUMMARY_QUERY_KEYS = new Set(['source', 'q']);
const ALLOWED_EXPORT_QUERY_KEYS = new Set(['format', 'source', 'q', 'limit']);
const ALLOWED_SEARCH_QUERY_KEYS = new Set(['q', 'limit', 'source']);
const FORMULA_PREFIX_RE = /^[\s\u0000]*[=+\-@\t\r]/;
const CITATION_RULE = 'Cite the doc_id and path of every result you use; a claim without a doc_id from this index is not from the workspace.';
const SILENT = { debug() {}, info() {}, warn() {}, error() {} };

function fault(code, status = 400, reason = null) {
  return Object.assign(new Error(code), { code, status, statusCode: status, ...(reason ? { reason } : {}) });
}

function frameworkLogger() {
  try { return require('@/shared/logger').createChildLogger({ module: 'dev-workspace-index' }); } catch { return SILENT; }
}

const PACKAGE_NAME = 'dev-workspace-index';
const PACKAGE_SETTING = 'DEV_WORKSPACE_INDEX_ENABLED';
const LEGACY_SETTINGS = Object.freeze({ devConsole: 'OSHAL_DEV_CONSOLE_ENABLED', package: 'OSHAL_DEV_WORKSPACE_INDEX_ENABLED' });

/** The operator settings that open each gate, in the names this runtime reads them by. */
function operatorSettings(superadmin) {
  if (!superadmin || typeof superadmin.operatorSetting !== 'function') return LEGACY_SETTINGS;
  return { devConsole: superadmin.operatorSetting(PACKAGE_NAME, superadmin.DEV_CONSOLE_SETTING),
    package: superadmin.operatorSetting(PACKAGE_NAME, PACKAGE_SETTING) };
}

/** The ADR-077 double gate, read from the framework; a package test injects ctx.devWorkspaceGates. */
function resolveGates(ctx, logger) {
  if (ctx.devWorkspaceGates) return { settings: LEGACY_SETTINGS, ...ctx.devWorkspaceGates };
  try {
    const superadmin = require('@/shared/middleware/superadmin');
    return { devConsoleEnabled: () => superadmin.superAdminEnabled(), isSuperAdminSub: (sub) => superadmin.isSuperAdminSub(sub),
      settings: operatorSettings(superadmin) };
  } catch (error) {
    logger.error({ err: error }, 'superadmin module unavailable; developer workspace index fails closed');
    return { devConsoleEnabled: () => false, isSuperAdminSub: () => false, settings: LEGACY_SETTINGS };
  }
}

function loadIndex(file) {
  try {
    const index = JSON.parse(fs.readFileSync(file, 'utf8'));
    return index && Array.isArray(index.documents) ? index : null;
  } catch {
    return null;
  }
}

/** Document count per source (checkout, local-notes) of a loaded index. */
function sourceCounts(index) {
  return index.documents.reduce((acc, doc) => ({ ...acc, [doc.source || 'checkout']: (acc[doc.source || 'checkout'] || 0) + 1 }), {});
}

function searchIndex(index, query, limit = 5, source = 'all') {
  const terms = String(query || '').toLowerCase().split(/[^a-z0-9_-]+/).filter((term) => term.length > 1);
  if (!terms.length) return [];
  const size = Math.min(Math.max(Number(limit) || 5, 1), MAX_LIMIT);
  const srcFilter = VALID_SOURCES.has(source) ? source : 'all';
  return index.documents
    .filter((doc) => srcFilter === 'all' || (doc.source || 'checkout') === srcFilter)
    .map((doc) => {
      const haystack = `${doc.title} ${doc.path} ${doc.chunks.map((chunk) => chunk.text).join(' ')}`.toLowerCase();
      const score = terms.reduce((sum, term) => sum + (haystack.includes(term) ? 1 : 0), 0);
      const chunk = doc.chunks.find((candidate) => terms.some((term) => candidate.text.toLowerCase().includes(term)));
      return score ? { doc_id: doc.doc_id, title: doc.title, path: doc.path, source: doc.source || 'checkout', score, excerpt: chunk?.text.slice(0, EXCERPT_LENGTH) || '' } : null;
    }).filter(Boolean).sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, size);
}

function scrubWorkspaceText(value) {
  return String(value ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, 'Bearer [redacted]')
    .replace(
      /\b(access_token|refresh_token|oauth_token|api_key|client_secret|session_secret|token|authorization)\s*([:=])\s*([^\s,;'"&]+)/gi,
      '$1$2[redacted]',
    );
}

function assertNoOverrideHeader(req) {
  for (const h of CALLER_OVERRIDE_HEADERS) {
    const val = typeof req.get === 'function' ? req.get(h) : req.headers?.[h];
    if (val !== undefined && String(val).trim() !== '') throw fault('caller_override_refused', 400);
  }
}

function assertAllowedQueryParams(params, allowed) {
  const seen = new Set();
  for (const key of params.keys()) {
    if (!allowed.has(key) || seen.has(key)) throw fault('unsupported_query_param', 400);
    seen.add(key);
  }
}

function normalizeCatalogFilter(params, allowed = ALLOWED_DOCS_QUERY_KEYS) {
  assertAllowedQueryParams(params, allowed);
  const rawSource = String(params.get('source') || 'all').trim().toLowerCase() || 'all';
  if (!VALID_SOURCES.has(rawSource)) throw fault('invalid_source_filter', 400);
  const q = String(params.get('q') || '').trim().slice(0, MAX_QUERY_LENGTH);
  const rawLimit = params.has('limit') ? Number(params.get('limit')) : 50;
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.round(rawLimit), 1), MAX_CATALOG_LIMIT) : 50;
  return { source: rawSource, q, limit };
}

function filterDocuments(index, filter = {}) {
  const src = filter.source && VALID_SOURCES.has(filter.source) ? filter.source : 'all';
  const needle = String(filter.q || '').trim().toLowerCase();
  const limit = Math.min(Math.max(Number(filter.limit) || MAX_CATALOG_LIMIT, 1), MAX_CATALOG_LIMIT);
  const matched = index.documents
    .filter((doc) => {
      const docSource = doc.source || 'checkout';
      if (src !== 'all' && docSource !== src) return false;
      if (!needle) return true;
      return `${doc.doc_id || ''} ${doc.path || ''} ${doc.title || ''}`.toLowerCase().includes(needle);
    })
    .map((doc) => ({
      doc_id: String(doc.doc_id || ''),
      path: scrubWorkspaceText(doc.path || ''),
      title: scrubWorkspaceText(doc.title || ''),
      source: doc.source || 'checkout',
      chunkCount: Array.isArray(doc.chunks) ? doc.chunks.length : 0,
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
  return { matched: matched.length, documents: matched.slice(0, limit) };
}

function csvCell(value) {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function documentsToCsv(documents) {
  const lines = ['doc_id,path,title,source,chunk_count'];
  for (const doc of documents) {
    lines.push([
      csvCell(doc.doc_id),
      csvCell(scrubWorkspaceText(doc.path)),
      csvCell(scrubWorkspaceText(doc.title)),
      csvCell(doc.source),
      String(Number(doc.chunkCount) || 0),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

function documentsToMarkdown(data, exportedAt = new Date().toISOString()) {
  const srcParts = Object.keys(data.sources || {}).sort().map((k) => `${k}: ${data.sources[k]}`);
  const lines = [
    '# Developer Workspace Index Brief',
    '',
    `- Exported: ${exportedAt}`,
    `- Collection: ${data.collection || 'dev-workspace-local'}`,
    `- Filter: source=${data.filters?.source || 'all'}, query=${data.filters?.q || 'none'}`,
    `- Indexed: ${data.total} (${srcParts.length ? srcParts.join(', ') : 'none'}) · Matching: ${data.matched}`,
    '',
  ];
  if (!data.documents.length) {
    lines.push('_No indexed documents match the active filter._', '');
    return lines.join('\n');
  }
  data.documents.forEach((doc, idx) => {
    lines.push(`## ${idx + 1}. ${scrubWorkspaceText(doc.title || doc.path)}`);
    lines.push(`- Path: \`${scrubWorkspaceText(doc.path)}\` · ID: \`${doc.doc_id}\` · Source: ${doc.source} · Chunks: ${doc.chunkCount}`, '');
  });
  return lines.join('\n');
}

function setNoStore(res, isPrivate = false) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Cache-Control', isPrivate ? 'private, no-store' : 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
}

function toolInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fault('invalid_tool_input');
  if (Object.keys(input).some((key) => !TOOL_INPUT_KEYS.includes(key))) throw fault('invalid_tool_input');
  const query = typeof input.query === 'string' ? input.query.trim() : '';
  if (!query || query.length > MAX_QUERY_LENGTH) throw fault('invalid_tool_input');
  if (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > MAX_LIMIT)) throw fault('invalid_tool_input');
  return { query, limit: input.limit ?? 5 };
}

const DEV_MODE_ACTION = 'developer-workspace.dev-mode';

function sameOrigin(req) {
  const origin = req.get('origin');
  const host = req.get('host');
  const site = req.get('sec-fetch-site');
  if (!origin || !host || site === 'cross-site' || site === 'same-site') return false;
  const mediaType = req.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  const marked = req.get('x-oshal-dev-workspace') === '1' ||
    (mediaType === 'application/json' && req.body?.action === DEV_MODE_ACTION);
  if (!marked) return false;
  // TLS can end at a reverse proxy. In that case only browser same-origin metadata
  // and an exact HTTPS authority match can confirm the external browser origin.
  return origin === `${req.protocol}://${host}` || (site === 'same-origin' && origin === `https://${host}`);
}

function truthy(value) {
  return /^(1|true|yes|on)$/i.test(String(value || ''));
}

function buildCatalogPayload(index, declared, filter) {
  const view = filterDocuments(index, filter);
  return {
    collection: index.collection || declared.collection,
    generatedAt: index.generated_at || null,
    counts: index.counts || null,
    sources: sourceCounts(index),
    total: index.documents.length,
    matched: view.matched,
    filters: filter,
    documents: view.documents,
  };
}

/** The gate and the two operations behind it; every read of the index goes through admit(). */
function createGateway({ ctx, declared, gates, devMode, logger, indexPath }) {
  const actor = () => {
    const current = ctx.authorization?.currentActor?.();
    if (!current || current.isActive !== true || !current.sub || !current.issuer) throw fault('signed_in_owner_required', 401);
    return current;
  };
  const checks = (current) => ({
    devConsoleEnabled: gates.devConsoleEnabled() === true,
    superAdmin: gates.isSuperAdminSub(current.sub) === true,
    packageEnabled: truthy(process.env.OSHAL_DEV_WORKSPACE_INDEX_ENABLED) || truthy(process.env[PACKAGE_SETTING]),
    devMode: devMode.isEnabled(current),
  });
  const admit = (current) => {
    const evaluated = checks(current);
    if (!isDevWorkspaceQueryAllowed(evaluated)) throw fault('dev_workspace_unavailable', 403, refusalReason(evaluated));
    return evaluated;
  };
  const search = (current, query, limit, source = 'all') => {
    admit(current);
    const index = loadIndex(indexPath());
    if (!index) throw fault('dev_workspace_index_missing', 503);
    const results = searchIndex(index, query, limit, source);
    logger.info({ sub: current.sub, results: results.length, queryLength: query.length }, 'developer workspace search');
    return { query, source, results, collection: index.collection || declared.collection, generatedAt: index.generated_at || null, citation: CITATION_RULE };
  };
  const catalog = (current, filter) => {
    admit(current);
    const index = loadIndex(indexPath());
    if (!index) throw fault('dev_workspace_index_missing', 503);
    return buildCatalogPayload(index, declared, filter);
  };
  const switchDevMode = (current, on) => {
    const reason = refusalReason({ ...checks(current), devMode: true });
    if (reason) throw fault('dev_workspace_unavailable', 403, reason);
    const state = on ? devMode.enable(current) : devMode.disable(current);
    logger.info({ sub: current.sub, enabled: state.enabled, expiresAt: state.expiresAt }, 'developer workspace dev mode switched');
    return state;
  };
  return { actor, checks, admit, search, catalog, switchDevMode };
}

function handleSummary(gateway, req, res, headOnly) {
  setNoStore(res, true);
  assertNoOverrideHeader(req);
  const url = new URL(req.url, 'http://localhost');
  const filter = normalizeCatalogFilter(url.searchParams, ALLOWED_SUMMARY_QUERY_KEYS);
  const data = gateway.catalog(gateway.actor(), { ...filter, limit: MAX_CATALOG_LIMIT });
  const totalChunks = data.documents.reduce((acc, d) => acc + (Number(d.chunkCount) || 0), 0);
  const body = JSON.stringify({
    package: PACKAGE_NAME,
    collection: data.collection,
    generatedAt: data.generatedAt,
    counts: data.counts,
    sources: data.sources,
    filters: { source: filter.source, q: filter.q },
    total: data.total,
    matched: data.matched,
    totalChunks,
    topPaths: data.documents.slice(0, 10).map((d) => ({ doc_id: d.doc_id, path: d.path, source: d.source, chunkCount: d.chunkCount })),
  });
  if (typeof res.setHeader === 'function') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
  }
  if (headOnly) { res.status(200).end(); return; }
  res.status(200).send(body);
}

function handleExport(gateway, req, res, headOnly) {
  const url = new URL(req.url, 'http://localhost');
  const format = String(url.searchParams.get('format') || 'csv').trim().toLowerCase() || 'csv';
  setNoStore(res, format === 'md');
  assertNoOverrideHeader(req);
  if (format !== 'csv' && format !== 'json' && format !== 'md') throw fault('invalid_export_format', 400);
  const filter = normalizeCatalogFilter(url.searchParams, ALLOWED_EXPORT_QUERY_KEYS);
  const data = gateway.catalog(gateway.actor(), { ...filter, limit: MAX_CATALOG_LIMIT });
  const body = format === 'csv'
    ? documentsToCsv(data.documents)
    : format === 'md'
      ? documentsToMarkdown({ ...data, filters: { source: filter.source, q: filter.q } })
      : JSON.stringify({
        package: PACKAGE_NAME,
        collection: data.collection,
        generatedAt: data.generatedAt,
        counts: data.counts,
        sources: data.sources,
        filters: { source: filter.source, q: filter.q },
        total: data.total,
        matched: data.matched,
        documents: data.documents,
      }, null, 2);
  const contentType = format === 'csv'
    ? 'text/csv; charset=utf-8'
    : format === 'md'
      ? 'text/markdown; charset=utf-8'
      : 'application/json; charset=utf-8';
  if (typeof res.setHeader === 'function') {
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="dev-workspace-index.${format}"`);
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
  }
  if (headOnly) { res.status(200).end(); return; }
  res.status(200).send(body);
}

function handleQuery(gateway, req, res) {
  setNoStore(res);
  assertNoOverrideHeader(req);
  const url = new URL(req.url, 'http://localhost');
  assertAllowedQueryParams(url.searchParams, ALLOWED_SEARCH_QUERY_KEYS);
  const rawSource = String(url.searchParams.get('source') || 'all').trim().toLowerCase() || 'all';
  if (!VALID_SOURCES.has(rawSource)) throw fault('invalid_source_filter', 400);
  const { query, limit } = toolInput({ query: url.searchParams.get('q') || '', ...(url.searchParams.has('limit') ? { limit: Number(url.searchParams.get('limit')) } : {}) });
  res.json(gateway.search(gateway.actor(), query, limit, rawSource));
}

/** One handler per fixed method+path; anything else falls through to the framework. */
function createHandlers(gateway, { declared, devMode, indexPath, gates }) {
  const { actor, checks, admit, catalog, switchDevMode } = gateway;
  return {
    'GET /app': (_req, res) => { setNoStore(res); res.type('html').send(APP_HTML); },
    'GET /dev-mode': (_req, res) => {
      setNoStore(res);
      const current = actor();
      const evaluated = checks(current);
      res.json({ superAdmin: evaluated.superAdmin, devConsoleEnabled: evaluated.devConsoleEnabled, packageEnabled: evaluated.packageEnabled, devMode: devMode.state(current), ttlMinutes: declared.devModeTtlMinutes,
        reason: refusalReason({ ...evaluated, devMode: true }), settings: gates.settings });
    },
    'POST /dev-mode': (req, res) => {
      setNoStore(res);
      if (!sameOrigin(req)) throw fault('same_origin_action_required', 403);
      res.json({ devMode: switchDevMode(actor(), true) });
    },
    'DELETE /dev-mode': (req, res) => {
      setNoStore(res);
      if (!sameOrigin(req)) throw fault('same_origin_action_required', 403);
      res.json({ devMode: switchDevMode(actor(), false) });
    },
    'GET /status': (req, res) => {
      setNoStore(res);
      assertNoOverrideHeader(req);
      admit(actor());
      const index = loadIndex(indexPath());
      res.json({ enabled: true, devMode: true, indexPresent: Boolean(index), counts: index?.counts || null, sources: index ? sourceCounts(index) : null, generatedAt: index?.generated_at || null, collection: index?.collection || declared.collection });
    },
    'GET /query': (req, res) => handleQuery(gateway, req, res),
    'GET /documents': (req, res) => {
      setNoStore(res);
      assertNoOverrideHeader(req);
      const url = new URL(req.url, 'http://localhost');
      res.json(catalog(actor(), normalizeCatalogFilter(url.searchParams)));
    },
    'HEAD /summary': (req, res) => handleSummary(gateway, req, res, true),
    'GET /summary': (req, res) => handleSummary(gateway, req, res, false),
    'HEAD /export': (req, res) => handleExport(gateway, req, res, true),
    'GET /export': (req, res) => handleExport(gateway, req, res, false),
  };
}

function dispatcher(handlers, logger) {
  return (req, res, next) => {
    const pathname = req.url.split('?')[0];
    const handler = handlers[`${req.method} ${pathname}`];
    if (!handler) { next(); return; }
    const started = Date.now();
    try {
      handler(req, res);
      logger.info({ method: req.method, path: pathname, status: res.statusCode, durationMs: Date.now() - started }, 'developer workspace route');
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 503;
      setNoStore(res);
      if (status >= 500) logger.error({ err: error, method: req.method, path: pathname }, 'developer workspace route failed');
      else logger.warn({ code: error?.code, reason: error?.reason, method: req.method, path: pathname }, 'developer workspace route refused');
      if (req.method === 'HEAD' && typeof res.end === 'function') { res.status(status).end(); return; }
      res.status(status).json({ error: error?.code || 'dev_workspace_unavailable', ...(error?.reason ? { reason: error.reason } : {}) });
    }
  };
}

/**
 * @description Package route factory. Serves the Developer Workspace surface, the per-actor dev-mode
 * switch and the cited query, and registers the dev_workspace_search tool. Every read of the index
 * needs the ADR-077 capability, the super-admin allowlist, the package flag and server-held dev mode.
 * @param {object} ctx Per-package framework context (appPackageDir, authorization, tools); tests inject gates and clock.
 * @returns {Function} An express-compatible (req, res, next) handler.
 */
function createDevWorkspaceIndexRoutes(ctx = {}) {
  const logger = ctx.devWorkspaceLogger || frameworkLogger();
  const packageDir = path.resolve(ctx.appPackageDir || path.resolve(__dirname, '..'));
  const declared = readDeclaredManifest(packageDir);
  const indexPath = () => path.resolve(process.env.OSHAL_DEV_WORKSPACE_INDEX_PATH || path.join(packageDir, DEFAULT_INDEX));
  const gates = resolveGates(ctx, logger);
  const devMode = ctx.devWorkspaceDevMode || new DevModeRegistry({ ttlMs: declared.devModeTtlMinutes * 60_000 });
  const gateway = createGateway({ ctx, declared, gates, devMode, logger, indexPath });

  ctx.authorization?.registerResource?.('workspace', { authorize: async ({ actor: current }) => current?.isActive === true });
  ctx.tools?.register?.(TOOL_NAME, async (input) => {
    const current = gateway.actor();
    const { query, limit } = toolInput(input);
    return gateway.search(current, query, limit);
  });
  return dispatcher(createHandlers(gateway, { declared, devMode, indexPath, gates }), logger);
}

const APP_HTML = `<!doctype html><html lang="en" data-theme="midnight"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Developer Workspace Index</title>
<link rel="stylesheet" href="/shared/ui/css/surface-themes.css"><script src="/shared/ui/js/surface-theme.js"></script>
<style>:root{--dw-bg:var(--bg-primary,#0f1117);--dw-panel:var(--bg-card,#171a22);--dw-text:var(--text-primary,#e6e8ee);--dw-muted:var(--text-secondary,#b4bccb);--dw-line:var(--border-color,#2e3442);--dw-accent:var(--accent-primary,#7c9cff)}
[hidden]{display:none !important}.dw-skip{position:absolute;left:-9999px;top:auto;width:1px;height:1px;overflow:hidden}.dw-skip:focus{position:fixed;left:8px;top:8px;width:auto;height:auto;min-height:44px;padding:10px 14px;border-radius:8px;background:var(--dw-accent);color:#fff;font-weight:700;text-decoration:none;z-index:999;display:inline-flex;align-items:center}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--dw-accent);outline-offset:2px}
html,body{background:var(--dw-bg);color:var(--dw-text)}body{font:15px/1.5 system-ui,sans-serif;margin:0;padding:16px;max-width:880px}h1{font-size:1.25rem}p{color:var(--dw-text)}code{color:var(--dw-accent);overflow-wrap:anywhere}legend,label{color:var(--dw-muted)}fieldset{border:1px solid var(--dw-line);border-radius:8px;margin:12px 0;padding:12px;background:var(--dw-panel)}button,input{font:inherit;color:var(--dw-text);background:var(--dw-bg);border:1px solid var(--dw-line);border-radius:6px;min-height:44px;padding:8px 12px;box-sizing:border-box}select{font:inherit;color:var(--dw-text);background:var(--dw-bg);border:1px solid var(--dw-line);border-radius:6px;min-height:44px;padding:8px 12px;box-sizing:border-box;max-width:100%}button{margin:4px 8px 4px 0;cursor:pointer}button:hover,.dw-link:hover{border-color:var(--dw-accent)}.dw-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px}.dw-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.dw-chip{margin:0;border-radius:999px;font-size:13px;font-weight:600;padding:0 14px;min-height:44px}.dw-chip[aria-pressed="true"]{background:var(--dw-accent);border-color:var(--dw-accent);color:#fff}.dw-link{display:inline-flex;align-items:center;justify-content:center;min-height:44px;min-width:44px;padding:8px 12px;border:1px solid var(--dw-line);border-radius:6px;background:var(--dw-bg);color:var(--dw-text);text-decoration:none;box-sizing:border-box}.dw-docs{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}.dw-docs li button{width:100%;text-align:left;margin:0;overflow-wrap:anywhere}pre{white-space:pre-wrap;color:var(--dw-text);background:var(--dw-panel);border:1px solid var(--dw-line);padding:12px;border-radius:8px;max-height:60vh;overflow:auto}#state{font-weight:600;overflow-wrap:anywhere}fieldset{min-width:0}input{max-width:100%;box-sizing:border-box}pre:empty{display:none}</style></head><body>
<a class="dw-skip" id="skipWorkspace" href="#mainWorkspace">Skip to workspace index</a>
<main id="mainWorkspace" tabindex="-1"><h1>Developer Workspace Index</h1>
<p>A dev-console-only, cited index of this checkout's documentation for Open Swarm developers. Build it with <code>node tools/workspace-index.js --root &lt;checkout&gt;</code> from the package. Normal conversations cannot reach it: a super-admin turns dev mode on here, and it expires or ends with the process.</p>
<fieldset><legend>Dev mode</legend><p id="state">Checking…</p><button id="on" type="button">Turn dev mode on</button><button id="off" type="button">Turn dev mode off</button></fieldset>
<fieldset><legend>Ask for a document</legend><label>Query <input id="q" placeholder="ADR-077, a backlog title, a runbook, tonight's handover" size="48"></label> <label>Source <select id="src"><option value="all">All sources</option><option value="checkout">Checkout</option><option value="local-notes">Local notes</option></select></label> <button id="go" type="button">Search</button></fieldset>
<fieldset><legend>Indexed catalog</legend><p id="idxSummary">Turn dev mode on to view indexed documents and export the catalog.</p><div id="srcChips" class="dw-chips" role="group" aria-label="Filter indexed documents by source"></div><div class="dw-row"><a id="expCsv" class="dw-link" href="/api/dev-workspace-index/export?format=csv" download="dev-workspace-index.csv">Export CSV</a><a id="expJson" class="dw-link" href="/api/dev-workspace-index/export?format=json" download="dev-workspace-index.json">Export JSON</a><a id="expMd" class="dw-link" href="/api/dev-workspace-index/export?format=md" download="dev-workspace-index.md">Brief (.md)</a></div><ul id="docs" class="dw-docs" aria-live="polite"></ul></fieldset>
<pre id="out" aria-live="polite"></pre></main>
<script>
(function(){var base='/api/dev-workspace-index';var out=document.getElementById('out');var state=document.getElementById('state');var settings={};
function reasonText(code){var s={dev_console_disabled:'The developer console is off on this installation. The operator turns it on by setting '+(settings.devConsole||'the developer console setting')+'=true.',
 super_admin_required:'Only the installation administrator can use the developer console, and this account is not the administrator.',
 package_disabled:'The workspace index package is off. The operator turns it on by setting '+(settings.package||'the package setting')+'=true.',
 dev_mode_off:'Dev mode is off. Turn it on above to search.',
 same_origin_action_required:'That action has to come from this page; reload it and try again.',
 signed_in_owner_required:'Sign in to use the developer console.',
 dev_workspace_index_missing:'The workspace index has not been built yet. Build it with node tools/workspace-index.js --root <checkout> from the package.',
 invalid_source_filter:'Choose All sources, Checkout, or Local notes.',
 invalid_export_format:'Choose CSV, JSON, or Markdown export.',
 invalid_tool_input:'Type a search of 1 to 200 characters.'};return s[code]||('The developer console refused this ('+code+').');}
function refusal(status,body){var code=(body&&(body.reason||body.error))||('HTTP '+status);return reasonText(code);}
function say(text){out.textContent=text;}
function onOff(v){return v?'on':'off';}
function selectedSource(){var s=document.getElementById('src');return (s&&s.value)||'all';}
function syncExportLinks(){var src=selectedSource();var q=(document.getElementById('q')&&document.getElementById('q').value||'').trim();
 var tail=(src&&src!=='all'?'&source='+encodeURIComponent(src):'')+(q?'&q='+encodeURIComponent(q):'');
 [['expCsv','csv'],['expJson','json'],['expMd','md']].forEach(function(pair){var el=document.getElementById(pair[0]);if(el&&el.setAttribute)el.setAttribute('href',base+'/export?format='+pair[1]+tail);});}
function renderSourceChips(total,srcMap){var host=document.getElementById('srcChips');if(!host||typeof document.createElement!=='function')return;
 var cur=selectedSource();while(host.firstChild)host.removeChild(host.firstChild);
 [['all','All ('+(total||0)+')'],['checkout','Checkout ('+((srcMap&&srcMap.checkout)||0)+')'],['local-notes','Local notes ('+((srcMap&&srcMap['local-notes'])||0)+')']].forEach(function(d){
  var b=document.createElement('button');b.type='button';b.className='dw-chip';b.setAttribute('data-source',d[0]);b.setAttribute('aria-pressed',cur===d[0]?'true':'false');b.textContent=d[1];
  b.onclick=function(){var sel=document.getElementById('src');if(sel)sel.value=d[0];syncExportLinks();loadCatalog();};host.appendChild(b);});}
function renderDocs(data){var sum=document.getElementById('idxSummary');var list=document.getElementById('docs');if(!sum||!list)return;
 var srcMap=data.sources||{};var parts=Object.keys(srcMap).sort().map(function(k){return k+': '+srcMap[k];});
 sum.textContent='Indexed '+data.total+' document'+(data.total===1?'':'s')+' ('+(parts.length?parts.join(', '):'none')+'). Showing '+data.documents.length+' of '+data.matched+' matching.';
 renderSourceChips(data.total,srcMap);
 if(typeof document.createElement!=='function')return;
 while(list.firstChild)list.removeChild(list.firstChild);
 data.documents.slice(0,25).forEach(function(doc){var li=document.createElement('li');var btn=document.createElement('button');btn.type='button';
  btn.textContent=doc.title+' — '+doc.path+' ['+doc.source+', '+doc.chunkCount+' chunk'+(doc.chunkCount===1?'':'s')+']';
  btn.onclick=function(){var qEl=document.getElementById('q');if(qEl){qEl.value=doc.doc_id;syncExportLinks();search();}};
  li.appendChild(btn);list.appendChild(li);});}
function loadCatalog(){var sum=document.getElementById('idxSummary');if(!sum)return;syncExportLinks();
 var src=selectedSource();var q=(document.getElementById('q')&&document.getElementById('q').value||'').trim();
 var qs='?source='+encodeURIComponent(src)+(q?'&q='+encodeURIComponent(q):'');
 call('GET','/documents'+qs).then(function(x){if(x.s===200){renderDocs(x.b);}else{sum.textContent=refusal(x.s,x.b);var list=document.getElementById('docs');if(list){while(list.firstChild)list.removeChild(list.firstChild);}}}).catch(function(){});}
function call(method,path){var options={method:method,credentials:'same-origin'};
 if(method==='POST'||method==='DELETE'){options.headers={'content-type':'application/json','x-oshal-dev-workspace':'1'};options.body=JSON.stringify({action:'${DEV_MODE_ACTION}'});}
 return fetch(base+path,options).then(function(r){return r.json().catch(function(){return {};}).then(function(b){return {s:r.status,b:b};});});}
function refresh(){syncExportLinks();call('GET','/dev-mode').then(function(x){
 if(x.s!==200){state.textContent=refusal(x.s,x.b);return;}
 var b=x.b;settings=b.settings||{};
 var facts=' Administrator: '+(b.superAdmin?'yes':'no')+'. Developer console: '+onOff(b.devConsoleEnabled)+'. Package: '+onOff(b.packageEnabled)+'.';
 if(b.reason){state.textContent=reasonText(b.reason)+facts;return;}
 var active=Boolean(b.devMode&&b.devMode.enabled);
 state.textContent=(active?'Dev mode is on until '+new Date(b.devMode.expiresAt).toLocaleString()+'.':'Dev mode is off. Turn it on to search.')+facts;
 if(active&&typeof document.createElement==='function'){loadCatalog();}
}).catch(function(){state.textContent='The developer console could not be reached. Check the connection and reload.';});}
function toggle(method){call(method,'/dev-mode').then(function(x){say(x.s===200?(x.b.devMode&&x.b.devMode.enabled?'Dev mode is on.':'Dev mode is off.'):refusal(x.s,x.b));refresh();});}
function results(b){if(!b.results||!b.results.length)return 'No document in the index matches "'+b.query+'".';
 return b.results.map(function(r){return r.title+' ('+r.path+', '+r.doc_id+')\\n'+r.excerpt;}).join('\\n\\n')+'\\n\\n'+(b.citation||'');}
document.getElementById('on').onclick=function(){toggle('POST');};
document.getElementById('off').onclick=function(){toggle('DELETE');};
function search(){syncExportLinks();var q=document.getElementById('q').value;var src=selectedSource();
 var qs='?q='+encodeURIComponent(q)+(src&&src!=='all'?'&source='+encodeURIComponent(src):'');
 call('GET','/query'+qs).then(function(x){say(x.s===200?results(x.b):refusal(x.s,x.b));});}
document.getElementById('go').onclick=search;
document.getElementById('q').onkeydown=function(e){if(e.key==='Enter'){e.preventDefault();search();}};
var qEl=document.getElementById('q');if(qEl&&qEl.addEventListener)qEl.addEventListener('input',syncExportLinks);
var srcEl=document.getElementById('src');if(srcEl&&srcEl.addEventListener)srcEl.addEventListener('change',function(){syncExportLinks();loadCatalog();});
refresh();})();
</script></body></html>`;

module.exports = { CALLER_OVERRIDE_HEADERS, CITATION_RULE, DEFAULT_INDEX, TOOL_NAME, createDevWorkspaceIndexRoutes, documentsToCsv, documentsToMarkdown, filterDocuments, loadIndex, scrubWorkspaceText, searchIndex, toolInput };
