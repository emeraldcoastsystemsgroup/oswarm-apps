'use strict';

const crypto = require('node:crypto');
const loop = require('./advocate-loop');
const { SAMPLE_CHARTER } = require('./advocate-seed');

const newId = () => crypto.randomUUID();
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const VALID_ITEM_KINDS = new Set(['task', 'evidence', 'blocker', 'note']);
const VALID_ITEM_STATUSES = new Set(['open', 'in_progress', 'done', 'blocked']);
const VALID_BRIEF_KINDS = new Set(['spend', 'decision', 'gate_review']);
const VALID_REQUEST_KINDS = new Set(['fix', 'resource', 'capability', 'bot']);
const VALID_PRIORITIES = new Set(['low', 'normal', 'high']);

const DEFAULT_CUSTOM_GATES = [
  { code: 'G0', name: 'Scope & Discovery', scope_allowed: ['research', 'design', 'cost_plan'], exit_criteria: ['Problem & constraints documented'] },
  { code: 'G1', name: 'Build & Verification', scope_allowed: ['build_software', 'verify_staging', 'prepare_briefs'], exit_criteria: ['Staging verification recorded'] },
  { code: 'G2', name: 'Owner Launch Sign-off', scope_allowed: ['publish_sites', 'draft_campaigns'], exit_criteria: ['Owner go-live sign-off recorded'] },
];

function slugify(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
}

function normalizeCustomGates(rawGates) {
  const src = Array.isArray(rawGates) && rawGates.length ? rawGates : DEFAULT_CUSTOM_GATES;
  if (src.length > 12) return { ok: false, status: 422, error: 'charter may declare at most 12 gates' };
  const seen = new Set();
  const gates = [];
  for (let i = 0; i < src.length; i += 1) {
    const g = src[i] || {};
    const name = String(g.name || '').trim().slice(0, 140);
    if (!name) return { ok: false, status: 422, error: `gate #${i + 1} requires a name` };
    const code = String(g.code || `G${i}`).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12) || `G${i}`;
    if (seen.has(code)) return { ok: false, status: 422, error: `duplicate gate code: ${code}` };
    seen.add(code);
    const criteria = Array.isArray(g.exit_criteria)
      ? g.exit_criteria.map((c) => String(c || '').trim().slice(0, 200)).filter(Boolean)
      : [`${name} verified`];
    const scope = Array.isArray(g.scope_allowed)
      ? g.scope_allowed.map((s) => String(s || '').trim().slice(0, 60)).filter(Boolean)
      : ['research', 'build_software', 'prepare_briefs'];
    gates.push({ sequence: i, code, name, status: i === 0 ? 'working' : 'locked', scope_allowed: scope, exit_criteria: criteria.length ? criteria : [`${name} verified`] });
  }
  return { ok: true, gates };
}

/** Create a custom owner charter enforcing hard $0 autonomous spend. */
async function createCustomCharter(pool, sub, input = {}) {
  const title = String(input.title || '').trim().slice(0, 160);
  const goal = String(input.goal_statement || '').trim().slice(0, 1200);
  if (!title || !goal) return { ok: false, status: 422, error: 'title and goal_statement are required' };
  const slug = slugify(input.slug || title);
  if (!SLUG_RE.test(slug)) return { ok: false, status: 422, error: 'slug must start with a lowercase letter or digit' };
  const stuckLimit = input.stuck_limit === undefined ? 4 : Number(input.stuck_limit);
  const driftLimit = input.drift_limit === undefined ? 3 : Number(input.drift_limit);
  if (!Number.isInteger(stuckLimit) || stuckLimit < 1 || stuckLimit > 20 || !Number.isInteger(driftLimit) || driftLimit < 1 || driftLimit > 20) {
    return { ok: false, status: 422, error: 'stuck_limit and drift_limit must be integers between 1 and 20' };
  }
  const normalized = normalizeCustomGates(input.gates);
  if (!normalized.ok) return normalized;
  const stage = ['stage_0', 'stage_1', 'stage_2', 'stage_3'].includes(String(input.budget_stage || '')) ? String(input.budget_stage) : 'stage_0';
  return withTx(pool, async (q) => {
    const dup = (await q.query('SELECT id FROM advocate_charters WHERE owner_sub = $1 AND slug = $2', [sub, slug])).rows[0];
    if (dup) return { ok: false, status: 409, error: 'a charter with that slug already exists' };
    const charterId = newId();
    await q.query(`INSERT INTO advocate_charters (id, owner_sub, slug, title, goal_statement, status, budget_stage, autonomous_spend_cap_cents, stuck_limit, drift_limit)
      VALUES ($1, $2, $3, $4, $5, 'active', $6, 0, $7, $8)`,
    [charterId, sub, slug, title, goal, stage, stuckLimit, driftLimit]);
    for (const g of normalized.gates) {
      await q.query(`INSERT INTO advocate_gates (id, owner_sub, charter_id, sequence, code, name, status, scope_allowed_json, exit_criteria_json)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [newId(), sub, charterId, g.sequence, g.code, g.name, g.status, JSON.stringify(g.scope_allowed), JSON.stringify(g.exit_criteria)]);
    }
    return { ok: true, charter_id: charterId, slug, gates_created: normalized.gates.length };
  });
}

async function resolveOwnedCharter(pool, sub, charterId) {
  return (await pool.query('SELECT id, slug FROM advocate_charters WHERE owner_sub = $1 AND (id = $2 OR slug = $2)', [sub, charterId])).rows[0] || null;
}

async function addWorkspaceItem(pool, sub, charterId, input = {}) {
  const kind = String(input.kind || '');
  const title = String(input.title || '').trim().slice(0, 200);
  if (!title || !VALID_ITEM_KINDS.has(kind)) return { ok: false, status: 422, error: 'kind (task|evidence|blocker|note) and title are required' };
  const charter = await resolveOwnedCharter(pool, sub, charterId);
  if (!charter) return { ok: false, status: 404, error: 'charter not found' };
  const status = VALID_ITEM_STATUSES.has(String(input.status || '')) ? String(input.status) : (kind === 'evidence' ? 'done' : 'open');
  const gateId = input.gate_id ? String(input.gate_id) : null;
  const id = newId();
  await pool.query(`INSERT INTO advocate_workspace_items (id, owner_sub, charter_id, gate_id, kind, criterion, title, detail, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
  [id, sub, charter.id, gateId, kind, input.criterion ? String(input.criterion).trim().slice(0, 200) : null, title,
    input.detail ? String(input.detail).trim().slice(0, 1500) : null, status]);
  return { ok: true, item_id: id, status };
}

async function updateWorkspaceItemStatus(pool, sub, charterId, itemId, nextStatus) {
  const status = String(nextStatus || '');
  if (!VALID_ITEM_STATUSES.has(status)) return { ok: false, status: 422, error: 'status must be open, in_progress, done, or blocked' };
  const charter = await resolveOwnedCharter(pool, sub, charterId);
  if (!charter) return { ok: false, status: 404, error: 'charter not found' };
  const existing = (await pool.query('SELECT id FROM advocate_workspace_items WHERE owner_sub = $1 AND charter_id = $2 AND id = $3', [sub, charter.id, itemId])).rows[0];
  if (!existing) return { ok: false, status: 404, error: 'workspace item not found' };
  await pool.query('UPDATE advocate_workspace_items SET status = $1 WHERE owner_sub = $2 AND charter_id = $3 AND id = $4', [status, sub, charter.id, itemId]);
  return { ok: true, item_id: itemId, status };
}

async function createBrief(pool, sub, charterId, input = {}) {
  const kind = String(input.kind || 'spend');
  const title = String(input.title || '').trim().slice(0, 200);
  const recommendation = String(input.recommendation || '').trim().slice(0, 1500);
  const oneTime = input.one_time_cents === undefined ? 0 : Number(input.one_time_cents);
  const monthly = input.monthly_cents === undefined ? 0 : Number(input.monthly_cents);
  if (!VALID_BRIEF_KINDS.has(kind) || !title || !recommendation) return { ok: false, status: 422, error: 'kind (spend|decision|gate_review), title and recommendation are required' };
  if (!Number.isSafeInteger(oneTime) || oneTime < 0 || !Number.isSafeInteger(monthly) || monthly < 0) return { ok: false, status: 422, error: 'one_time_cents and monthly_cents must be non-negative integer cents' };
  const charter = await resolveOwnedCharter(pool, sub, charterId);
  if (!charter) return { ok: false, status: 404, error: 'charter not found' };
  const options = Array.isArray(input.options) ? input.options.slice(0, 6) : [];
  const prosCons = input.pros_cons && typeof input.pros_cons === 'object' ? input.pros_cons : {};
  const id = newId();
  await pool.query(`INSERT INTO advocate_briefs (id, owner_sub, charter_id, gate_id, kind, title, recommendation, options_json, pros_cons_json, one_time_cents, monthly_cents, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'pending')`,
  [id, sub, charter.id, input.gate_id ? String(input.gate_id) : null, kind, title, recommendation, JSON.stringify(options), JSON.stringify(prosCons), oneTime, monthly]);
  return { ok: true, brief_id: id, status: 'pending' };
}

async function addSwarmRequest(pool, sub, charterId, input = {}) {
  const title = String(input.title || '').trim().slice(0, 200);
  const detail = String(input.detail || '').trim().slice(0, 1500);
  if (!title || !detail) return { ok: false, status: 422, error: 'title and detail are required' };
  const charter = await resolveOwnedCharter(pool, sub, charterId);
  if (!charter) return { ok: false, status: 404, error: 'charter not found' };
  const reqKind = VALID_REQUEST_KINDS.has(String(input.request_kind || '')) ? String(input.request_kind) : 'resource';
  const priority = VALID_PRIORITIES.has(String(input.priority || '')) ? String(input.priority) : 'normal';
  const id = newId();
  await pool.query(`INSERT INTO advocate_swarm_requests (id, owner_sub, charter_id, request_kind, title, detail, priority, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')`,
  [id, sub, charter.id, reqKind, title, detail, priority]);
  return { ok: true, request_id: id, status: 'open' };
}

const FORMULA_LEAD_RE = /^[\u0000-\u0020\u00a0\u200b-\u200d\ufeff]*[=+\-@]|^[\t\r]/;
const BEARER_SECRET_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const KV_SECRET_RE = /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|authorization)\s*([:=])\s*([^\s,;]+)/gi;

function csvCell(value) {
  const s = String(value ?? '').replace(BEARER_SECRET_RE, 'Bearer [redacted]').replace(KV_SECRET_RE, '$1$2[redacted]');
  const safe = FORMULA_LEAD_RE.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function formatUsd(cents) {
  const n = Number(cents || 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(n));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Formula-safe RFC-4180 CSV export of all spend/decision briefs for a charter. */
function briefsToCsv(briefs) {
  const header = 'id,kind,status,title,one_time_usd,monthly_usd,recommendation,decision_note,decided_at';
  const rows = (briefs || []).map((b) => [
    b.id, b.kind, b.status, b.title, formatUsd(b.one_time_cents), formatUsd(b.monthly_cents),
    b.recommendation || '', b.decision_note || '', b.decided_at || '',
  ].map(csvCell).join(','));
  return [header, ...rows].join('\r\n');
}

async function withTx(pool, fn) {
  if (typeof pool.connect !== 'function') return fn(pool);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw err;
  } finally {
    if (typeof client.release === 'function') client.release();
  }
}

/** Seed the sample local-service launch charter idempotently. */
async function ensureSampleCharter(pool, sub, seed = SAMPLE_CHARTER) {
  return withTx(pool, async (q) => {
    const existing = (await q.query('SELECT * FROM advocate_charters WHERE owner_sub = $1 AND slug = $2', [sub, seed.slug])).rows[0];
    if (existing) return { charter_id: existing.id, created: false };
    const charterId = newId();
    await q.query(`INSERT INTO advocate_charters (id, owner_sub, slug, title, goal_statement, status, budget_stage, autonomous_spend_cap_cents)
      VALUES ($1, $2, $3, $4, $5, 'active', $6, 0)`,
    [charterId, sub, seed.slug, seed.title, seed.goal_statement, seed.budget_stage || 'stage_0']);

    const gateByCode = new Map();
    for (const g of seed.gates) {
      const gid = newId();
      gateByCode.set(g.code, gid);
      await q.query(`INSERT INTO advocate_gates (id, owner_sub, charter_id, sequence, code, name, status, scope_allowed_json, exit_criteria_json, owner_note, decided_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [gid, sub, charterId, g.sequence, g.code, g.name, g.status, JSON.stringify(g.scope_allowed || []),
        JSON.stringify(g.exit_criteria || []), g.owner_note || null, g.status === 'approved' ? new Date().toISOString() : null]);
    }
    for (const item of seed.workspace_items || []) {
      await q.query(`INSERT INTO advocate_workspace_items (id, owner_sub, charter_id, gate_id, kind, criterion, title, detail, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [newId(), sub, charterId, gateByCode.get(item.gate) || null, item.kind, item.criterion || null, item.title, item.detail || null, item.status || 'open']);
    }
    for (const b of seed.briefs || []) {
      await q.query(`INSERT INTO advocate_briefs (id, owner_sub, charter_id, gate_id, kind, title, recommendation, options_json, pros_cons_json, one_time_cents, monthly_cents, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'pending')`,
      [newId(), sub, charterId, gateByCode.get(b.gate) || null, b.kind, b.title, b.recommendation,
        JSON.stringify(b.options || []), JSON.stringify(b.pros_cons || {}), b.one_time_cents || 0, b.monthly_cents || 0]);
    }
    return { charter_id: charterId, created: true };
  });
}

async function loadCharterState(q, sub, charterId) {
  const charter = (await q.query('SELECT * FROM advocate_charters WHERE owner_sub = $1 AND (id = $2 OR slug = $2)', [sub, charterId])).rows[0];
  if (!charter) return null;
  const gates = (await q.query('SELECT * FROM advocate_gates WHERE owner_sub = $1 AND charter_id = $2 ORDER BY sequence ASC', [sub, charter.id])).rows
    .map((g) => ({ ...g, sequence: Number(g.sequence), scope_allowed: JSON.parse(g.scope_allowed_json || '[]'), exit_criteria: JSON.parse(g.exit_criteria_json || '[]') }));
  const items = (await q.query('SELECT * FROM advocate_workspace_items WHERE owner_sub = $1 AND charter_id = $2 ORDER BY created_at ASC', [sub, charter.id])).rows;
  const recentCycles = (await q.query('SELECT * FROM advocate_cycles WHERE owner_sub = $1 AND charter_id = $2 ORDER BY created_at DESC LIMIT 10', [sub, charter.id])).rows;
  const briefs = (await q.query('SELECT * FROM advocate_briefs WHERE owner_sub = $1 AND charter_id = $2 ORDER BY created_at DESC', [sub, charter.id])).rows
    .map((b) => ({ ...b, one_time_cents: Number(b.one_time_cents), monthly_cents: Number(b.monthly_cents), options: JSON.parse(b.options_json || '[]'), pros_cons: JSON.parse(b.pros_cons_json || '{}') }));
  const requests = (await q.query('SELECT * FROM advocate_swarm_requests WHERE owner_sub = $1 AND charter_id = $2 ORDER BY created_at DESC LIMIT 50', [sub, charter.id])).rows;
  return { charter, gates, items, recentCycles, briefs, requests };
}

/** Run one deterministic wake cycle for a charter using advocate-loop.js. */
async function runWakeCycle(pool, sub, charterId, opts = {}, notifyFn = null) {
  return withTx(pool, async (q) => {
    const state = await loadCharterState(q, sub, charterId);
    if (!state) return { ok: false, status: 404, error: 'charter not found' };
    const decision = loop.decide({
      gates: state.gates, items: state.items, recentCycles: state.recentCycles,
      stuckLimit: Number(state.charter.stuck_limit || 4), driftLimit: Number(state.charter.drift_limit || 3),
    });
    const hourLocal = opts.hourLocal ?? new Date().getHours();
    const quotaRemainingPct = opts.quotaRemainingPct ?? 100;
    const nextMin = loop.nextWakeMinutes({ hourLocal, quotaRemainingPct });
    const outcome = decision.kind === 'gate_ready' ? 'gate_ready'
      : decision.kind === 'escalate' ? 'escalated'
        : decision.kind === 'wait_for_owner' || decision.kind === 'idle' ? 'no_change' : 'progress';
    const cycleId = newId();
    await q.query(`INSERT INTO advocate_cycles (id, owner_sub, charter_id, gate_id, decision_kind, outcome, on_task, summary, next_wake_minutes)
      VALUES ($1, $2, $3, $4, $5, $6, true, $7, $8)`,
    [cycleId, sub, state.charter.id, decision.gate?.id || null, decision.kind, outcome, decision.reason.slice(0, 500), nextMin]);

    if (decision.kind === 'gate_ready' && decision.gate) {
      await q.query('UPDATE advocate_gates SET status = $1 WHERE owner_sub = $2 AND id = $3', ['ready_for_review', sub, decision.gate.id]);
      if (typeof notifyFn === 'function') {
        try { await notifyFn({ title: `Advocate gate ready: ${decision.gate.code} ${decision.gate.name}`, body: decision.reason, topic: 'advocate-gate' }); } catch { /* stay durable */ }
      }
    }
    return { ok: true, cycle_id: cycleId, decision, next_wake_minutes: nextMin };
  });
}

/** Owner-only gate decision (enforces mayApprove). */
async function decideGate(pool, sub, gateId, decision, note, actor) {
  if (!loop.mayApprove(actor)) return { ok: false, status: 403, error: 'only the owner may approve or change a gate' };
  const status = decision === 'approve' ? 'approved' : 'changes_requested';
  return withTx(pool, async (q) => {
    const gate = (await q.query('SELECT * FROM advocate_gates WHERE owner_sub = $1 AND id = $2', [sub, gateId])).rows[0];
    if (!gate) return { ok: false, status: 404, error: 'gate not found' };
    await q.query('UPDATE advocate_gates SET status = $1, owner_note = $2, decided_at = now() WHERE owner_sub = $3 AND id = $4',
      [status, String(note || '').slice(0, 500), sub, gateId]);
    if (status === 'approved') {
      const next = (await q.query('SELECT id FROM advocate_gates WHERE owner_sub = $1 AND charter_id = $2 AND sequence > $3 ORDER BY sequence ASC LIMIT 1',
        [sub, gate.charter_id, Number(gate.sequence)])).rows[0];
      if (next) await q.query('UPDATE advocate_gates SET status = $1 WHERE owner_sub = $2 AND id = $3 AND status = $4', ['working', sub, next.id, 'locked']);
    }
    return { ok: true, gate_id: gateId, status };
  });
}

/** Owner-only decision on a spend or decision brief (Cockpit Approvals compatible). */
async function decideBrief(pool, sub, briefId, decision, note, actor) {
  if (!loop.mayApprove(actor)) return { ok: false, status: 403, error: 'only the owner may approve spend or decision briefs' };
  const nextStatus = decision === 'approve' || decision === 'approved' ? 'approved'
    : decision === 'defer' || decision === 'deferred' ? 'deferred' : 'declined';
  const row = (await pool.query('SELECT id FROM advocate_briefs WHERE owner_sub = $1 AND id = $2', [sub, briefId])).rows[0];
  if (!row) return { ok: false, status: 404, error: 'brief not found' };
  await pool.query('UPDATE advocate_briefs SET status = $1, decision_note = $2, decided_at = now() WHERE owner_sub = $3 AND id = $4',
    [nextStatus, String(note || '').slice(0, 500), sub, briefId]);
  return { ok: true, brief_id: briefId, status: nextStatus };
}

/** Generate a grounded, unbiased executive report for a charter. */
async function createExecutiveReport(pool, sub, charterId, periodLabel) {
  const state = await loadCharterState(pool, sub, charterId);
  if (!state) return { ok: false, status: 404, error: 'charter not found' };
  const cur = loop.currentGate(state.gates);
  const progress = cur ? loop.exitProgress(cur, state.items) : { met: [], missing: [] };
  const pendingBriefs = state.briefs.filter((b) => b.status === 'pending');
  const openRequests = state.requests.filter((r) => r.status === 'open');
  const totalOneTime = pendingBriefs.reduce((s, b) => s + b.one_time_cents, 0);
  const totalMonthly = pendingBriefs.reduce((s, b) => s + b.monthly_cents, 0);
  const md = [
    `# Executive Report — ${state.charter.title}`,
    `- **Current Gate:** ${cur ? `${cur.code} (${cur.name}) — ${cur.status}` : 'All gates approved'}`,
    `- **Gate Progress:** ${progress.met.length} met, ${progress.missing.length} remaining`,
    `- **Pending Owner Briefs:** ${pendingBriefs.length} (est. $${(totalOneTime / 100).toFixed(2)} one-time, $${(totalMonthly / 100).toFixed(2)}/mo; $0 spent autonomously)`,
    `- **Open Swarm Requests:** ${openRequests.length}`,
    '',
    '## Remaining Exit Criteria',
    ...(progress.missing.length ? progress.missing.map((m) => `- ${m}`) : ['- None; ready for owner gate review.']),
  ].join('\n');
  const metrics = { gate: cur?.code || 'DONE', criteria_met: progress.met.length, criteria_missing: progress.missing.length, pending_briefs: pendingBriefs.length, pending_one_time_cents: totalOneTime, pending_monthly_cents: totalMonthly };
  const id = newId();
  await pool.query('INSERT INTO advocate_reports (id, owner_sub, charter_id, period_label, report_kind, summary_md, metrics_json) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [id, sub, state.charter.id, String(periodLabel || new Date().toISOString().slice(0, 10)).slice(0, 40), 'executive', md, JSON.stringify(metrics)]);
  return { ok: true, report_id: id, summary_md: md, metrics };
}

module.exports = {
  newId,
  ensureSampleCharter,
  createCustomCharter,
  loadCharterState,
  addWorkspaceItem,
  updateWorkspaceItemStatus,
  createBrief,
  addSwarmRequest,
  runWakeCycle,
  decideGate,
  decideBrief,
  createExecutiveReport,
  briefsToCsv,
};
