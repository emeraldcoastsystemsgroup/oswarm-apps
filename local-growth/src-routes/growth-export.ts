
import type { Request, Response, Router } from 'express';

const store = require('../lib/growth-store');
const { computeChannelRoas } = require('../lib/growth-ads');

export interface GrowthExportRequest extends Request {
  oidc?: { user?: { sub?: string; oid?: string } };
}

export interface GrowthExportContext {
  pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>; connect?: () => Promise<any> };
}

export type GrowthOwnedFactory = (
  handler: (req: GrowthExportRequest, res: Response, sub: string) => Promise<unknown>,
) => (req: GrowthExportRequest, res: Response) => Promise<unknown>;

export type GrowthExportFormat = 'csv' | 'json' | 'md';

const VALID_FORMATS = new Set(['csv', 'json', 'md']);
const VALID_CHANNELS = new Set(['google_lsa', 'google_search', 'meta_local', 'crew_recruiting']);
const VALID_AD_STATUSES = new Set(['pending_approval', 'approved', 'live', 'paused', 'declined']);
const VALID_CIT_STATUSES = new Set(['ready', 'submitted', 'live', 'pending', 'verified']);
const VALID_OUT_STATUSES = new Set(['draft', 'queued', 'sent', 'replied', 'won', 'declined']);
const FORMULA_LEAD_RE = /^[\u0000-\u0020\u00a0\u200b-\u200d\ufeff]*[=+\-@]|^[\t\r]/;
const BEARER_SECRET_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const KV_SECRET_RE = /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|authorization)\s*([:=])\s*([^\s,;]+)/gi;

export const CALLER_OVERRIDE_HEADERS: readonly string[] = [
  'x-oshal-owner', 'x-owner', 'x-owner-sub', 'x-user-sub', 'x-caller-sub',
  'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user', 'x-tenant-owner', 'x-user-id',
];

export function setPrivateNoStore(res: Response): void {
  if (typeof (res as any)?.setHeader === 'function') {
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
  }
}

export function findCallerOverrideHeader(req: Request): string | null {
  const headers = (req && typeof req.headers === 'object' && req.headers) ? req.headers : {};
  for (const [rawKey, rawVal] of Object.entries(headers)) {
    const key = rawKey.toLowerCase();
    if (!CALLER_OVERRIDE_HEADERS.includes(key)) continue;
    const val = Array.isArray(rawVal) ? rawVal.join('') : String(rawVal ?? '');
    if (val.trim().length > 0) return key;
  }
  return null;
}

export function refuseCallerOverride(req: Request, res: Response): boolean {
  const header = findCallerOverrideHeader(req);
  if (!header) return false;
  setPrivateNoStore(res);
  res.status(403).json({ error: 'caller_override_refused', detail: `caller identity header ${header} is not accepted` });
  return true;
}

export function validateStrictQuery(
  rawQuery: unknown,
  allowedKeys: readonly string[],
  enums: Record<string, Set<string>> = {},
): { ok: true; values: Record<string, string> } | { ok: false; detail: string } {
  const allowed = new Set(allowedKeys);
  const src = (rawQuery && typeof rawQuery === 'object') ? (rawQuery as Record<string, unknown>) : {};
  const values: Record<string, string> = {};
  for (const [key, raw] of Object.entries(src)) {
    if (!allowed.has(key)) return { ok: false, detail: `unsupported query parameter: ${key}` };
    if (Array.isArray(raw) || (raw !== null && raw !== undefined && typeof raw === 'object')) {
      return { ok: false, detail: `query parameter ${key} must be a single scalar string` };
    }
    const text = String(raw ?? '').trim();
    if (text.length > 200) return { ok: false, detail: `query parameter ${key} exceeds maximum length` };
    const enumSet = enums[key];
    if (text && enumSet && !enumSet.has(text.toLowerCase())) {
      return { ok: false, detail: `invalid value for ${key}` };
    }
    if (text) values[key] = text;
  }
  return { ok: true, values };
}

export function scrubGrowthText(value: unknown): string {
  return String(value ?? '')
    .replace(BEARER_SECRET_RE, 'Bearer [redacted]')
    .replace(KV_SECRET_RE, '$1$2[redacted]');
}

export function textCsvCell(value: unknown): string {
  const s = scrubGrowthText(value);
  const safe = FORMULA_LEAD_RE.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function formatUsdCents(cents: unknown): string {
  const n = Number(cents || 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(Number.isFinite(n) ? n : 0));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function normalizeExportFormat(raw: unknown): GrowthExportFormat | null {
  if (Array.isArray(raw) || (raw !== null && raw !== undefined && typeof raw === 'object')) return null;
  const value = String(raw || 'csv').trim().toLowerCase();
  if (!VALID_FORMATS.has(value)) return null;
  return value as GrowthExportFormat;
}

export function filterCampaigns(
  rows: any[],
  query: { business?: unknown; channel?: unknown; status?: unknown; q?: unknown } = {},
): any[] {
  const business = String(query.business || '').trim().toLowerCase();
  const channel = String(query.channel || '').trim().toLowerCase();
  const status = String(query.status || '').trim().toLowerCase();
  const q = String(query.q || '').trim().toLowerCase();
  return (rows || []).filter((r) => {
    if (business && String(r.business_slug || '').toLowerCase() !== business) return false;
    if (channel && String(r.channel || '').toLowerCase() !== channel) return false;
    if (status && String(r.status || '').toLowerCase() !== status) return false;
    if (!q) return true;
    const hay = `${r.business_slug || ''} ${r.channel || ''} ${r.name || ''} ${r.objective || ''} ${r.utm_campaign || ''} ${r.status || ''}`.toLowerCase();
    return hay.includes(q);
  });
}

export function filterCitations(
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
    const hay = `${r.business_slug || ''} ${r.directory || ''} ${r.status || ''} ${r.notes || ''}`.toLowerCase();
    return hay.includes(q);
  });
}

export function filterOutreach(
  rows: any[],
  query: { business?: unknown; segment?: unknown; status?: unknown; q?: unknown } = {},
): any[] {
  const business = String(query.business || '').trim().toLowerCase();
  const segment = String(query.segment || '').trim().toLowerCase();
  const status = String(query.status || '').trim().toLowerCase();
  const q = String(query.q || '').trim().toLowerCase();
  return (rows || []).filter((r) => {
    if (business && String(r.business_slug || '').toLowerCase() !== business) return false;
    if (segment && String(r.segment || '').toLowerCase() !== segment) return false;
    if (status && String(r.status || '').toLowerCase() !== status) return false;
    if (!q) return true;
    const hay = `${r.business_slug || ''} ${r.segment || ''} ${r.org_name || ''} ${r.draft_subject || ''} ${r.status || ''}`.toLowerCase();
    return hay.includes(q);
  });
}

export function sanitizeCampaignRows(campaigns: any[]): Record<string, unknown>[] {
  const roas = computeChannelRoas(campaigns || []);
  const byId = new Map<string, any>((roas.rows || []).map((r: any) => [String(r.id), r]));
  return (campaigns || []).map((c) => {
    const r = byId.get(String(c.id)) || {};
    return {
      id: c.id,
      business_slug: c.business_slug,
      channel: c.channel,
      name: scrubGrowthText(c.name),
      objective: scrubGrowthText(c.objective || ''),
      utm_campaign: scrubGrowthText(c.utm_campaign || ''),
      status: c.status,
      daily_cap_cents: Number(c.daily_cap_cents || 0),
      monthly_cap_cents: Number(c.monthly_cap_cents || 0),
      spent_cents: Number(c.spent_cents || 0),
      leads_count: Number(c.leads_count || 0),
      booked_count: Number(c.booked_count || 0),
      revenue_cents: Number(c.revenue_cents || 0),
      cpl_cents: r.cpl_cents ?? null,
      cpa_cents: r.cpa_cents ?? null,
      roas_bps: r.roas_bps ?? null,
      recommendation: r.recommendation || 'collect_data',
    };
  });
}

function mdCell(value: unknown): string {
  return scrubGrowthText(value).replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|').trim();
}

export function campaignsToCsv(campaigns: any[]): string {
  const rows = sanitizeCampaignRows(campaigns);
  const header = [
    'id', 'business_slug', 'channel', 'name', 'status', 'utm_campaign',
    'daily_cap_usd', 'monthly_cap_usd', 'spent_usd', 'leads_count', 'booked_count',
    'revenue_usd', 'cpl_usd', 'roas_x', 'recommendation',
  ].join(',');
  const lines = rows.map((r) => [
    r.id, r.business_slug, r.channel, r.name, r.status, r.utm_campaign,
    formatUsdCents(r.daily_cap_cents), formatUsdCents(r.monthly_cap_cents), formatUsdCents(r.spent_cents),
    r.leads_count, r.booked_count, formatUsdCents(r.revenue_cents),
    r.cpl_cents != null ? formatUsdCents(r.cpl_cents) : '',
    r.roas_bps != null ? (Number(r.roas_bps) / 10000).toFixed(2) : '',
    r.recommendation,
  ].map(textCsvCell).join(','));
  return [header, ...lines].join('\r\n');
}

export function campaignsToMarkdown(campaigns: any[]): string {
  const rows = sanitizeCampaignRows(campaigns);
  const lines = [
    '# Local Growth Campaigns Brief',
    '',
    `- **Matching Campaigns:** ${rows.length}`,
    '',
    '| Business | Channel | Campaign | Status | Spend | Leads | ROAS | Recommendation |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...(rows.length
      ? rows.map((r) => `| ${mdCell(r.business_slug)} | ${mdCell(r.channel)} | ${mdCell(r.name)} | ${mdCell(r.status)} | $${formatUsdCents(r.spent_cents)} | ${Number(r.leads_count || 0)} | ${r.roas_bps != null ? `${(Number(r.roas_bps) / 10000).toFixed(2)}x` : '-'} | ${mdCell(r.recommendation)} |`)
      : ['| _none_ | - | No campaigns match the active filter | - | $0.00 | 0 | - | - |']),
    '',
  ];
  return lines.join('\n');
}

export function citationsToCsv(citations: any[]): string {
  const header = 'id,business_slug,directory,status,listing_url,notes';
  const lines = (citations || []).map((c) => [
    c.id, c.business_slug, c.directory, c.status, c.listing_url || '', c.notes || '',
  ].map(textCsvCell).join(','));
  return [header, ...lines].join('\r\n');
}

export function citationsToMarkdown(citations: any[]): string {
  const list = citations || [];
  const lines = [
    '# Local Growth NAP Citations Brief',
    '',
    `- **Matching Citations:** ${list.length}`,
    '',
    '| Business | Directory | Status | Notes |',
    '| --- | --- | --- | --- |',
    ...(list.length
      ? list.map((c) => `| ${mdCell(c.business_slug)} | ${mdCell(c.directory)} | ${mdCell(c.status)} | ${mdCell(c.notes || '-')} |`)
      : ['| _none_ | No citations match the active filter | - | - |']),
    '',
  ];
  return lines.join('\n');
}

export function outreachToCsv(targets: any[]): string {
  const header = 'id,business_slug,segment,org_name,estimated_units,status,draft_subject,draft_message';
  const lines = (targets || []).map((t) => [
    t.id, t.business_slug, t.segment, t.org_name, Number(t.estimated_units || 0),
    t.status, t.draft_subject || '', t.draft_message || '',
  ].map(textCsvCell).join(','));
  return [header, ...lines].join('\r\n');
}

export function outreachToMarkdown(targets: any[]): string {
  const list = targets || [];
  const lines = [
    '# Local Growth B2B Outreach Brief',
    '',
    `- **Matching Outreach Batches:** ${list.length}`,
    '',
    '| Business | Segment | Organization | Est. Units | Status | Subject |',
    '| --- | --- | --- | --- | --- | --- |',
    ...(list.length
      ? list.map((t) => `| ${mdCell(t.business_slug)} | ${mdCell(t.segment)} | ${mdCell(t.org_name)} | ${Number(t.estimated_units || 0)} | ${mdCell(t.status)} | ${mdCell(t.draft_subject || '-')} |`)
      : ['| _none_ | - | No outreach batches match the active filter | 0 | - | - |']),
    '',
  ];
  return lines.join('\n');
}

export function summarizeGrowth(input: {
  locations: any[];
  phones: any[];
  campaigns: any[];
  citations: any[];
  outreach: any[];
  approvals: any[];
}): Record<string, unknown> {
  const roas = computeChannelRoas(input.campaigns || []);
  const locs = input.locations || [];
  const phones = input.phones || [];
  const cits = input.citations || [];
  const out = input.outreach || [];
  return {
    generated_at: new Date().toISOString(),
    totals: {
      gbp_locations: locs.length,
      gbp_verified: locs.filter((l) => l.verification_status === 'verified' || l.verification_status === 'live').length,
      phones_total: phones.length,
      phones_published: phones.filter((p) => p.status === 'published_to_site' || Boolean(p.assigned_phone_e164)).length,
      pending_approvals: (input.approvals || []).length,
      campaigns_total: (input.campaigns || []).length,
      campaigns_approved: (input.campaigns || []).filter((c) => c.status === 'approved' || c.status === 'live').length,
      spent_cents: roas.totals.spent_cents,
      leads_count: roas.totals.leads_count,
      booked_count: roas.totals.booked_count,
      revenue_cents: roas.totals.revenue_cents,
      roas_bps: roas.totals.roas_bps,
      citations_total: cits.length,
      citations_ready: cits.filter((c) => c.status === 'ready' || c.status === 'live').length,
      outreach_batches: out.length,
      outreach_estimated_units: out.reduce((s, t) => s + Number(t.estimated_units || 0), 0),
    },
  };
}

export function sendAttachment(
  res: Response,
  opts: { filename: string; contentType: string; body: string; headOnly: boolean },
): Response {
  const buf = Buffer.from(opts.body, 'utf8');
  setPrivateNoStore(res);
  res.setHeader('content-disposition', `attachment; filename="${opts.filename}"`);
  res.setHeader('content-length', String(buf.length));
  res.type(opts.contentType);
  if (opts.headOnly) return res.status(200).end();
  return res.status(200).send(opts.body);
}

function sendPrivateJson(res: Response, payload: Record<string, unknown>, headOnly: boolean): Response {
  const body = JSON.stringify(payload);
  setPrivateNoStore(res);
  if (typeof (res as any)?.setHeader === 'function') {
    res.setHeader('content-length', String(Buffer.byteLength(body, 'utf8')));
  }
  res.type('application/json; charset=utf-8');
  if (headOnly) return res.status(200).end();
  return res.status(200).json(payload);
}

function mountGetAndHead(
  router: Router,
  routePath: string,
  owned: GrowthOwnedFactory,
  handler: (req: GrowthExportRequest, res: Response, sub: string, forceHead: boolean) => Promise<unknown>,
): void {
  router.get(routePath, owned((req, res, sub) => handler(req, res, sub, req.method === 'HEAD')));
  if (typeof (router as any).head === 'function') {
    (router as any).head(routePath, owned((req, res, sub) => handler(req, res, sub, true)));
  }
}

function sendExportFormat(
  res: Response,
  opts: { format: GrowthExportFormat; baseName: string; csvBody: string; mdBody: string; jsonPayload: Record<string, unknown>; headOnly: boolean },
): Response {
  if (opts.format === 'json') {
    return sendAttachment(res, { filename: `${opts.baseName}.json`, contentType: 'application/json; charset=utf-8', body: JSON.stringify(opts.jsonPayload, null, 2), headOnly: opts.headOnly });
  }
  if (opts.format === 'md') {
    return sendAttachment(res, { filename: `${opts.baseName}.md`, contentType: 'text/markdown; charset=utf-8', body: opts.mdBody, headOnly: opts.headOnly });
  }
  return sendAttachment(res, { filename: `${opts.baseName}.csv`, contentType: 'text/csv; charset=utf-8', body: opts.csvBody, headOnly: opts.headOnly });
}

async function handleSummary(ctx: GrowthExportContext, req: GrowthExportRequest, res: Response, sub: string, forceHead: boolean): Promise<unknown> {
  const valid = validateStrictQuery(req.query, ['business', 'channel', 'status', 'q'], { channel: VALID_CHANNELS, status: VALID_AD_STATUSES });
  if (!valid.ok) {
    setPrivateNoStore(res);
    return res.status(400).json({ error: 'invalid_query', detail: valid.detail });
  }
  const [locs, phones, ads, cits, out, approvals] = await Promise.all([
    ctx.pool.query('SELECT * FROM growth_gbp_locations WHERE owner_sub = $1 ORDER BY business_slug', [sub]),
    ctx.pool.query('SELECT * FROM growth_phone_orders WHERE owner_sub = $1 ORDER BY business_slug', [sub]),
    ctx.pool.query('SELECT * FROM growth_ad_campaigns WHERE owner_sub = $1 ORDER BY created_at ASC', [sub]),
    ctx.pool.query('SELECT * FROM growth_citations WHERE owner_sub = $1 ORDER BY business_slug, directory', [sub]),
    ctx.pool.query('SELECT * FROM growth_outreach_targets WHERE owner_sub = $1 ORDER BY created_at DESC', [sub]),
    store.listPendingApprovals(ctx.pool, sub),
  ]);
  const filteredAds = filterCampaigns(ads.rows, valid.values);
  return sendPrivateJson(res, summarizeGrowth({
    locations: locs.rows, phones: phones.rows, campaigns: filteredAds,
    citations: cits.rows, outreach: out.rows, approvals,
  }), forceHead);
}

async function handleCampaignsExport(
  ctx: GrowthExportContext,
  req: GrowthExportRequest,
  res: Response,
  sub: string,
  forceHead: boolean,
): Promise<unknown> {
  const valid = validateStrictQuery(req.query, ['format', 'business', 'channel', 'status', 'q'], { channel: VALID_CHANNELS, status: VALID_AD_STATUSES });
  if (!valid.ok) { setPrivateNoStore(res); return res.status(400).json({ error: 'invalid_query', detail: valid.detail }); }
  const fmt = normalizeExportFormat(valid.values.format);
  if (!fmt) { setPrivateNoStore(res); return res.status(400).json({ error: 'format must be csv, json, or md' }); }
  const rows = (await ctx.pool.query('SELECT * FROM growth_ad_campaigns WHERE owner_sub = $1 ORDER BY created_at ASC', [sub])).rows;
  const filtered = filterCampaigns(rows, valid.values);
  const sanitized = sanitizeCampaignRows(filtered);
  return sendExportFormat(res, {
    format: fmt,
    baseName: 'local-growth-campaigns',
    csvBody: campaignsToCsv(filtered),
    mdBody: campaignsToMarkdown(filtered),
    jsonPayload: { generated_at: new Date().toISOString(), count: sanitized.length, campaigns: sanitized },
    headOnly: forceHead,
  });
}

async function handleCitationsExport(
  ctx: GrowthExportContext,
  req: GrowthExportRequest,
  res: Response,
  sub: string,
  forceHead: boolean,
): Promise<unknown> {
  const valid = validateStrictQuery(req.query, ['format', 'business', 'status', 'q'], { status: VALID_CIT_STATUSES });
  if (!valid.ok) { setPrivateNoStore(res); return res.status(400).json({ error: 'invalid_query', detail: valid.detail }); }
  const fmt = normalizeExportFormat(valid.values.format);
  if (!fmt) { setPrivateNoStore(res); return res.status(400).json({ error: 'format must be csv, json, or md' }); }
  const rows = (await ctx.pool.query('SELECT * FROM growth_citations WHERE owner_sub = $1 ORDER BY business_slug, directory', [sub])).rows;
  const filtered = filterCitations(rows, valid.values);
  const items = filtered.map((c) => ({
    id: c.id, business_slug: c.business_slug, directory: scrubGrowthText(c.directory),
    status: c.status, listing_url: c.listing_url ? scrubGrowthText(c.listing_url) : null, notes: scrubGrowthText(c.notes || ''),
  }));
  return sendExportFormat(res, {
    format: fmt,
    baseName: 'local-growth-citations',
    csvBody: citationsToCsv(filtered),
    mdBody: citationsToMarkdown(filtered),
    jsonPayload: { generated_at: new Date().toISOString(), count: items.length, citations: items },
    headOnly: forceHead,
  });
}

async function handleOutreachExport(
  ctx: GrowthExportContext,
  req: GrowthExportRequest,
  res: Response,
  sub: string,
  forceHead: boolean,
): Promise<unknown> {
  const valid = validateStrictQuery(req.query, ['format', 'business', 'segment', 'status', 'q'], { status: VALID_OUT_STATUSES });
  if (!valid.ok) { setPrivateNoStore(res); return res.status(400).json({ error: 'invalid_query', detail: valid.detail }); }
  const fmt = normalizeExportFormat(valid.values.format);
  if (!fmt) { setPrivateNoStore(res); return res.status(400).json({ error: 'format must be csv, json, or md' }); }
  const rows = (await ctx.pool.query('SELECT * FROM growth_outreach_targets WHERE owner_sub = $1 ORDER BY created_at DESC', [sub])).rows;
  const filtered = filterOutreach(rows, valid.values);
  const items = filtered.map((t) => ({
    id: t.id, business_slug: t.business_slug, segment: t.segment, org_name: scrubGrowthText(t.org_name),
    estimated_units: Number(t.estimated_units || 0), status: t.status,
    draft_subject: scrubGrowthText(t.draft_subject || ''), draft_message: scrubGrowthText(t.draft_message || ''),
  }));
  return sendExportFormat(res, {
    format: fmt,
    baseName: 'local-growth-outreach',
    csvBody: outreachToCsv(filtered),
    mdBody: outreachToMarkdown(filtered),
    jsonPayload: { generated_at: new Date().toISOString(), count: items.length, targets: items },
    headOnly: forceHead,
  });
}

export function registerGrowthExports(router: Router, ctx: GrowthExportContext, owned: GrowthOwnedFactory): void {
  mountGetAndHead(router, '/summary', owned, (req, res, sub, head) => handleSummary(ctx, req, res, sub, head));
  mountGetAndHead(router, '/exports/campaigns', owned, (req, res, sub, head) => handleCampaignsExport(ctx, req, res, sub, head));
  mountGetAndHead(router, '/exports/citations', owned, (req, res, sub, head) => handleCitationsExport(ctx, req, res, sub, head));
  mountGetAndHead(router, '/exports/outreach', owned, (req, res, sub, head) => handleOutreachExport(ctx, req, res, sub, head));
}
