import { scrubKeys } from './stripe-rail';
export const VALID_PAYMENT_PROVIDERS = ['all', 'stripe', 'square', 'paypal'] as const;
export const VALID_PAYMENT_MODES = ['all', 'live', 'test'] as const;

export type PaymentProviderFilter = (typeof VALID_PAYMENT_PROVIDERS)[number];
export type PaymentModeFilter = (typeof VALID_PAYMENT_MODES)[number];

export interface PaymentHistoryRow {
  charge_id: string;
  provider: string;
  amount_cents: number;
  currency: string;
  note: string | null;
  status: string;
  payer_url?: string | null;
  test_mode: boolean;
  created_at: string;
}

export interface PaymentHistoryFilters {
  provider: PaymentProviderFilter;
  mode: PaymentModeFilter;
  status: string;
  q: string;
}

export interface PaymentHistorySummary {
  totalCharges: number;
  matchedCharges: number;
  liveCount: number;
  testCount: number;
  liveCompletedCents: number;
  matchedAmountCents: number;
  byProvider: Record<'stripe' | 'square' | 'paypal' | 'other', number>;
}

const VALID_PROVIDER_SET = new Set<string>(VALID_PAYMENT_PROVIDERS);
const VALID_MODE_SET = new Set<string>(VALID_PAYMENT_MODES);
const ALLOWED_FILTER_KEYS = new Set(['provider', 'mode', 'status', 'q']);
const OVERRIDE_HEADERS = ['x-oshal-tenant-id', 'x-tenant-id', 'x-oshal-owner', 'x-oshal-principal-id'];
const COMPLETED_STATUS = /complet|paid|succeed|captur|settled/i;
const FORMULA_PREFIX = /^[\t\r ]*[=+\-@]|^[\t\r]/;

/** Validate provider, mode, status, and keyword query filters for payment history reads. */
export function parseHistoryFilters(
  query: Record<string, unknown> | undefined,
): { ok: true; filters: PaymentHistoryFilters } | { ok: false; error: string } {
  const rawProvider = query?.provider === undefined || query?.provider === null || query?.provider === ''
    ? 'all'
    : String(query.provider).trim().toLowerCase();
  if (!VALID_PROVIDER_SET.has(rawProvider)) {
    return { ok: false, error: `Invalid provider filter. Allowed values: ${VALID_PAYMENT_PROVIDERS.join(', ')}.` };
  }
  const rawMode = query?.mode === undefined || query?.mode === null || query?.mode === ''
    ? 'all'
    : String(query.mode).trim().toLowerCase();
  if (!VALID_MODE_SET.has(rawMode)) {
    return { ok: false, error: `Invalid mode filter. Allowed values: ${VALID_PAYMENT_MODES.join(', ')}.` };
  }
  const rawStatus = typeof query?.status === 'string' ? query.status.trim().slice(0, 40) : '';
  const status = rawStatus && rawStatus.toLowerCase() !== 'all' ? rawStatus : 'all';
  const q = typeof query?.q === 'string' ? query.q.trim().slice(0, 120) : '';
  return {
    ok: true,
    filters: {
      provider: rawProvider as PaymentProviderFilter,
      mode: rawMode as PaymentModeFilter,
      status,
      q,
    },
  };
}

/** Filter recorded payment history rows by provider, mode, status, and keyword. */
export function filterPaymentHistory(
  charges: PaymentHistoryRow[],
  filters: PaymentHistoryFilters,
): PaymentHistoryRow[] {
  const statusNeedle = filters.status === 'all' ? '' : filters.status.toLowerCase();
  const needle = filters.q.toLowerCase();
  return (Array.isArray(charges) ? charges : []).filter((row) => {
    if (filters.provider !== 'all' && String(row.provider || '').toLowerCase() !== filters.provider) return false;
    if (filters.mode === 'live' && row.test_mode) return false;
    if (filters.mode === 'test' && !row.test_mode) return false;
    if (statusNeedle && String(row.status || '').toLowerCase() !== statusNeedle) return false;
    if (!needle) return true;
    const hay = [
      row.charge_id,
      row.provider,
      row.currency,
      row.status,
      row.note || '',
      row.test_mode ? 'test' : 'live',
    ].join(' ').toLowerCase();
    return hay.includes(needle);
  });
}

/** Summarize owner payment totals across all and matched charges. */
export function summarizePaymentHistory(
  allCharges: PaymentHistoryRow[],
  filteredCharges: PaymentHistoryRow[],
): PaymentHistorySummary {
  const byProvider: PaymentHistorySummary['byProvider'] = { stripe: 0, square: 0, paypal: 0, other: 0 };
  let liveCount = 0;
  let testCount = 0;
  let liveCompletedCents = 0;
  for (const row of Array.isArray(allCharges) ? allCharges : []) {
    const provider = String(row.provider || '').toLowerCase();
    if (provider === 'stripe' || provider === 'square' || provider === 'paypal') byProvider[provider] += 1;
    else byProvider.other += 1;
    const cents = Number.isFinite(Number(row.amount_cents)) ? Number(row.amount_cents) : 0;
    if (row.test_mode) {
      testCount += 1;
    } else {
      liveCount += 1;
      if (COMPLETED_STATUS.test(String(row.status || ''))) liveCompletedCents += cents;
    }
  }
  const matchedAmountCents = (Array.isArray(filteredCharges) ? filteredCharges : []).reduce(
    (sum, r) => sum + (Number.isFinite(Number(r.amount_cents)) ? Number(r.amount_cents) : 0),
    0,
  );
  return {
    totalCharges: (allCharges || []).length,
    matchedCharges: (filteredCharges || []).length,
    liveCount,
    testCount,
    liveCompletedCents,
    matchedAmountCents,
    byProvider,
  };
}

/** RFC-4180 CSV encoder neutralizing spreadsheet formula prefixes. */
export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Serialize filtered payment history rows to formula-safe RFC-4180 CSV. */
export function paymentHistoryToCsv(charges: PaymentHistoryRow[]): string {
  const header = [
    'Charge ID',
    'Provider',
    'Mode',
    'Amount (Cents)',
    'Amount',
    'Currency',
    'Status',
    'Note',
    'Recorded At',
  ].join(',');
  const lines = (Array.isArray(charges) ? charges : []).map((row) => {
    const cents = Number.isFinite(Number(row.amount_cents)) ? Number(row.amount_cents) : 0;
    return [
      csvCell(row.charge_id),
      csvCell(row.provider),
      csvCell(row.test_mode ? 'test' : 'live'),
      csvCell(cents),
      csvCell((cents / 100).toFixed(2)),
      csvCell(String(row.currency || 'USD').toUpperCase()),
      csvCell(row.status),
      csvCell(row.note || ''),
      csvCell(row.created_at || ''),
    ].join(',');
  });
  return [header, ...lines].join('\r\n') + '\r\n';
}

/** Reject client-supplied caller identity override headers on read-only export routes. */
function hasOverrideHeader(req: any): boolean {
  const headers = (req && req.headers) || {};
  return OVERRIDE_HEADERS.some((k) => headers[k] !== undefined && String(headers[k]).trim() !== '');
}

/** Validate payment history filters strictly, rejecting unexpected query parameters. */
export function parseStrictHistoryFilters(
  query: Record<string, unknown> | undefined,
): { ok: true; filters: PaymentHistoryFilters } | { ok: false; error: string } {
  for (const key of Object.keys(query || {})) {
    if (!ALLOWED_FILTER_KEYS.has(key)) {
      return { ok: false, error: `Unsupported query parameter: ${key}.` };
    }
  }
  return parseHistoryFilters(query);
}

/** Scrub Stripe keys, bearer values, card nonces, and raw card-number runs from exported notes. */
export function scrubPaymentNote(value: unknown): string {
  if (value === null || value === undefined) return '';
  return scrubKeys(String(value))
    .replace(/\bcnon:[A-Za-z0-9_-]+\b/gi, '[card-nonce]')
    .replace(/\b(?:\d[ -]?){13,19}\b/g, '[redacted-card]');
}

/** Build a strictly allowlisted, credential-free JSON export of owner payment history. */
export function buildPaymentHistoryJson(
  allCharges: PaymentHistoryRow[],
  filteredCharges: PaymentHistoryRow[],
  filters: PaymentHistoryFilters,
  exportedAt?: string,
) {
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    filters,
    summary: summarizePaymentHistory(allCharges, filteredCharges),
    charges: (Array.isArray(filteredCharges) ? filteredCharges : []).map((row) => {
      const cents = Number.isFinite(Number(row.amount_cents)) ? Number(row.amount_cents) : 0;
      return {
        chargeId: String(row.charge_id || ''),
        provider: String(row.provider || ''),
        mode: row.test_mode ? 'test' : 'live',
        amountCents: cents,
        amountFormatted: (cents / 100).toFixed(2),
        currency: String(row.currency || 'USD').toUpperCase(),
        status: String(row.status || ''),
        note: row.note ? scrubPaymentNote(row.note) : null,
        createdAt: row.created_at ? String(row.created_at) : null,
      };
    }),
  };
}

const OWNER_HISTORY_SQL = `SELECT charge_id, provider, amount_cents, currency, note, status, payer_url, test_mode, created_at
  FROM oshal_merchant_payments WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 200`;

function registerHistoryJsonExportRoute(
  router: { get: (path: string, handler: (req: any, res: any) => Promise<void>) => void },
  ctx: { pool: { query: (sql: string, params: unknown[]) => Promise<{ rows: PaymentHistoryRow[] }> } },
  deps: { callerSub: (req: any) => string | null; ensurePaymentsSchema: (pool: any) => Promise<void> },
): void {
  router.get('/history/export.json', async (req: any, res: any) => {
    const sub = deps.callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (hasOverrideHeader(req)) { res.status(400).json({ error: 'caller_override_refused' }); return; }
    const parsed = parseStrictHistoryFilters(req.query);
    if (!parsed.ok) { res.status(400).json({ error: 'invalid_history_filter', message: parsed.error }); return; }
    try {
      await deps.ensurePaymentsSchema(ctx.pool);
      const allCharges = (await ctx.pool.query(OWNER_HISTORY_SQL, [sub])).rows;
      const charges = filterPaymentHistory(allCharges, parsed.filters);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="payments-history.json"');
      res.status(200).send(`${JSON.stringify(buildPaymentHistoryJson(allCharges, charges, parsed.filters), null, 2)}\n`);
    } catch {
      res.status(500).json({ error: 'history_export_unavailable' });
    }
  });
}

type HistoryRouter = { get: (path: string, handler: (req: any, res: any) => Promise<void>) => void };
type HistoryCtx = { pool: { query: (sql: string, params: unknown[]) => Promise<{ rows: PaymentHistoryRow[] }> } };
type HistoryDeps = { callerSub: (req: any) => string | null; ensurePaymentsSchema: (pool: any) => Promise<void> };

function registerHistorySummaryRoute(router: HistoryRouter, ctx: HistoryCtx, deps: HistoryDeps): void {
  router.get('/history/summary', async (req: any, res: any) => {
    const sub = deps.callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    res.setHeader('Cache-Control', 'no-store');
    const parsed = parseHistoryFilters(req.query);
    if (!parsed.ok) { res.status(400).json({ error: 'invalid_history_filter', message: parsed.error }); return; }
    try {
      await deps.ensurePaymentsSchema(ctx.pool);
      const allCharges = (await ctx.pool.query(OWNER_HISTORY_SQL, [sub])).rows;
      const charges = filterPaymentHistory(allCharges, parsed.filters);
      res.json({ charges, summary: summarizePaymentHistory(allCharges, charges), filters: parsed.filters });
    } catch {
      res.status(500).json({ error: 'history_summary_unavailable' });
    }
  });
}

function registerHistoryCsvExportRoute(router: HistoryRouter, ctx: HistoryCtx, deps: HistoryDeps): void {
  router.get('/history/export.csv', async (req: any, res: any) => {
    const sub = deps.callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const parsed = parseHistoryFilters(req.query);
    if (!parsed.ok) { res.status(400).json({ error: 'invalid_history_filter', message: parsed.error }); return; }
    try {
      await deps.ensurePaymentsSchema(ctx.pool);
      const allCharges = (await ctx.pool.query(OWNER_HISTORY_SQL, [sub])).rows;
      const charges = filterPaymentHistory(allCharges, parsed.filters);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="payments-history.csv"');
      res.status(200).send(paymentHistoryToCsv(charges));
    } catch {
      res.status(500).json({ error: 'history_export_unavailable' });
    }
  });
}

/** Mount read-only GET /history/summary, /history/export.csv, and /history/export.json on /api/payments. */
export function registerPaymentHistoryExportRoutes(router: HistoryRouter, ctx: HistoryCtx, deps: HistoryDeps): void {
  registerHistorySummaryRoute(router, ctx, deps);
  registerHistoryCsvExportRoute(router, ctx, deps);
  registerHistoryJsonExportRoute(router, ctx, deps);
}
