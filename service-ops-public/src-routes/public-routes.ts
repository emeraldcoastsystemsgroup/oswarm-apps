
import { Router, type Request, type Response } from 'express';

const TOKEN_RX = /^[a-f0-9]{64}$/;
const HTML_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

interface PublicServiceContext {
  pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> };
}

export interface PublicQueryOptions {
  format: 'html' | 'json';
  download: boolean;
}

export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function money(cents: unknown): string {
  return `$${(Number(cents || 0) / 100).toFixed(2)}`;
}

function setHeaderSafe(res: Response, name: string, value: string): void {
  if (typeof res.setHeader === 'function') res.setHeader(name, value);
  else if (typeof (res as unknown as { set?: (k: string, v: string) => void }).set === 'function') {
    (res as unknown as { set: (k: string, v: string) => void }).set(name, value);
  }
}

function applySecurityHeaders(res: Response, isHtml: boolean, attachmentName?: string): void {
  setHeaderSafe(res, 'Cache-Control', 'private, no-store');
  setHeaderSafe(res, 'X-Content-Type-Options', 'nosniff');
  setHeaderSafe(res, 'Referrer-Policy', 'no-referrer');
  setHeaderSafe(res, 'X-Robots-Tag', 'noindex, nofollow');
  if (isHtml) setHeaderSafe(res, 'Content-Security-Policy', HTML_CSP);
  if (attachmentName) setHeaderSafe(res, 'Content-Disposition', `attachment; filename="${attachmentName}"`);
}

export function parsePublicFormatQuery(
  query: Record<string, unknown> | undefined,
): PublicQueryOptions | { error: string; message: string } {
  const rawFormat = query?.format;
  if (Array.isArray(rawFormat) || (rawFormat !== undefined && typeof rawFormat !== 'string')) {
    return { error: 'invalid_format', message: 'format must be html or json' };
  }
  const format = (rawFormat ?? 'html').trim().toLowerCase() || 'html';
  if (format !== 'html' && format !== 'json') {
    return { error: 'invalid_format', message: 'format must be html or json' };
  }
  const rawDownload = query?.download;
  if (Array.isArray(rawDownload) || (rawDownload !== undefined && typeof rawDownload !== 'string')) {
    return { error: 'invalid_download', message: 'download must be 0 or 1' };
  }
  const dl = (rawDownload ?? '0').trim();
  if (dl !== '' && dl !== '0' && dl !== '1') {
    return { error: 'invalid_download', message: 'download must be 0 or 1' };
  }
  return { format, download: dl === '1' };
}

function safeJsonArray(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function page(title: string, bodyHtml: string): string {
  const css = '*{box-sizing:border-box}body{font-family:system-ui,sans-serif;max-width:740px;margin:1.5rem auto;padding:0 1rem;color:#12263a;line-height:1.55;background:#f7f2ea}.card{background:#fff;border:1px solid #d9d2c5;border-radius:12px;padding:1.25rem;margin-bottom:1rem;overflow-wrap:anywhere}h1,h2{margin-top:0}.amt{font-size:1.6rem;font-weight:800;color:#0f6e66}.muted{color:#4b5d6d}.actions{display:flex;flex-wrap:wrap;gap:.75rem;margin-top:1rem}.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:.5rem 1rem;border-radius:8px;border:1px solid #0f6e66;color:#0f6e66;text-decoration:none;font-weight:600;background:#fff}';
  const footer = '<div class="actions"><a id="download-json" class="btn" href="?format=json&amp;download=1">Download JSON</a></div>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${css}</style></head><body>${bodyHtml}${footer}</body></html>`;
}

function validTokenAndQuery(req: Request, res: Response): { token: string; opts: PublicQueryOptions } | null {
  const token = String(req.params.token || '');
  if (!TOKEN_RX.test(token)) {
    applySecurityHeaders(res, false);
    res.status(404).send('Not found');
    return null;
  }
  const parsed = parsePublicFormatQuery(req.query as Record<string, unknown> | undefined);
  if ('error' in parsed) {
    applySecurityHeaders(res, false);
    res.status(400).json(parsed);
    return null;
  }
  return { token, opts: parsed };
}

function sendJsonPayload(res: Response, filename: string, download: boolean, payload: Record<string, unknown>): Response {
  applySecurityHeaders(res, false, download ? filename : undefined);
  return res.json(payload);
}

async function handleQuote(ctx: PublicServiceContext, req: Request, res: Response): Promise<unknown> {
  const check = validTokenAndQuery(req, res);
  if (!check) return;
  const row = (await ctx.pool.query(
    'SELECT q.*, b.display_name AS business_name, b.phone_number FROM svc_quotes q JOIN svc_businesses b ON b.id = q.business_id WHERE q.public_token = $1',
    [check.token],
  )).rows[0];
  if (!row) { applySecurityHeaders(res, false); return res.status(404).send('Quote not found'); }
  const options = safeJsonArray(row.options_json);
  if (check.opts.format === 'json') {
    return sendJsonPayload(res, 'service-ops-quote.json', check.opts.download, {
      quote_number: row.quote_number, title: row.title, business_name: row.business_name, status: row.status, options,
    });
  }
  const cards = options.map((o: any) => {
    const items = Array.isArray(o?.items) ? o.items : [];
    const list = items.map((i: any) => `<li>${esc(i?.description)} — ${money(i?.line_total_cents)}</li>`).join('');
    return `<div class="card"><h2>${esc(o?.label)}</h2><p class="amt">${money(o?.total_cents)}</p><p class="muted">Deposit: ${money(o?.deposit_cents)} · Tax: ${money(o?.tax_cents)}</p><ul>${list}</ul></div>`;
  }).join('');
  applySecurityHeaders(res, true);
  return res.type('html').send(page(`${row.business_name} Quote ${row.quote_number}`, `<div class="card"><h1>${esc(row.business_name)}</h1><p>Quote <strong>${esc(row.quote_number)}</strong>: ${esc(row.title)}</p><p class="muted">Status: ${esc(row.status)}</p></div>${cards}`));
}

async function handleInvoice(ctx: PublicServiceContext, req: Request, res: Response): Promise<unknown> {
  const check = validTokenAndQuery(req, res);
  if (!check) return;
  const row = (await ctx.pool.query(
    'SELECT i.*, b.display_name AS business_name FROM svc_invoices i JOIN svc_businesses b ON b.id = i.business_id WHERE i.public_token = $1',
    [check.token],
  )).rows[0];
  if (!row) { applySecurityHeaders(res, false); return res.status(404).send('Invoice not found'); }
  if (check.opts.format === 'json') {
    return sendJsonPayload(res, 'service-ops-invoice.json', check.opts.download, {
      invoice_number: row.invoice_number, business_name: row.business_name, total_cents: Number(row.total_cents), balance_cents: Number(row.balance_cents), status: row.status, due_date: row.due_date,
    });
  }
  const lines = safeJsonArray(row.lines_json);
  const list = lines.map((l: any) => `<li>${esc(l?.description || 'Service')} — ${money(l?.total_cents ?? (Number(l?.quantity || 1) * Number(l?.unit_cents || 0)))}</li>`).join('');
  applySecurityHeaders(res, true);
  return res.type('html').send(page(`${row.business_name} Invoice ${row.invoice_number}`, `<div class="card"><h1>${esc(row.business_name)}</h1><p>Invoice <strong>${esc(row.invoice_number)}</strong> · Due ${esc(row.due_date)}</p><p class="amt">Balance due: ${money(row.balance_cents)}</p><p class="muted">Total: ${money(row.total_cents)} · Tax: ${money(row.tax_cents)} · Status: ${esc(row.status)}</p><ul>${list}</ul></div>`));
}

async function handleVisitReport(ctx: PublicServiceContext, req: Request, res: Response): Promise<unknown> {
  const check = validTokenAndQuery(req, res);
  if (!check) return;
  const row = (await ctx.pool.query(
    'SELECT v.*, b.display_name AS business_name, p.label AS property_label FROM svc_visits v JOIN svc_businesses b ON b.id = v.business_id LEFT JOIN svc_properties p ON p.id = v.property_id WHERE v.public_token = $1',
    [check.token],
  )).rows[0];
  if (!row) { applySecurityHeaders(res, false); return res.status(404).send('Visit report not found'); }
  const checklist = safeJsonArray(row.checklist_state_json);
  const photos = safeJsonArray(row.photo_notes_json);
  if (check.opts.format === 'json') {
    return sendJsonPayload(res, 'service-ops-visit-report.json', check.opts.download, {
      business_name: row.business_name, visit_date: row.visit_date, status: row.status, checklist, photo_notes: photos,
    });
  }
  const checks = checklist.map((c: any) => `<li>${c && typeof c === 'object' && c.done ? '&#10003;' : '&#9744;'} ${esc(c && typeof c === 'object' ? c.item : c)}</li>`).join('');
  const photoHtml = photos.map((p: any) => `<li>${esc(p)}</li>`).join('');
  applySecurityHeaders(res, true);
  return res.type('html').send(page(`${row.business_name} Visit Summary`, `<div class="card"><h1>${esc(row.business_name)} — Visit Report</h1><p>${esc(row.property_label || 'Property')} · ${esc(row.visit_date)} · Status: ${esc(row.status)}</p><p>${esc(row.work_notes || '')}</p><h2>Checklist</h2><ul>${checks}</ul><h2>Photo Notes</h2><ul>${photoHtml}</ul></div>`));
}

export function createPublicServiceRoutes(ctx: PublicServiceContext | null | undefined): Router {
  if (!ctx || !ctx.pool || typeof ctx.pool.query !== 'function') {
    throw new Error('service-ops-public requires a database pool context');
  }
  const router = Router();
  router.get('/:token/quote', (req: Request, res: Response) => handleQuote(ctx, req, res));
  router.get('/:token/invoice', (req: Request, res: Response) => handleInvoice(ctx, req, res));
  router.get('/:token/visit-report', (req: Request, res: Response) => handleVisitReport(ctx, req, res));
  return router;
}
