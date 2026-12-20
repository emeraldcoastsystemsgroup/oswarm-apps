
import type { Request, Response, Router } from 'express';

export interface ServiceOpsExportRequest extends Request {
  oidc?: { user?: { sub?: string; oid?: string } };
}

export interface ServiceOpsExportContext {
  pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>; connect?: () => Promise<any> };
}

export type ServiceOpsOwnedFactory = (
  handler: (req: ServiceOpsExportRequest, res: Response, sub: string) => Promise<unknown>,
) => (req: ServiceOpsExportRequest, res: Response) => Promise<unknown>;

export type ServiceOpsExportFormat = 'csv' | 'json' | 'md';
export type ServiceOpsQueryKind = 'summary' | 'leads' | 'quotes' | 'unpaid' | 'contractors';

const VALID_FORMATS = new Set<string>(['csv', 'json', 'md']);
const NEC_1099_THRESHOLD_CENTS = 200000;
const FORMULA_PREFIX = /^(?:[\s\u00a0\u200b\ufeff]*[=+\-@]|[\t\r])/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_SHAPE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const MAX_Q_LEN = 120;

export const CALLER_OVERRIDE_HEADERS: readonly string[] = Object.freeze([
  'x-user-id',
  'x-forwarded-user',
  'x-remote-user',
  'x-auth-user',
  'x-oshal-user',
  'x-oshal-user-id',
  'x-oshal-actor',
  'x-oshal-tenant',
  'x-oshal-tenant-id',
  'x-tenant-id',
  'x-actor-id',
  'x-impersonate-user',
  'x-caller-id',
]);
const OVERRIDE_HEADER_SET = new Set<string>(CALLER_OVERRIDE_HEADERS);

const ALLOWED_KEYS: Record<ServiceOpsQueryKind, Set<string>> = {
  summary: new Set(['date']),
  leads: new Set(['format', 'business', 'status', 'urgency', 'q']),
  quotes: new Set(['format', 'business', 'status', 'q']),
  unpaid: new Set(['format', 'business', 'status', 'q']),
  contractors: new Set(['format', 'trade', 'status', 'q']),
};

export function hasCallerOverrideHeader(headers: unknown): boolean {
  if (!headers || typeof headers !== 'object') return false;
  const map = headers as Record<string, unknown>;
  for (const key of Object.keys(map)) {
    if (OVERRIDE_HEADER_SET.has(key.toLowerCase()) && map[key] != null) return true;
  }
  return false;
}

export function applyReadHeaders(res: Response): void {
  if (typeof res.setHeader === 'function') {
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
  }
}

export function textCsvCell(value: unknown): string {
  const s = String(value ?? '').replace(CONTROL, '').replace(/\r\n|\r|\n/g, ' ');
  const safe = FORMULA_PREFIX.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function mdCell(value: unknown): string {
  return String(value ?? '')
    .replace(CONTROL, '')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/`/g, '\\`')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .trim();
}

export function formatUsdCents(cents: unknown): string {
  const n = Number(cents || 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(Number.isFinite(n) ? n : 0));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function normalizeExportFormat(raw: unknown): ServiceOpsExportFormat | null {
  if (raw !== undefined && raw !== null && typeof raw !== 'string') return null;
  const value = String(raw || 'csv').trim().toLowerCase();
  if (!VALID_FORMATS.has(value)) return null;
  return value as ServiceOpsExportFormat;
}

export function parseExportQuery(
  query: unknown,
  kind: ServiceOpsQueryKind,
): { ok: true; params: Record<string, string> } | { ok: false; error: string } {
  if (query !== undefined && query !== null && (typeof query !== 'object' || Array.isArray(query))) {
    return { ok: false, error: 'Query parameters must be a plain object.' };
  }
  const raw = (query && typeof query === 'object' ? query : {}) as Record<string, unknown>;
  const allowed = ALLOWED_KEYS[kind];
  const params: Record<string, string> = {};
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) return { ok: false, error: `Unsupported query parameter: ${key}` };
    const value = raw[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string') return { ok: false, error: `Query parameter ${key} must be a single string.` };
    const clean = value.replace(CONTROL, '').trim();
    if (key === 'q' && clean.length > MAX_Q_LEN) return { ok: false, error: `Search query must be ${MAX_Q_LEN} characters or fewer.` };
    if (key === 'date' && clean && !DATE_SHAPE.test(clean)) return { ok: false, error: 'Date must use YYYY-MM-DD format.' };
    if ((key === 'business' || key === 'status' || key === 'urgency' || key === 'trade') && clean && !SLUG_SHAPE.test(clean)) {
      return { ok: false, error: `Invalid ${key} filter value.` };
    }
    params[key] = clean;
  }
  if (kind !== 'summary') {
    const fmt = normalizeExportFormat(params.format);
    if (!fmt) return { ok: false, error: 'format must be csv, json, or md' };
    params.format = fmt;
  }
  return { ok: true, params };
}

export function filterLeads(
  rows: any[],
  query: { business?: unknown; status?: unknown; urgency?: unknown; q?: unknown } = {},
): any[] {
  const business = String(query.business || '').trim().toLowerCase();
  const status = String(query.status || '').trim().toLowerCase();
  const urgency = String(query.urgency || '').trim().toLowerCase();
  const q = String(query.q || '').trim().toLowerCase();
  return (rows || []).filter((r) => {
    if (business && String(r.business_slug || '').toLowerCase() !== business) return false;
    if (status && String(r.status || '').toLowerCase() !== status) return false;
    if (urgency && String(r.urgency || '').toLowerCase() !== urgency) return false;
    if (!q) return true;
    const hay = `${r.business_slug || ''} ${r.business_name || ''} ${r.source || ''} ${r.full_name || ''} ${r.caller_phone || ''} ${r.summary || ''} ${r.status || ''}`.toLowerCase();
    return hay.includes(q);
  });
}

export function filterQuotes(
  rows: any[],
  query: { business?: unknown; status?: unknown; q?: unknown } = {},
): any[] {
  const business = String(query.business || '').trim().toLowerCase();
  const status = String(query.status || '').trim().toLowerCase();
  const q = String(query.q || '').trim().toLowerCase();
  return (rows || []).filter((r) => {
    if (business && String(r.business_slug || '').toLowerCase() !== business) return false;
    if (status && String(r.status || '').toLowerCase() !== status) return false;
    if (!q) return true;
    const hay = `${r.quote_number || ''} ${r.business_slug || ''} ${r.full_name || ''} ${r.title || ''} ${r.status || ''}`.toLowerCase();
    return hay.includes(q);
  });
}

export function filterUnpaid(
  rows: any[],
  query: { business?: unknown; status?: unknown; q?: unknown } = {},
): any[] {
  const business = String(query.business || '').trim().toLowerCase();
  const status = String(query.status || '').trim().toLowerCase();
  const q = String(query.q || '').trim().toLowerCase();
  return (rows || []).filter((r) => {
    if (business && String(r.business_slug || '').toLowerCase() !== business && String(r.business_name || '').toLowerCase() !== business) return false;
    if (status && String(r.status || '').toLowerCase() !== status) return false;
    if (!q) return true;
    const hay = `${r.invoice_number || ''} ${r.business_slug || ''} ${r.business_name || ''} ${r.full_name || ''} ${r.due_date || ''} ${r.status || ''}`.toLowerCase();
    return hay.includes(q);
  });
}

export function filterContractors(
  rows: any[],
  query: { trade?: unknown; status?: unknown; q?: unknown } = {},
): any[] {
  const trade = String(query.trade || '').trim().toLowerCase();
  const status = String(query.status || '').trim().toLowerCase();
  const q = String(query.q || '').trim().toLowerCase();
  return (rows || []).filter((r) => {
    if (trade && String(r.trade || '').toLowerCase() !== trade) return false;
    if (status && String(r.status || '').toLowerCase() !== status) return false;
    if (!q) return true;
    const hay = `${r.display_name || ''} ${r.trade || ''} ${r.status || ''} ${r.zones_json || ''}`.toLowerCase();
    return hay.includes(q);
  });
}

function isContractorCompliant(c: any, asOfIso: string): boolean {
  return Boolean(c.w9_on_file) && Boolean(c.coi_expires_on) && String(c.coi_expires_on) >= asOfIso;
}

export function sanitizeLead(r: any): Record<string, unknown> {
  return {
    id: r.id,
    business_slug: r.business_slug || '',
    business_name: r.business_name || '',
    source: r.source || '',
    customer_name: r.full_name || '',
    caller_phone: r.caller_phone || r.phone || '',
    summary: r.summary || '',
    urgency: r.urgency || 'normal',
    status: r.status || 'new',
    estimate_low_cents: Number(r.estimate_low_cents || 0),
    estimate_high_cents: Number(r.estimate_high_cents || 0),
    sla_due_at: r.sla_due_at || null,
  };
}

export function sanitizeQuote(r: any): Record<string, unknown> {
  return {
    id: r.id,
    quote_number: r.quote_number || '',
    business_slug: r.business_slug || '',
    customer_name: r.full_name || '',
    title: r.title || '',
    status: r.status || 'draft',
    total_cents: Number(r.total_cents || 0),
    deposit_cents: Number(r.deposit_cents || 0),
    valid_until: r.valid_until || null,
  };
}

export function sanitizeUnpaid(r: any): Record<string, unknown> {
  return {
    id: r.id,
    invoice_number: r.invoice_number || '',
    business_slug: r.business_slug || '',
    business_name: r.business_name || '',
    customer_name: r.full_name || '',
    due_date: r.due_date || '',
    status: r.status || 'issued',
    total_cents: Number(r.total_cents || 0),
    balance_cents: Number(r.balance_cents || 0),
  };
}

export function sanitizeContractor(c: any, asOfIso: string): Record<string, unknown> {
  const ytd = Number(c.ytd_paid_cents || 0);
  let zones: string[] = [];
  try { zones = Array.isArray(c.zones) ? c.zones : JSON.parse(c.zones_json || '[]'); } catch { zones = []; }
  return {
    id: c.id,
    display_name: c.display_name || '',
    trade: c.trade || '',
    status: c.status || 'active',
    w9_on_file: Boolean(c.w9_on_file),
    coi_expires_on: c.coi_expires_on || null,
    dispatch_eligible: isContractorCompliant(c, asOfIso),
    payout_bps: Number(c.payout_bps || 0),
    ytd_paid_cents: ytd,
    needs_1099_nec: ytd >= NEC_1099_THRESHOLD_CENTS,
    zones,
  };
}

export function leadsToCsv(rows: any[]): string {
  const header = 'id,business_slug,source,customer_name,caller_phone,summary,urgency,status,estimate_low_usd,estimate_high_usd,sla_due_at';
  const lines = (rows || []).map((raw) => {
    const r = sanitizeLead(raw);
    return [
      r.id, r.business_slug, r.source, r.customer_name, r.caller_phone, r.summary,
      r.urgency, r.status, formatUsdCents(r.estimate_low_cents), formatUsdCents(r.estimate_high_cents), r.sla_due_at || '',
    ].map(textCsvCell).join(',');
  });
  return [header, ...lines].join('\r\n');
}

export function quotesToCsv(rows: any[]): string {
  const header = 'id,quote_number,business_slug,customer_name,title,status,total_usd,deposit_usd,valid_until';
  const lines = (rows || []).map((raw) => {
    const r = sanitizeQuote(raw);
    return [
      r.id, r.quote_number, r.business_slug, r.customer_name, r.title, r.status,
      formatUsdCents(r.total_cents), formatUsdCents(r.deposit_cents), r.valid_until || '',
    ].map(textCsvCell).join(',');
  });
  return [header, ...lines].join('\r\n');
}

export function unpaidToCsv(rows: any[]): string {
  const header = 'id,invoice_number,business_slug,business_name,customer_name,due_date,status,total_usd,balance_usd';
  const lines = (rows || []).map((raw) => {
    const r = sanitizeUnpaid(raw);
    return [
      r.id, r.invoice_number, r.business_slug, r.business_name, r.customer_name,
      r.due_date, r.status, formatUsdCents(r.total_cents), formatUsdCents(r.balance_cents),
    ].map(textCsvCell).join(',');
  });
  return [header, ...lines].join('\r\n');
}

export function contractorsToCsv(rows: any[], asOfIso: string): string {
  const header = 'id,display_name,trade,status,w9_on_file,coi_expires_on,dispatch_eligible,payout_pct,ytd_paid_usd,needs_1099_nec,zones';
  const lines = (rows || []).map((raw) => {
    const r = sanitizeContractor(raw, asOfIso);
    return [
      r.id, r.display_name, r.trade, r.status, r.w9_on_file ? 'yes' : 'no', r.coi_expires_on || '',
      r.dispatch_eligible ? 'yes' : 'no', (Number(r.payout_bps || 0) / 100).toFixed(2),
      formatUsdCents(r.ytd_paid_cents), r.needs_1099_nec ? 'yes' : 'no',
      ((r.zones as string[]) || []).join('; '),
    ].map(textCsvCell).join(',');
  });
  return [header, ...lines].join('\r\n');
}

function buildMarkdownTable(title: string, columns: string[], rows: unknown[][]): string {
  const sep = columns.map(() => '---').join('|');
  const lines = [`# ${mdCell(title)}`, '', `- Rows: ${rows.length}`, '', `| ${columns.map(mdCell).join(' | ')} |`, `|${sep}|`];
  if (!rows.length) {
    lines.push(`| ${columns.map((_, i) => (i === 0 ? '(none)' : '-')).join(' | ')} |`);
  } else {
    for (const cells of rows) lines.push(`| ${cells.map(mdCell).join(' | ')} |`);
  }
  return `${lines.join('\n')}\n`;
}

export function leadsToMarkdown(rows: any[]): string {
  return buildMarkdownTable(
    'Service Ops Leads Export',
    ['Business', 'Source', 'Customer', 'Phone', 'Summary', 'Urgency', 'Status'],
    (rows || []).map((raw) => {
      const r = sanitizeLead(raw);
      return [r.business_slug, r.source, r.customer_name, r.caller_phone, r.summary, r.urgency, r.status];
    }),
  );
}

export function quotesToMarkdown(rows: any[]): string {
  return buildMarkdownTable(
    'Service Ops Quotes Export',
    ['Quote #', 'Business', 'Customer', 'Title', 'Total USD', 'Deposit USD', 'Status'],
    (rows || []).map((raw) => {
      const r = sanitizeQuote(raw);
      return [r.quote_number, r.business_slug, r.customer_name, r.title, formatUsdCents(r.total_cents), formatUsdCents(r.deposit_cents), r.status];
    }),
  );
}

export function unpaidToMarkdown(rows: any[]): string {
  return buildMarkdownTable(
    'Service Ops Unpaid Invoices Export',
    ['Invoice #', 'Business', 'Customer', 'Due Date', 'Balance USD', 'Status'],
    (rows || []).map((raw) => {
      const r = sanitizeUnpaid(raw);
      return [r.invoice_number, r.business_name || r.business_slug, r.customer_name, r.due_date, formatUsdCents(r.balance_cents), r.status];
    }),
  );
}

export function contractorsToMarkdown(rows: any[], asOfIso: string): string {
  return buildMarkdownTable(
    'Service Ops 1099 Contractors Export',
    ['Name', 'Trade', 'W-9', 'COI Expires', 'Eligible', 'YTD USD', '1099-NEC', 'Status'],
    (rows || []).map((raw) => {
      const r = sanitizeContractor(raw, asOfIso);
      return [r.display_name, r.trade, r.w9_on_file ? 'yes' : 'no', r.coi_expires_on || '', r.dispatch_eligible ? 'yes' : 'no', formatUsdCents(r.ytd_paid_cents), r.needs_1099_nec ? 'yes' : 'no', r.status];
    }),
  );
}

export function summarizeServiceOps(input: {
  date: string;
  businesses: any[];
  visits: any[];
  leads: any[];
  quotes: any[];
  unpaid: any[];
  contractors: any[];
}): Record<string, unknown> {
  const openLeads = (input.leads || []).filter((l) => l.status === 'new' || l.status === 'contacted');
  const urgentLeads = openLeads.filter((l) => l.urgency === 'urgent');
  const quotes = input.quotes || [];
  const unpaid = input.unpaid || [];
  const roster = input.contractors || [];
  return {
    generated_at: new Date().toISOString(),
    date: input.date,
    totals: {
      businesses: (input.businesses || []).length,
      visits_today: (input.visits || []).length,
      leads_total: (input.leads || []).length,
      leads_open: openLeads.length,
      leads_urgent: urgentLeads.length,
      quotes_total: quotes.length,
      quotes_accepted: quotes.filter((q) => q.status === 'accepted').length,
      quotes_total_cents: quotes.reduce((s, q) => s + Number(q.total_cents || 0), 0),
      unpaid_count: unpaid.length,
      unpaid_balance_cents: unpaid.reduce((s, i) => s + Number(i.balance_cents || 0), 0),
      contractors_total: roster.length,
      contractors_compliant: roster.filter((c) => isContractorCompliant(c, input.date)).length,
      contractors_1099_due: roster.filter((c) => Number(c.ytd_paid_cents || 0) >= NEC_1099_THRESHOLD_CENTS).length,
    },
  };
}

export function sendAttachment(
  res: Response,
  opts: { filename: string; contentType: string; body: string; headOnly: boolean },
): Response {
  const buf = Buffer.from(opts.body, 'utf8');
  applyReadHeaders(res);
  res.setHeader('content-disposition', `attachment; filename="${opts.filename}"`);
  res.setHeader('content-length', String(buf.length));
  res.type(opts.contentType);
  if (opts.headOnly) return res.status(200).end();
  return res.status(200).send(opts.body);
}

function sendFormat(
  res: Response,
  opts: {
    format: ServiceOpsExportFormat;
    baseName: string;
    csvBody: string;
    mdBody: string;
    jsonPayload: Record<string, unknown>;
    headOnly: boolean;
  },
): Response {
  if (opts.format === 'json') {
    return sendAttachment(res, {
      filename: `${opts.baseName}.json`,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(opts.jsonPayload, null, 2),
      headOnly: opts.headOnly,
    });
  }
  if (opts.format === 'md') {
    return sendAttachment(res, {
      filename: `${opts.baseName}.md`,
      contentType: 'text/markdown; charset=utf-8',
      body: opts.mdBody,
      headOnly: opts.headOnly,
    });
  }
  return sendAttachment(res, {
    filename: `${opts.baseName}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: opts.csvBody,
    headOnly: opts.headOnly,
  });
}

function mountGetAndHead(
  router: Router,
  routePath: string,
  owned: ServiceOpsOwnedFactory,
  handler: (req: ServiceOpsExportRequest, res: Response, sub: string, forceHead: boolean) => Promise<unknown>,
): void {
  router.get(routePath, owned((req, res, sub) => handler(req, res, sub, req.method === 'HEAD')));
  if (typeof (router as any).head === 'function') {
    (router as any).head(routePath, owned((req, res, sub) => handler(req, res, sub, true)));
  }
}

async function handleSummary(ctx: ServiceOpsExportContext, req: ServiceOpsExportRequest, res: Response, sub: string, forceHead: boolean): Promise<unknown> {
  applyReadHeaders(res);
  const parsed = parseExportQuery(req.query, 'summary');
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });
  const date = parsed.params.date || new Date().toISOString().slice(0, 10);
  const [biz, visits, leads, quotes, unpaid, roster] = await Promise.all([
    ctx.pool.query('SELECT id, slug, display_name FROM svc_businesses WHERE owner_sub = $1 ORDER BY display_name', [sub]),
    ctx.pool.query('SELECT id, status FROM svc_visits WHERE owner_sub = $1 AND visit_date = $2', [sub, date]),
    ctx.pool.query('SELECT l.*, b.slug AS business_slug, b.display_name AS business_name FROM svc_leads l JOIN svc_businesses b ON b.id = l.business_id WHERE l.owner_sub = $1', [sub]),
    ctx.pool.query('SELECT q.*, b.slug AS business_slug FROM svc_quotes q JOIN svc_businesses b ON b.id = q.business_id WHERE q.owner_sub = $1', [sub]),
    ctx.pool.query(`SELECT i.*, b.slug AS business_slug, b.display_name AS business_name FROM svc_invoices i JOIN svc_businesses b ON b.id = i.business_id WHERE i.owner_sub = $1 AND i.status IN ('issued', 'partial')`, [sub]),
    ctx.pool.query('SELECT * FROM svc_contractors WHERE owner_sub = $1', [sub]),
  ]);
  const payload = summarizeServiceOps({
    date, businesses: biz.rows, visits: visits.rows, leads: leads.rows,
    quotes: quotes.rows, unpaid: unpaid.rows, contractors: roster.rows,
  });
  res.setHeader('content-length', String(Buffer.byteLength(JSON.stringify(payload), 'utf8')));
  res.type('application/json; charset=utf-8');
  if (forceHead) return res.status(200).end();
  return res.status(200).json(payload);
}

async function handleLeadsExport(ctx: ServiceOpsExportContext, req: ServiceOpsExportRequest, res: Response, sub: string, forceHead: boolean): Promise<unknown> {
  const parsed = parseExportQuery(req.query, 'leads');
  if (!parsed.ok) { applyReadHeaders(res); return res.status(400).json({ error: parsed.error }); }
  const rows = (await ctx.pool.query('SELECT l.*, b.slug AS business_slug, b.display_name AS business_name, c.full_name, c.phone FROM svc_leads l JOIN svc_businesses b ON b.id = l.business_id LEFT JOIN svc_customers c ON c.id = l.customer_id WHERE l.owner_sub = $1 ORDER BY l.created_at DESC LIMIT 500', [sub])).rows;
  const filtered = filterLeads(rows, parsed.params);
  const items = filtered.map(sanitizeLead);
  return sendFormat(res, {
    format: parsed.params.format as ServiceOpsExportFormat, baseName: 'service-ops-leads',
    csvBody: leadsToCsv(filtered), mdBody: leadsToMarkdown(filtered),
    jsonPayload: { generated_at: new Date().toISOString(), count: items.length, leads: items },
    headOnly: forceHead,
  });
}

async function handleQuotesExport(ctx: ServiceOpsExportContext, req: ServiceOpsExportRequest, res: Response, sub: string, forceHead: boolean): Promise<unknown> {
  const parsed = parseExportQuery(req.query, 'quotes');
  if (!parsed.ok) { applyReadHeaders(res); return res.status(400).json({ error: parsed.error }); }
  const rows = (await ctx.pool.query('SELECT q.*, b.slug AS business_slug, c.full_name FROM svc_quotes q JOIN svc_businesses b ON b.id = q.business_id JOIN svc_customers c ON c.id = q.customer_id WHERE q.owner_sub = $1 ORDER BY q.created_at DESC LIMIT 500', [sub])).rows;
  const filtered = filterQuotes(rows, parsed.params);
  const items = filtered.map(sanitizeQuote);
  return sendFormat(res, {
    format: parsed.params.format as ServiceOpsExportFormat, baseName: 'service-ops-quotes',
    csvBody: quotesToCsv(filtered), mdBody: quotesToMarkdown(filtered),
    jsonPayload: { generated_at: new Date().toISOString(), count: items.length, quotes: items },
    headOnly: forceHead,
  });
}

async function handleUnpaidExport(ctx: ServiceOpsExportContext, req: ServiceOpsExportRequest, res: Response, sub: string, forceHead: boolean): Promise<unknown> {
  const parsed = parseExportQuery(req.query, 'unpaid');
  if (!parsed.ok) { applyReadHeaders(res); return res.status(400).json({ error: parsed.error }); }
  const rows = (await ctx.pool.query(`SELECT i.*, b.slug AS business_slug, b.display_name AS business_name, c.full_name FROM svc_invoices i JOIN svc_businesses b ON b.id = i.business_id JOIN svc_customers c ON c.id = i.customer_id WHERE i.owner_sub = $1 AND i.status IN ('issued', 'partial') ORDER BY i.due_date ASC`, [sub])).rows;
  const filtered = filterUnpaid(rows, parsed.params);
  const items = filtered.map(sanitizeUnpaid);
  return sendFormat(res, {
    format: parsed.params.format as ServiceOpsExportFormat, baseName: 'service-ops-unpaid',
    csvBody: unpaidToCsv(filtered), mdBody: unpaidToMarkdown(filtered),
    jsonPayload: { generated_at: new Date().toISOString(), count: items.length, unpaid: items },
    headOnly: forceHead,
  });
}

async function handleContractorsExport(ctx: ServiceOpsExportContext, req: ServiceOpsExportRequest, res: Response, sub: string, forceHead: boolean): Promise<unknown> {
  const parsed = parseExportQuery(req.query, 'contractors');
  if (!parsed.ok) { applyReadHeaders(res); return res.status(400).json({ error: parsed.error }); }
  const asOfIso = new Date().toISOString().slice(0, 10);
  const rows = (await ctx.pool.query('SELECT * FROM svc_contractors WHERE owner_sub = $1 ORDER BY display_name', [sub])).rows;
  const filtered = filterContractors(rows, parsed.params);
  const items = filtered.map((c) => sanitizeContractor(c, asOfIso));
  return sendFormat(res, {
    format: parsed.params.format as ServiceOpsExportFormat, baseName: 'service-ops-contractors',
    csvBody: contractorsToCsv(filtered, asOfIso), mdBody: contractorsToMarkdown(filtered, asOfIso),
    jsonPayload: { generated_at: new Date().toISOString(), count: items.length, contractors: items },
    headOnly: forceHead,
  });
}

export function registerServiceOpsExports(router: Router, ctx: ServiceOpsExportContext, owned: ServiceOpsOwnedFactory): void {
  mountGetAndHead(router, '/summary', owned, (req, res, sub, head) => handleSummary(ctx, req, res, sub, head));
  mountGetAndHead(router, '/exports/leads', owned, (req, res, sub, head) => handleLeadsExport(ctx, req, res, sub, head));
  mountGetAndHead(router, '/exports/quotes', owned, (req, res, sub, head) => handleQuotesExport(ctx, req, res, sub, head));
  mountGetAndHead(router, '/exports/unpaid', owned, (req, res, sub, head) => handleUnpaidExport(ctx, req, res, sub, head));
  mountGetAndHead(router, '/exports/contractors', owned, (req, res, sub, head) => handleContractorsExport(ctx, req, res, sub, head));
}
