
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Router } = require('express');

const ALLOWED_PAGE_QUERIES = new Set(['v', 'audience', 'draft']);
export const CALLER_OVERRIDE_HEADERS = Object.freeze([
  'x-oshal-owner',
  'x-owner',
  'x-user-sub',
  'x-caller-sub',
  'x-actor-sub',
  'x-forwarded-user',
  'x-impersonate-user',
]);
const OVERRIDE_HEADERS = Object.freeze([
  ...CALLER_OVERRIDE_HEADERS,
  'x-user-id',
  'x-remote-user',
  'x-auth-user',
]);
const VALID_SUITES = new Set([
  'all',
  'ai-productivity',
  'ai-knowledge',
  'ai-engineering',
  'ai-finance',
  'ai-creative',
  'ai-home',
]);
const VALID_APPROVALS = new Set(['all', 'required', 'direct']);
const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

const UI_ASSETS = new Map([
  ['forge.css', { file: 'forge.css', type: 'text/css; charset=utf-8' }],
  ['forge-model.js', { file: 'forge-model.js', type: 'text/javascript; charset=utf-8' }],
  ['forge.js', { file: 'forge.js', type: 'text/javascript; charset=utf-8' }],
]);

export const STARTER_BLUEPRINTS = Object.freeze([
  Object.freeze({
    id: 'meeting-action-extractor',
    name: 'Meeting Action Extractor',
    suite: 'ai-productivity',
    requireApproval: false,
    task: 'Read a pasted meeting transcript and extract each action item with its owner, due date, and open questions.',
    ioContract: 'Input: pasted transcript text. Output: markdown table with Action, Owner, Due Date, and Open Question.',
    guardrails: 'Never invent owners or dates. Omit personal phone numbers, credentials, and private account identifiers.',
    permissionBoundary: 'Caller-scoped personal package; direct sequential completion; no shell or outbound egress.',
  }),
  Object.freeze({
    id: 'policy-sop-summarizer',
    name: 'Policy & SOP Summarizer',
    suite: 'ai-knowledge',
    requireApproval: false,
    task: 'Summarize an internal policy or standard operating procedure into required steps, owners, and exception rules.',
    ioContract: 'Input: policy text or pasted handbook excerpt. Output: structured checklist plus exceptions section.',
    guardrails: 'Quote policy constraints faithfully and mark missing guidance as an open question instead of guessing.',
    permissionBoundary: 'Caller-scoped personal package; read-only text synthesis; no external connectors.',
  }),
  Object.freeze({
    id: 'release-change-digest',
    name: 'Release Change Digest',
    suite: 'ai-engineering',
    requireApproval: true,
    task: 'Turn release notes or pull request summaries into an operator-ready deployment checklist and rollback summary.',
    ioContract: 'Input: changelog or PR notes. Output: Breaking Changes, Verification Steps, and Rollback Checklist.',
    guardrails: 'Never emit shell commands that delete data or reveal tokens, host secrets, or private endpoints.',
    permissionBoundary: 'Caller-scoped personal package; human Admin confirmation gate before delivery.',
  }),
  Object.freeze({
    id: 'invoice-receipt-auditor',
    name: 'Invoice & Receipt Auditor',
    suite: 'ai-finance',
    requireApproval: true,
    task: 'Review pasted invoice line items and flag math discrepancies, duplicate charges, and missing tax fields.',
    ioContract: 'Input: pasted invoice breakdown. Output: Summary table of verified totals and flagged anomalies.',
    guardrails: 'Never repeat bank account numbers, routing numbers, card digits, or tax identification numbers.',
    permissionBoundary: 'Caller-scoped personal package; human Admin confirmation gate before delivery.',
  }),
  Object.freeze({
    id: 'storyboard-brief-refiner',
    name: 'Storyboard Brief Refiner',
    suite: 'ai-creative',
    requireApproval: false,
    task: 'Refine a rough creative pitch into a structured scene-by-scene storyboard brief with visual and audio cues.',
    ioContract: 'Input: short concept paragraph. Output: numbered scene table with Shot, Visual Cue, and Narration.',
    guardrails: 'Keep outputs original and avoid copying third-party copyrighted scripts or private personal data.',
    permissionBoundary: 'Caller-scoped personal package; direct sequential completion; no outbound network egress.',
  }),
  Object.freeze({
    id: 'home-maintenance-planner',
    name: 'Home Maintenance Planner',
    suite: 'ai-home',
    requireApproval: true,
    task: 'Organize seasonal home inspection notes into a prioritized maintenance checklist with safety reminders.',
    ioContract: 'Input: pasted room or appliance notes. Output: Priority, Task, Cadence, and Safety Check table.',
    guardrails: 'Flag electrical, gas, or structural hazards for licensed professionals; never store home security codes.',
    permissionBoundary: 'Caller-scoped personal package; human Admin confirmation gate before delivery.',
  }),
]);

export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value).replace(CONTROL, '').replace(/\r\n|\r|\n/g, ' ');
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function blueprintsToCsv(blueprints) {
  const headers = [
    'Blueprint ID',
    'Name',
    'Suite',
    'Approval Gate',
    'Task',
    'Input & Output Contract',
    'Guardrails',
    'Permission Boundary',
  ];
  const rows = blueprints.map((b) => [
    b.id,
    b.name,
    b.suite,
    b.requireApproval ? 'required' : 'direct',
    b.task,
    b.ioContract,
    b.guardrails,
    b.permissionBoundary,
  ]);
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function scrubForgeText(value) {
  return String(value ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, 'Bearer [redacted]')
    .replace(
      /\b(access_token|refresh_token|oauth_token|api_key|client_secret|session_secret|token|authorization)\s*([:=])\s*([^\s,;'"&]+)/gi,
      '$1$2[redacted]',
    );
}

export function blueprintsToMarkdown(allBlueprints, filtered, filter, generatedAt = new Date().toISOString()) {
  const approvalCount = allBlueprints.filter((b) => b.requireApproval).length;
  const lines = [
    '# Bot Forge Starter Blueprints Brief',
    '',
    `- Exported: ${generatedAt}`,
    `- Filter: suite=${filter.suite}, approval=${filter.approval}, query=${filter.q || 'none'}`,
    `- Total blueprints: ${allBlueprints.length} (${approvalCount} approval-gated, ${allBlueprints.length - approvalCount} direct) · Matching: ${filtered.length}`,
    '',
  ];
  if (!filtered.length) {
    lines.push('_No starter blueprints match the active filter._', '');
    return lines.join('\n');
  }
  filtered.forEach((bp, idx) => {
    lines.push(`## ${idx + 1}. ${scrubForgeText(bp.name)} (\`${bp.id}\`)`);
    lines.push(`- Suite: ${bp.suite} · Approval gate: ${bp.requireApproval ? 'required' : 'direct'}`);
    lines.push(`- Task: ${scrubForgeText(bp.task)}`);
    lines.push(`- Contract: ${scrubForgeText(bp.ioContract)}`);
    lines.push(`- Guardrails: ${scrubForgeText(bp.guardrails)}`, '');
  });
  return lines.join('\n');
}

export function parseBlueprintFilter(query) {
  const raw = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(raw)) {
    if ((key !== 'suite' && key !== 'approval' && key !== 'q') || Array.isArray(raw[key])) {
      const err = new Error(`Unsupported filter parameter: ${key}.`);
      err.code = 'bot_forge_invalid_filter';
      throw err;
    }
  }
  const suite = raw.suite === undefined || raw.suite === '' ? 'all' : String(raw.suite).trim().toLowerCase();
  if (!VALID_SUITES.has(suite)) {
    const err = new Error('Suite filter must be all or a supported catalog shelf.');
    err.code = 'bot_forge_invalid_filter';
    throw err;
  }
  const approval = raw.approval === undefined || raw.approval === '' ? 'all' : String(raw.approval).trim().toLowerCase();
  if (!VALID_APPROVALS.has(approval)) {
    const err = new Error('Approval filter must be all, required, or direct.');
    err.code = 'bot_forge_invalid_filter';
    throw err;
  }
  const q = raw.q === undefined ? '' : String(raw.q).replace(CONTROL, '').trim();
  if (q.length > 80) {
    const err = new Error('Search query must be 80 characters or fewer.');
    err.code = 'bot_forge_invalid_filter';
    throw err;
  }
  return { suite, approval, q };
}

export function filterBlueprints(blueprints, filter) {
  const needle = filter.q.toLowerCase();
  return blueprints.filter((b) => {
    if (filter.suite !== 'all' && b.suite !== filter.suite) return false;
    if (filter.approval === 'required' && !b.requireApproval) return false;
    if (filter.approval === 'direct' && b.requireApproval) return false;
    if (!needle) return true;
    return [b.id, b.name, b.suite, b.task, b.ioContract, b.guardrails].join(' ').toLowerCase().includes(needle);
  });
}

function callerSub(req) {
  const oidc = req && req.oidc;
  if (oidc?.isAuthenticated?.() !== true) return null;
  const sub = oidc.user?.sub || oidc.user?.oid;
  return typeof sub === 'string' && sub.trim() ? sub.trim() : null;
}

function guardAuthenticatedRead(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const sub = callerSub(req);
  if (!sub) {
    res.status(401).json({ error: 'not_authenticated', message: 'Sign in to access Bot Forge blueprints.' });
    return null;
  }
  if (OVERRIDE_HEADERS.some((h) => req.headers?.[h] != null)) {
    res.status(400).json({ error: 'caller_override_refused', message: 'Caller identity override headers are refused.' });
    return null;
  }
  return sub;
}

function resolvePackageRoot(ctx) {
  if (ctx && typeof ctx.appPackageDir === 'string' && ctx.appPackageDir.trim()) {
    return fs.realpathSync(ctx.appPackageDir);
  }
  return fs.realpathSync(path.resolve(import.meta.dirname, '..'));
}

function readBoundedToolAsset(packageRoot, fileName) {
  const toolsRoot = path.join(packageRoot, 'tools');
  const candidate = fs.realpathSync(path.join(toolsRoot, fileName));
  const rel = path.relative(toolsRoot, candidate);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('tool asset escapes tools directory');
  }
  return fs.readFileSync(candidate, 'utf8');
}

function validatePageQuery(query) {
  const keys = Object.keys(query || {});
  if (keys.some((key) => !ALLOWED_PAGE_QUERIES.has(key))) return false;
  if (query?.draft !== undefined && (typeof query.draft !== 'string' || !/^[0-9a-f-]{36}$/i.test(query.draft))) {
    return false;
  }
  return true;
}

function createBlueprintSummaryHandler(headOnly) {
  return (req, res) => {
    if (!guardAuthenticatedRead(req, res)) return;
    let filter;
    try {
      filter = parseBlueprintFilter(req.query);
    } catch (err) {
      res.status(400).json({ error: err.code || 'bot_forge_invalid_filter', message: err.message });
      return;
    }
    const filtered = filterBlueprints(STARTER_BLUEPRINTS, filter);
    const bySuite = {};
    for (const item of STARTER_BLUEPRINTS) bySuite[item.suite] = (bySuite[item.suite] || 0) + 1;
    const body = JSON.stringify({
      schema: 'bot-forge-blueprints-summary.v1',
      generatedAt: new Date().toISOString(),
      filter,
      totals: {
        all: STARTER_BLUEPRINTS.length,
        matching: filtered.length,
        approvalRequired: STARTER_BLUEPRINTS.filter((b) => b.requireApproval).length,
        direct: STARTER_BLUEPRINTS.filter((b) => !b.requireApproval).length,
      },
      bySuite,
      blueprints: filtered,
    });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly) { res.status(200).end(); return; }
    res.status(200).send(body);
  };
}

function createBlueprintExportHandler(format, headOnly) {
  return (req, res) => {
    if (!guardAuthenticatedRead(req, res)) return;
    let filter;
    try {
      filter = parseBlueprintFilter(req.query);
    } catch (err) {
      res.status(400).json({ error: err.code || 'bot_forge_invalid_filter', message: err.message });
      return;
    }
    const filtered = filterBlueprints(STARTER_BLUEPRINTS, filter);
    const body = format === 'csv'
      ? blueprintsToCsv(filtered)
      : format === 'md'
        ? blueprintsToMarkdown(STARTER_BLUEPRINTS, filtered, filter)
        : `${JSON.stringify({ schema: 'bot-forge-blueprints.v1', generatedAt: new Date().toISOString(), filter, total: STARTER_BLUEPRINTS.length, blueprints: filtered }, null, 2)}\n`;
    const filename = `bot-forge-blueprints.${format}`;
    const contentType = format === 'csv'
      ? 'text/csv; charset=utf-8'
      : format === 'md'
        ? 'text/markdown; charset=utf-8'
        : 'application/json; charset=utf-8';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly) { res.status(200).end(); return; }
    res.status(200).send(body);
  };
}

function handleContract(_req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.json({
    package: 'codex-packer',
    version: '1.3.4',
    publishMode: 'caller-scoped-authored',
    requiresPermissionPreview: true,
    zeroGitCommitRequired: true,
    defaultWorkerBot: 'codex-packer',
    endpoints: {
      agents: '/api/agents',
      definitions: '/api/workflow-studio/definitions',
      blueprintsSummary: '/api/codex-packer/blueprints/summary',
      blueprintsExportCsv: '/api/codex-packer/blueprints/export.csv',
      blueprintsExportJson: '/api/codex-packer/blueprints/export.json',
      blueprintsExportMd: '/api/codex-packer/blueprints/export.md',
    },
  });
}

export function createBotForgeRoutes(ctx = {}) {
  const router = Router();
  const packageRoot = resolvePackageRoot(ctx);

  const serveWorkspace = (req, res) => {
    if (!validatePageQuery(req.query)) {
      res.status(400).json({ error: 'bot_forge_invalid_query', message: 'Unsupported query parameter on Bot Forge workspace.' });
      return;
    }
    const html = readBoundedToolAsset(packageRoot, 'forge.html');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type('text/html; charset=utf-8').send(html);
  };

  router.get('/', serveWorkspace);
  router.get('/app', serveWorkspace);

  router.get('/ui/:asset', (req, res) => {
    const entry = UI_ASSETS.get(String(req.params?.asset || ''));
    if (!entry) {
      res.status(404).json({ error: 'bot_forge_asset_not_found' });
      return;
    }
    const body = readBoundedToolAsset(packageRoot, entry.file);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(entry.type).send(body);
  });

  router.get('/contract', handleContract);
  router.get('/blueprints/summary', createBlueprintSummaryHandler(false));
  router.head('/blueprints/summary', createBlueprintSummaryHandler(true));
  router.get('/blueprints/export.csv', createBlueprintExportHandler('csv', false));
  router.head('/blueprints/export.csv', createBlueprintExportHandler('csv', true));
  router.get('/blueprints/export.json', createBlueprintExportHandler('json', false));
  router.head('/blueprints/export.json', createBlueprintExportHandler('json', true));
  router.get('/blueprints/export.md', createBlueprintExportHandler('md', false));
  router.head('/blueprints/export.md', createBlueprintExportHandler('md', true));

  return router;
}
