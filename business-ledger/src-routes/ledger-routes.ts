
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';

const store = require('../lib/ledger-store');
const reports = require('../lib/ledger-reports');
const { formatDecimal } = require('../lib/ledger-money');
const { BUDGET_POLICY } = require('../lib/ledger-seed');

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD = /^\d{4}-\d{2}$/;
const YEAR = /^\d{4}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/;
const ACCOUNT_CODE = /^[0-9A-Za-z._-]{1,24}$/;
const SCOPE_OVERRIDE_KEYS = ['owner_sub', 'user_sub', 'user_id', 'sub', 'tenant_id', 'org_id', 'account_owner'];

interface LedgerRequest extends Request {
  oidc?: { user?: { sub?: string; oid?: string; roles?: unknown[]; role?: string } };
  authorization?: { roles?: unknown[]; role?: string };
}

interface LedgerContext {
  pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>; connect?: () => Promise<any> };
  appPackageDir?: string;
  authorization?: { registerResource?: (name: string, adapter: { authorize: (arg: { actor?: any; grant?: any }) => Promise<boolean> }) => void };
}

type OwnedHandler = (req: LedgerRequest, res: Response, sub: string) => Promise<unknown>;

export function callerSub(req: LedgerRequest): string | null {
  const user = req.oidc?.user;
  const sub = user?.sub || user?.oid;
  return sub ? String(sub) : null;
}

/** Resolve effective ledger role from verified authorization context; never escalate bookkeeper/staff to owner. */
export function callerRole(req: LedgerRequest): 'owner' | 'bookkeeper' | 'accountant' {
  const roles = Array.isArray(req.authorization?.roles) ? req.authorization.roles
    : Array.isArray(req.oidc?.user?.roles) ? req.oidc.user.roles : [];
  const norm = roles.map((r: unknown) => String(r || '').toLowerCase());
  if (norm.length) {
    if (norm.includes('administrator') || norm.includes('owner')) return 'owner';
    if (norm.includes('accountant') || norm.includes('accountant-viewer')) return 'accountant';
    return 'bookkeeper';
  }
  const single = String(req.authorization?.role || req.oidc?.user?.role || '').toLowerCase();
  if (single === 'bookkeeper' || single === 'office' || single === 'staff') return 'bookkeeper';
  if (single === 'accountant' || single === 'accountant-viewer') return 'accountant';
  return 'owner';
}

/** Wrap a handler: owner required, errors answered as JSON without internals. */
function owned(handler: OwnedHandler) {
  return async (req: LedgerRequest, res: Response): Promise<unknown> => {
    const sub = callerSub(req);
    if (!sub) return res.status(401).json({ error: 'sign in required' });
    try {
      return await handler(req, res, sub);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error ?? '');
      const code = /changed.*retry/i.test(msg) ? 409 : 500;
      return res.status(code).json({ error: code === 409 ? 'the book changed while saving; try again' : 'the ledger could not complete this request' });
    }
  };
}

function needsConfirm(req: LedgerRequest, res: Response): boolean {
  if (req.body?.confirm === true) return false;
  res.status(428).json({ error: 'confirm required', detail: 'send confirm: true to write to the books' });
  return true;
}

function answer(res: Response, result: { ok?: boolean; status?: number; errors?: unknown }): Response {
  if (result.ok) return res.json(result);
  return res.status(result.status || 422).json({ error: 'refused', errors: result.errors });
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function createLedgerRoutes(ctx: LedgerContext): Router {
  if (ctx?.authorization && typeof ctx.authorization.registerResource === 'function') {
    ctx.authorization.registerResource('ledger', {
      authorize: async ({ actor, grant }) => Boolean(actor && actor.isActive === true && actor.sub && (!grant || grant.scope === 'own' || grant.scope === 'tenant')),
    });
  }
  const router = Router();
  registerPages(router, ctx);
  registerBooks(router, ctx);
  registerEntries(router, ctx);
  registerPeriodsAndReports(router, ctx);
  return router;
}

/** The page and its two assets. */
function registerPages(router: Router, ctx: LedgerContext): void {
  const pageDir = path.join(ctx.appPackageDir || path.join(__dirname, '..'), 'tools');
  router.get('/', (_req: Request, res: Response) => {
    res.type('html').send(fs.readFileSync(path.join(pageDir, 'ledger.html'), 'utf8'));
  });
  router.get('/ui/:file', (req: Request, res: Response) => {
    const file = String(req.params.file);
    if (!/^[a-z0-9-]+\.(js|css)$/.test(file)) return res.status(404).end();
    const full = path.join(pageDir, file);
    if (!fs.existsSync(full)) return res.status(404).end();
    return res.type(file.endsWith('.js') ? 'application/javascript' : 'text/css').send(fs.readFileSync(full, 'utf8'));
  });
}

/** List, create and inspect books. */
function registerBooks(router: Router, ctx: LedgerContext): void {
  router.get('/books', owned(async (_req, res, sub) => {
    const rows = (await ctx.pool.query('SELECT id, slug, display_name, legal_name FROM ledger_entities WHERE owner_sub = $1 AND status = $2 ORDER BY display_name', [sub, 'active'])).rows;
    res.json({ books: rows });
  }));

  router.post('/books', owned(async (req, res, sub) => {
    if (needsConfirm(req, res)) return;
    const b = req.body || {};
    const lines = Array.isArray(b.business_lines) ? b.business_lines : [];
    if (!SLUG.test(String(b.slug || '')) || !b.display_name || !b.legal_name || !lines.length || !lines.every((l: any) => SLUG.test(String(l.slug || '')) && l.display_name)) {
      return res.status(422).json({ error: 'slug, display_name, legal_name and at least one business line (slug, display_name) are required' });
    }
    return res.json(await store.ensureBook(ctx.pool, sub, { slug: b.slug, display_name: String(b.display_name).slice(0, 120), legal_name: String(b.legal_name).slice(0, 160), business_lines: lines }));
  }));

  router.get('/books/:id/setup', owned(async (req, res, sub) => {
    const book = await store.loadBook(ctx.pool, sub, String(req.params.id));
    if (!book) return res.status(404).json({ error: 'book not found' });
    return res.json({ entity: book.entity, accounts: book.accounts, business_lines: book.businessLines, posting_rules: book.rules });
  }));
}

/** Read and post entries and events, and reverse an entry. */
function registerEntries(router: Router, ctx: LedgerContext): void {
  router.get('/books/:id/entries', owned(async (req, res, sub) => {
    const rows = (await ctx.pool.query(`SELECT id, entry_number, entry_date, source_app, event_type, memo, total_cents, reverses_entry_id
      FROM ledger_journal_entries WHERE owner_sub = $1 AND entity_id = $2 ORDER BY entry_number DESC LIMIT 200`, [sub, String(req.params.id)])).rows;
    res.json({ entries: rows.map((r: any) => ({ ...r, total_cents: Number(r.total_cents), entry_number: Number(r.entry_number) })) });
  }));

  router.post('/books/:id/entries', owned(async (req, res, sub) => {
    if (needsConfirm(req, res)) return;
    const b = req.body || {};
    if (!DATE.test(String(b.entry_date || ''))) return res.status(422).json({ error: 'entry_date must be YYYY-MM-DD' });
    return answer(res, await store.postEntry(ctx.pool, sub, String(req.params.id), {
      entry_date: b.entry_date, lines: b.lines, memo: b.memo, source_app: 'manual',
      idempotency_key: String(b.idempotency_key || `manual:${b.entry_date}:${Date.now()}`), role: callerRole(req), autoBalanceLines: b.auto_balance_lines === true,
    }));
  }));

  router.post('/books/:id/events', owned(async (req, res, sub) => {
    if (needsConfirm(req, res)) return;
    return answer(res, await store.postEvent(ctx.pool, sub, String(req.params.id), req.body?.event));
  }));

  router.post('/books/:id/reconcile/import', owned(async (req, res, sub) => {
    if (needsConfirm(req, res)) return;
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length || rows.length > 200) return res.status(422).json({ error: 'rows must contain 1 to 200 bank entries' });
    return answer(res, await store.reconcileBankRows(ctx.pool, sub, String(req.params.id), rows, callerRole(req)));
  }));

  router.post('/books/:id/entries/:entryId/reverse', owned(async (req, res, sub) => {
    if (needsConfirm(req, res)) return;
    const date = DATE.test(String(req.body?.entry_date || '')) ? req.body.entry_date : today();
    return answer(res, await store.reverseEntry(ctx.pool, sub, String(req.params.id), String(req.params.entryId), date, callerRole(req)));
  }));
}

/** Period status changes and the reports. */
function registerPeriodsAndReports(router: Router, ctx: LedgerContext): void {
  router.get('/books/:id/periods', owned(async (req, res, sub) => {
    const book = await store.loadBook(ctx.pool, sub, String(req.params.id));
    if (!book) return res.status(404).json({ error: 'book not found' });
    return res.json(await store.listPeriods(ctx.pool, sub, String(req.params.id)));
  }));

  router.post('/books/:id/periods/:key', owned(async (req, res, sub) => {
    if (needsConfirm(req, res)) return;
    const key = String(req.params.key);
    const to = String(req.body?.status || '');
    if (!PERIOD.test(key) || !['open', 'soft_locked', 'closed'].includes(to) || !String(req.body?.reason || '').trim()) {
      return res.status(422).json({ error: 'period YYYY-MM, a status (open, soft_locked, closed) and a reason are required' });
    }
    return answer(res, await store.setPeriodStatus(ctx.pool, sub, String(req.params.id), key, to, req.body.reason));
  }));

  router.get('/books/:id/reports/:report', owned(async (req, res, sub) => reportRoute(ctx, req, res, sub)));
  router.get('/books/:id/export/journal.csv', owned(async (req, res, sub) => exportCsvRoute(ctx, req, res, sub)));
  router.get('/books/:id/export/trial-balance.csv', owned(async (req, res, sub) => exportTrialBalanceCsvRoute(ctx, req, res, sub)));
  router.get('/books/:id/export/pnl.csv', owned(async (req, res, sub) => exportPnlCsvRoute(ctx, req, res, sub)));
  router.get('/books/:id/export/balance-sheet.csv', owned(async (req, res, sub) => exportBalanceSheetCsvRoute(ctx, req, res, sub)));
  router.get('/books/:id/export/schedule-c.csv', owned(async (req, res, sub) => exportScheduleCCsvRoute(ctx, req, res, sub)));
  router.get('/books/:id/export/general-ledger.csv', owned(async (req, res, sub) => exportGeneralLedgerCsvRoute(ctx, req, res, sub)));
  router.get('/books/:id/export/1099-nec.csv', owned(async (req, res, sub) => export1099NecCsvRoute(ctx, req, res, sub)));
  const arCsv = owned(async (req, res, sub) => exportArAgingRoute(ctx, req, res, sub, 'csv'));
  const arJson = owned(async (req, res, sub) => exportArAgingRoute(ctx, req, res, sub, 'json'));
  router.get('/books/:id/export/ar-aging.csv', arCsv);
  router.get('/books/:id/export/ar-aging.json', arJson);
  if (typeof router.head === 'function') {
    router.head('/books/:id/export/ar-aging.csv', arCsv);
    router.head('/books/:id/export/ar-aging.json', arJson);
  }
}

function csvCell(value: unknown): string {
  const s = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

async function exportCsvRoute(ctx: LedgerContext, req: LedgerRequest, res: Response, sub: string): Promise<unknown> {
  const entityId = String(req.params.id);
  const book = await store.loadBook(ctx.pool, sub, entityId);
  if (!book) return res.status(404).json({ error: 'book not found' });
  const to = DATE.test(String(req.query.to || '')) ? String(req.query.to) : today();
  const from = DATE.test(String(req.query.from || '')) ? String(req.query.from) : `${to.slice(0, 4)}-01-01`;
  const businessLine = SLUG.test(String(req.query.business_line || '')) ? String(req.query.business_line) : undefined;
  const rows = await store.exportJournalLines(ctx.pool, sub, entityId, { from, to, businessLine });
  const header = 'entry_number,entry_date,business_line,account_code,account_name,tax_line,debit,credit,description,memo,source_app,source_ref_id';
  const lines = rows.map((r: any) => [
    r.entry_number, r.entry_date, r.business_line, r.account_code, r.account_name, r.tax_line || '',
    formatDecimal(Number(r.debit_cents || 0)), formatDecimal(Number(r.credit_cents || 0)),
    r.description || '', r.memo || '', r.source_app || '', r.source_ref_id || '',
  ].map(csvCell).join(','));
  res.setHeader('content-disposition', `attachment; filename="${book.entity.slug}-journal-${from}-to-${to}.csv"`);
  if (rows.truncated) res.setHeader('x-export-truncated', 'true');
  return res.type('text/csv; charset=utf-8').send([header, ...lines].join('\r\n'));
}

async function exportTrialBalanceCsvRoute(ctx: LedgerContext, req: LedgerRequest, res: Response, sub: string): Promise<unknown> {
  const entityId = String(req.params.id);
  const book = await store.loadBook(ctx.pool, sub, entityId);
  if (!book) return res.status(404).json({ error: 'book not found' });
  const to = DATE.test(String(req.query.to || '')) ? String(req.query.to) : today();
  const businessLine = SLUG.test(String(req.query.business_line || '')) ? String(req.query.business_line) : undefined;
  const tb = reports.trialBalance(await store.balances(ctx.pool, sub, entityId, { to, businessLine }), book.accounts.map((a: any) => ({ ...a })));
  const header = 'account_code,account_name,account_type,debit,credit,balance';
  const lines = tb.rows.map((r: any) => [
    r.code, r.name, r.account_type, formatDecimal(r.debit_cents), formatDecimal(r.credit_cents), formatDecimal(r.balance_cents),
  ].map(csvCell).join(','));
  lines.push(['TOTALS', tb.balanced ? 'Balanced' : 'Out of balance', '', formatDecimal(tb.total_debits_cents), formatDecimal(tb.total_credits_cents), ''].map(csvCell).join(','));
  res.setHeader('content-disposition', `attachment; filename="${book.entity.slug}-trial-balance-${to}.csv"`);
  return res.type('text/csv; charset=utf-8').send([header, ...lines].join('\r\n'));
}

async function exportPnlCsvRoute(ctx: LedgerContext, req: LedgerRequest, res: Response, sub: string): Promise<unknown> {
  const entityId = String(req.params.id);
  const book = await store.loadBook(ctx.pool, sub, entityId);
  if (!book) return res.status(404).json({ error: 'book not found' });
  const to = DATE.test(String(req.query.to || '')) ? String(req.query.to) : today();
  const from = DATE.test(String(req.query.from || '')) ? String(req.query.from) : `${to.slice(0, 4)}-01-01`;
  const businessLine = SLUG.test(String(req.query.business_line || '')) ? String(req.query.business_line) : undefined;
  const pnl = reports.profitAndLoss(await store.balances(ctx.pool, sub, entityId, { from, to, businessLine }), book.accounts.map((a: any) => ({ ...a })), {});
  const header = 'account_code,account_name,account_type,amount';
  const lines = pnl.rows.map((r: any) => [r.code, r.name, r.account_type, formatDecimal(r.balance_cents)].map(csvCell).join(','));
  for (const [k, label, cents] of [
    ['REVENUE', 'Total revenue', pnl.revenue_cents],
    ['COGS', 'Cost of goods sold', pnl.cogs_cents],
    ['GROSS_PROFIT', 'Gross profit', pnl.gross_profit_cents],
    ['EXPENSES', 'Operating expenses', pnl.expenses_cents],
    ['NET_INCOME', 'Net income', pnl.net_income_cents],
  ] as const) {
    lines.push([k, label, 'summary', formatDecimal(cents)].map(csvCell).join(','));
  }
  res.setHeader('content-disposition', `attachment; filename="${book.entity.slug}-pnl-${from}-to-${to}.csv"`);
  return res.type('text/csv; charset=utf-8').send([header, ...lines].join('\r\n'));
}

async function loadGeneralLedger(ctx: LedgerContext, req: LedgerRequest, sub: string, book: any): Promise<{ error?: { status: number; message: string }; gl?: any; truncated?: boolean }> {
  const code = String(req.query.account_code || '').trim();
  if (!ACCOUNT_CODE.test(code)) return { error: { status: 400, message: 'account_code is required' } };
  const account = book.accounts.find((a: any) => a.code === code);
  if (!account) return { error: { status: 404, message: 'unknown account' } };
  const to = DATE.test(String(req.query.to || '')) ? String(req.query.to) : today();
  const from = DATE.test(String(req.query.from || '')) ? String(req.query.from) : undefined;
  const businessLine = SLUG.test(String(req.query.business_line || '')) ? String(req.query.business_line) : undefined;
  const lines = await store.exportJournalLines(ctx.pool, sub, String(req.params.id), { to, businessLine, accountCode: account.code });
  return { gl: reports.generalLedger(lines, account, { from, to, businessLine }), truncated: Boolean(lines.truncated) };
}

async function exportGeneralLedgerCsvRoute(ctx: LedgerContext, req: LedgerRequest, res: Response, sub: string): Promise<unknown> {
  const book = await store.loadBook(ctx.pool, sub, String(req.params.id));
  if (!book) return res.status(404).json({ error: 'book not found' });
  const loaded = await loadGeneralLedger(ctx, req, sub, book);
  if (loaded.error) return res.status(loaded.error.status).json({ error: loaded.error.message });
  const gl = loaded.gl;
  const header = 'entry_number,entry_date,business_line,debit,credit,running_balance,description,memo,source_app,source_ref_id';
  const rows = [
    ['OPENING', gl.from || '', gl.business_line || '', '', '', formatDecimal(gl.opening_balance_cents), 'Opening balance', '', '', ''].map(csvCell).join(','),
    ...gl.rows.map((r: any) => [
      r.entry_number, r.entry_date, r.business_line, formatDecimal(r.debit_cents), formatDecimal(r.credit_cents),
      formatDecimal(r.running_balance_cents), r.description, r.memo, r.source_app, r.source_ref_id,
    ].map(csvCell).join(',')),
    ['CLOSING', gl.to || '', gl.business_line || '', formatDecimal(gl.total_debits_cents), formatDecimal(gl.total_credits_cents), formatDecimal(gl.closing_balance_cents), 'Closing balance', '', '', ''].map(csvCell).join(','),
  ];
  res.setHeader('content-disposition', `attachment; filename="${book.entity.slug}-gl-${gl.account.code}-${gl.to || today()}.csv"`);
  if (loaded.truncated) res.setHeader('x-export-truncated', 'true');
  return res.type('text/csv; charset=utf-8').send([header, ...rows].join('\r\n'));
}

function parseReserveBps(raw: unknown): number | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 2500;
  const text = String(raw).trim();
  if (!/^\d{1,4}$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value >= 0 && value <= 6000 ? value : null;
}

async function loadScheduleC(ctx: LedgerContext, req: LedgerRequest, sub: string, book: any): Promise<{ error?: { status: number; message: string }; report?: any; from?: string; to?: string; businessLine?: string }> {
  const reserveBps = parseReserveBps(req.query.reserve_bps);
  if (reserveBps === null) return { error: { status: 400, message: 'reserve_bps must be an integer between 0 and 6000' } };
  const entityId = String(req.params.id);
  const to = DATE.test(String(req.query.to || '')) ? String(req.query.to) : today();
  const from = DATE.test(String(req.query.from || '')) ? String(req.query.from) : `${to.slice(0, 4)}-01-01`;
  const businessLine = SLUG.test(String(req.query.business_line || '')) ? String(req.query.business_line) : undefined;
  const [periodRows, cumRows] = await Promise.all([
    store.balances(ctx.pool, sub, entityId, { from, to, businessLine }),
    store.balances(ctx.pool, sub, entityId, { to, businessLine }),
  ]);
  const accounts = book.accounts.map((a: any) => ({ ...a }));
  const report = reports.scheduleCTaxSummary(periodRows, accounts, { businessLine, reserveBps }, cumRows);
  return { report, from, to, businessLine };
}

async function exportBalanceSheetCsvRoute(ctx: LedgerContext, req: LedgerRequest, res: Response, sub: string): Promise<unknown> {
  const entityId = String(req.params.id);
  const book = await store.loadBook(ctx.pool, sub, entityId);
  if (!book) return res.status(404).json({ error: 'book not found' });
  const to = DATE.test(String(req.query.to || '')) ? String(req.query.to) : today();
  const businessLine = SLUG.test(String(req.query.business_line || '')) ? String(req.query.business_line) : undefined;
  const bs = reports.balanceSheet(await store.balances(ctx.pool, sub, entityId, { to, businessLine }), book.accounts.map((a: any) => ({ ...a })), { asOf: to });
  const header = 'account_code,account_name,account_type,balance';
  const lines = bs.rows.map((r: any) => [r.code, r.name, r.account_type, formatDecimal(r.balance_cents)].map(csvCell).join(','));
  for (const [k, label, cents] of [
    ['CURRENT_EARNINGS', 'Earnings this year', bs.current_earnings_cents],
    ['TOTAL_ASSETS', 'Total assets', bs.assets_cents],
    ['TOTAL_LIABILITIES', 'Total liabilities', bs.liabilities_cents],
    ['TOTAL_EQUITY', 'Total equity (incl. current earnings)', bs.equity_cents + bs.current_earnings_cents],
  ] as const) {
    lines.push([k, label, bs.balanced ? 'balanced' : 'out_of_balance', formatDecimal(cents)].map(csvCell).join(','));
  }
  res.setHeader('content-disposition', `attachment; filename="${book.entity.slug}-balance-sheet-${to}.csv"`);
  res.setHeader('x-content-type-options', 'nosniff');
  return res.type('text/csv; charset=utf-8').send([header, ...lines].join('\r\n'));
}

async function exportScheduleCCsvRoute(ctx: LedgerContext, req: LedgerRequest, res: Response, sub: string): Promise<unknown> {
  const book = await store.loadBook(ctx.pool, sub, String(req.params.id));
  if (!book) return res.status(404).json({ error: 'book not found' });
  const loaded = await loadScheduleC(ctx, req, sub, book);
  if (loaded.error) return res.status(loaded.error.status).json({ error: loaded.error.message });
  const sc = loaded.report;
  const sa = sc.tax_set_aside;
  const header = 'tax_line,section,label,accounts,amount';
  const lines = sc.tax_lines.map((t: any) => [
    t.tax_line, t.section, t.label, t.accounts.map((a: any) => `${a.code} ${a.name}`).join('; '), formatDecimal(t.amount_cents),
  ].map(csvCell).join(','));
  for (const [k, sec, label, cents] of [
    ['GROSS_RECEIPTS', 'summary', 'Gross receipts (Line 1)', sc.gross_receipts_cents],
    ['RETURNS', 'summary', 'Returns and allowances (Line 2)', sc.returns_allowances_cents],
    ['COGS', 'summary', 'Cost of goods sold (Part III)', sc.cogs_cents],
    ['EXPENSES', 'summary', 'Total expenses (Line 28)', sc.expenses_cents],
    ['NET_PROFIT', 'summary', 'Schedule C net profit or loss (Line 31)', sc.net_profit_cents],
    ['TAX_TARGET', 'set_aside', `Target tax reserve (${(sa.reserve_bps / 100).toFixed(2)}%)`, sa.recommended_reserve_cents],
    ['TAX_HELD', 'set_aside', `Tax reserve account (${sa.tax_reserve_account_code || 'none'})`, sa.tax_reserve_balance_cents],
    ['TAX_SHORTFALL', 'set_aside', 'Tax reserve shortfall', sa.shortfall_cents],
    ['EST_QUARTERLY', 'set_aside', 'Estimated quarterly installment', sa.quarterly_installment_cents],
  ] as const) {
    lines.push([k, sec, label, '', formatDecimal(cents)].map(csvCell).join(','));
  }
  res.setHeader('content-disposition', `attachment; filename="${book.entity.slug}-schedule-c-${loaded.from}-to-${loaded.to}.csv"`);
  res.setHeader('x-content-type-options', 'nosniff');
  return res.type('text/csv; charset=utf-8').send([header, ...lines].join('\r\n'));
}

async function loadForm1099Nec(ctx: LedgerContext, req: LedgerRequest, sub: string, book: any): Promise<{ error?: { status: number; message: string }; report?: any; truncated?: boolean }> {
  const to = DATE.test(String(req.query.to || '')) ? String(req.query.to) : today();
  const rawYear = req.query.year === undefined ? to.slice(0, 4) : String(req.query.year).trim();
  if (!YEAR.test(rawYear)) return { error: { status: 400, message: 'year must be a 4-digit YYYY tax year' } };
  const businessLine = SLUG.test(String(req.query.business_line || '')) ? String(req.query.business_line) : undefined;
  const from = `${rawYear}-01-01`;
  const yearEnd = `${rawYear}-12-31`;
  const lines = await store.exportJournalLines(ctx.pool, sub, String(req.params.id), { from, to: yearEnd, businessLine });
  const accounts = book.accounts.map((a: any) => ({ ...a }));
  return { report: reports.form1099NecWorksheet(lines, accounts, { year: rawYear, businessLine }), truncated: Boolean(lines.truncated) };
}

async function export1099NecCsvRoute(ctx: LedgerContext, req: LedgerRequest, res: Response, sub: string): Promise<unknown> {
  const book = await store.loadBook(ctx.pool, sub, String(req.params.id));
  if (!book) return res.status(404).json({ error: 'book not found' });
  const loaded = await loadForm1099Nec(ctx, req, sub, book);
  if (loaded.error) return res.status(loaded.error.status).json({ error: loaded.error.message });
  const r = loaded.report;
  const header = 'tax_year,vendor_ref,payment_count,total_paid,threshold,requires_1099,status,first_paid_date,last_paid_date';
  const rows = r.vendors.map((v: any) => [
    r.tax_year, v.vendor_ref, v.payment_count, formatDecimal(v.total_cents), formatDecimal(r.threshold_cents),
    v.requires_1099 ? 'yes' : 'no', v.status, v.first_paid_date, v.last_paid_date,
  ].map(csvCell).join(','));
  if (r.unassigned_cents !== 0) {
    rows.push([r.tax_year, 'UNASSIGNED_VENDOR', r.unassigned_line_count, formatDecimal(r.unassigned_cents), formatDecimal(r.threshold_cents), 'review', 'missing_vendor_ref', '', ''].map(csvCell).join(','));
  }
  rows.push([r.tax_year, 'REPORTABLE_TOTAL', r.reportable_vendor_count, formatDecimal(r.reportable_total_cents), formatDecimal(r.threshold_cents), 'summary', 'filing_required_total', '', ''].map(csvCell).join(','));
  res.setHeader('content-disposition', `attachment; filename="${book.entity.slug}-1099-nec-${r.tax_year}.csv"`);
  res.setHeader('x-content-type-options', 'nosniff');
  if (loaded.truncated) res.setHeader('x-export-truncated', 'true');
  return res.type('text/csv; charset=utf-8').send([header, ...rows].join('\r\n'));
}

function rejectScopeOverride(req: LedgerRequest, res: Response): boolean {
  const query = req.query && typeof req.query === 'object' ? (req.query as Record<string, unknown>) : {};
  for (const key of SCOPE_OVERRIDE_KEYS) {
    if (query[key] !== undefined && String(query[key]).trim() !== '') {
      res.status(400).json({ error: `scope parameter ${key} is not permitted; records are strictly scoped to the signed-in owner` });
      return true;
    }
  }
  return false;
}

function parseArAgingFilter(query: Record<string, unknown>): { error?: string; bucket: string; q: string; minBalanceCents: number | null } {
  const bucket = String(query.bucket ?? 'all').trim() || 'all';
  if (!reports.AR_AGING_BUCKETS.includes(bucket)) {
    return { error: `bucket must be one of: ${reports.AR_AGING_BUCKETS.join(', ')}`, bucket: 'all', q: '', minBalanceCents: null };
  }
  const rawMin = query.min_balance_cents;
  let minBalanceCents: number | null = null;
  if (rawMin !== undefined && rawMin !== null && String(rawMin).trim() !== '') {
    const text = String(rawMin).trim();
    if (!/^\d{1,12}$/.test(text) || !Number.isSafeInteger(Number(text))) {
      return { error: 'min_balance_cents must be a non-negative integer', bucket, q: '', minBalanceCents: null };
    }
    minBalanceCents = Number(text);
  }
  const q = String(query.q ?? '').trim().slice(0, 80);
  return { bucket, q, minBalanceCents };
}

async function loadArAging(
  ctx: LedgerContext,
  req: LedgerRequest,
  sub: string,
  book: any,
): Promise<{ error?: { status: number; message: string }; report?: any; truncated?: boolean }> {
  const query = req.query && typeof req.query === 'object' ? (req.query as Record<string, unknown>) : {};
  const parsed = parseArAgingFilter(query);
  if (parsed.error) return { error: { status: 400, message: parsed.error } };
  const to = DATE.test(String(query.to || '')) ? String(query.to) : today();
  const businessLine = SLUG.test(String(query.business_line || '')) ? String(query.business_line) : undefined;
  const lines = await store.exportJournalLines(ctx.pool, sub, String(req.params.id), { to, businessLine });
  const arAcc = book.accounts.find((a: any) => a.system_role === 'accounts_receivable');
  const invoices: any[] = [];
  const apps: any[] = [];
  for (const l of lines) {
    if (!arAcc || l.account_code !== arAcc.code) continue;
    const ref = l.source_ref_id || `entry-${l.entry_number}`;
    if (Number(l.debit_cents) > 0) invoices.push({ id: ref, customer_ref: l.description || ref, due_date: l.entry_date, total_cents: Number(l.debit_cents) });
    if (Number(l.credit_cents) > 0) apps.push({ invoice_id: ref, amount_cents: Number(l.credit_cents), applied_on: l.entry_date });
  }
  const base = { as_of: to, business_line: businessLine || null, ...reports.arAging(invoices, apps, to) };
  return { report: reports.filterArAging(base, parsed), truncated: Boolean(lines.truncated) };
}

async function exportArAgingRoute(
  ctx: LedgerContext,
  req: LedgerRequest,
  res: Response,
  sub: string,
  format: 'csv' | 'json',
): Promise<unknown> {
  if (rejectScopeOverride(req, res)) return;
  const book = await store.loadBook(ctx.pool, sub, String(req.params.id));
  if (!book) return res.status(404).json({ error: 'book not found' });
  const loaded = await loadArAging(ctx, req, sub, book);
  if (loaded.error) return res.status(loaded.error.status).json({ error: loaded.error.message });
  const payload = format === 'csv'
    ? reports.arAgingToCsv(loaded.report)
    : `${JSON.stringify(reports.arAgingSnapshotJson(book.entity, loaded.report, { truncated: loaded.truncated }), null, 2)}\n`;
  const mime = format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8';
  const ext = format === 'csv' ? 'csv' : 'json';
  const safeSlug = String(book.entity.slug || 'book').replace(/[^a-z0-9_-]/gi, '') || 'book';
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('content-disposition', `attachment; filename="${safeSlug}-ar-aging-${loaded.report.as_of}.${ext}"`);
  res.setHeader('x-export-count', String(loaded.report.filtered_count));
  res.setHeader('content-length', String(Buffer.byteLength(payload, 'utf8')));
  if (loaded.truncated) res.setHeader('x-export-truncated', 'true');
  res.type(mime);
  if (String(req.method || 'GET').toUpperCase() === 'HEAD') return res.status(200).end();
  return res.send(payload);
}

/** One report for one book, optionally one business line, over a window. */
async function reportRoute(ctx: LedgerContext, req: LedgerRequest, res: Response, sub: string): Promise<unknown> {
  const entityId = String(req.params.id);
  const book = await store.loadBook(ctx.pool, sub, entityId);
  if (!book) return res.status(404).json({ error: 'book not found' });
  const to = DATE.test(String(req.query.to || '')) ? String(req.query.to) : today();
  const from = DATE.test(String(req.query.from || '')) ? String(req.query.from) : `${to.slice(0, 4)}-01-01`;
  const businessLine = SLUG.test(String(req.query.business_line || '')) ? String(req.query.business_line) : undefined;
  const accounts = book.accounts.map((a: any) => ({ ...a }));
  const report = String(req.params.report);
  if (report === 'trial-balance') return res.json(reports.trialBalance(await store.balances(ctx.pool, sub, entityId, { to, businessLine }), accounts));
  if (report === 'pnl') return res.json({ from, to, business_line: businessLine || null, ...reports.profitAndLoss(await store.balances(ctx.pool, sub, entityId, { from, to, businessLine }), accounts, {}) });
  if (report === 'balance-sheet') return res.json({ as_of: to, business_line: businessLine || null, ...reports.balanceSheet(await store.balances(ctx.pool, sub, entityId, { to, businessLine }), accounts, { asOf: to }) });
  if (report === 'sales-tax') return res.json({ from, to, business_line: businessLine || null, ...reports.salesTaxCollected(await store.balances(ctx.pool, sub, entityId, { from, to, businessLine }), accounts, {}) });
  if (report === 'ar-aging') {
    if (rejectScopeOverride(req, res)) return;
    const loaded = await loadArAging(ctx, req, sub, book);
    return loaded.error ? res.status(loaded.error.status).json({ error: loaded.error.message }) : res.json({ ...loaded.report, truncated: loaded.truncated });
  }
  if (report === 'earned-budget') return res.json(await earnedBudgetReport(ctx, sub, entityId, accounts, { from, to, businessLine }, callerRole(req) === 'owner' && req.query.owner_conditions === 'true'));
  if (report === 'general-ledger') {
    const loaded = await loadGeneralLedger(ctx, req, sub, book);
    return loaded.error ? res.status(loaded.error.status).json({ error: loaded.error.message }) : res.json({ ...loaded.gl, truncated: loaded.truncated });
  }
  if (report === 'schedule-c') {
    const loaded = await loadScheduleC(ctx, req, sub, book);
    return loaded.error ? res.status(loaded.error.status).json({ error: loaded.error.message }) : res.json({ from: loaded.from, to: loaded.to, business_line: loaded.businessLine || null, ...loaded.report });
  }
  if (report === '1099-nec') {
    const loaded = await loadForm1099Nec(ctx, req, sub, book);
    return loaded.error ? res.status(loaded.error.status).json({ error: loaded.error.message }) : res.json({ ...loaded.report, truncated: loaded.truncated });
  }
  return res.status(404).json({ error: 'unknown report' });
}

async function earnedBudgetReport(
  ctx: LedgerContext,
  sub: string,
  entityId: string,
  accounts: any[],
  window: { from: string; to: string; businessLine?: string },
  ownerConditionsMet: boolean,
): Promise<unknown> {
  const rows = await store.balances(ctx.pool, sub, entityId, window);
  const pnl = reports.profitAndLoss(rows, accounts, {});
  const idOf = (role: string) => accounts.find((a: any) => a.system_role === role)?.id;
  const sumFor = (role: string, pick: (r: any) => number) => rows.filter((r: any) => r.account_id === idOf(role)).reduce((s: number, r: any) => s + pick(r), 0);
  // Collected = customer money received: payments credited to receivables plus deposits received.
  const collected = sumFor('accounts_receivable', (r) => r.credit_cents) + sumFor('customer_deposits', (r) => r.credit_cents);
  const spent = sumFor('opex_advertising', (r) => r.debit_cents - r.credit_cents);
  return reports.earnedBudget({ collectedRevenueCents: collected, netProfitCents: pnl.net_income_cents, marketingSpentCents: spent, ownerConditionsMet }, BUDGET_POLICY);
}
