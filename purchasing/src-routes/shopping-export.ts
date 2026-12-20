
import type { Request, Response, Router, RequestHandler } from 'express';
import type { Pool } from 'pg';
import { cartTotalCents, formatCents, lineQuantity, toCents } from './cart-totals';
import { findScopeSpoofKey } from './price-watch-export';

export interface ShoppingBudgetSummary {
  month: string;
  monthlyBudgetCents: number | null;
  pendingPricedCents: number;
  pendingCount: number;
  doneCount: number;
  unpricedLines: number;
  monthHandoffCents: number;
  monthHandoffCount: number;
  remainingAfterPendingCents: number | null;
  status: 'no_budget' | 'within_budget' | 'over_budget';
  note: string;
}

export interface HistorySummaryRow {
  orderRef: string;
  retailer: string;
  itemCount: number;
  totalCents: number;
  totalFormatted: string;
  handoffUrl: string | null;
  createdAt: string;
}

/** Escape one CSV cell and neutralize spreadsheet formula prefixes (=, +, -, @, tab, CR). */
export function csvCell(value: unknown): string {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Parse a stored history items JSON/array safely without throwing on malformed payloads. */
function parseHistoryItems(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Normalize raw shop_purchase_history rows into deterministic integer-cent summaries. */
export function normalizeHistoryRows(rows: readonly any[]): HistorySummaryRow[] {
  return (rows || []).map((r) => {
    const totalCents = toCents(r?.total) ?? 0;
    return {
      orderRef: String(r?.order_ref || ''),
      retailer: String(r?.retailer || 'walmart'),
      itemCount: parseHistoryItems(r?.items).length,
      totalCents,
      totalFormatted: formatCents(totalCents),
      handoffUrl: r?.handoff_url ? String(r.handoff_url) : null,
      createdAt: r?.created_at ? String(r.created_at) : '',
    };
  });
}

/**
 * Compute integer-cent monthly budget status against current pending list items and tracked
 * store handoffs. Never fabricates a budget when unset and labels handoffs honestly.
 */
export function computeBudgetSummary(input: {
  items: readonly any[];
  profile: any;
  historyRows: readonly any[];
  monthPrefix?: string;
}): ShoppingBudgetSummary {
  const month = input.monthPrefix || new Date().toISOString().slice(0, 7);
  const allItems = (input.items || []).filter((i) => i && i.status !== 'removed');
  const pending = allItems.filter((i) => !i.status || i.status === 'pending');
  const done = allItems.filter((i) => i.status === 'done');
  const { totalCents: pendingPricedCents, unpricedLines } = cartTotalCents(pending);
  const budgetRaw = input.profile?.budget_monthly;
  const monthlyBudgetCents = budgetRaw !== null && budgetRaw !== undefined && Number(budgetRaw) > 0
    ? toCents(budgetRaw) : null;
  const history = normalizeHistoryRows(input.historyRows || []);
  const monthRows = history.filter((h) => !h.createdAt || h.createdAt.slice(0, 7) === month);
  const monthHandoffCents = monthRows.reduce((sum, h) => sum + h.totalCents, 0);
  const remainingAfterPendingCents = monthlyBudgetCents === null
    ? null : monthlyBudgetCents - monthHandoffCents - pendingPricedCents;
  const status = remainingAfterPendingCents === null
    ? 'no_budget' : (remainingAfterPendingCents >= 0 ? 'within_budget' : 'over_budget');
  return {
    month, monthlyBudgetCents, pendingPricedCents, pendingCount: pending.length,
    doneCount: done.length, unpricedLines, monthHandoffCents, monthHandoffCount: monthRows.length,
    remainingAfterPendingCents, status,
    note: 'Tracked handoffs only — not confirmed store purchases or card charges.',
  };
}

/** Build a formula-safe RFC-4180 CSV export of shopping list items. */
export function listItemsToCsv(items: readonly any[]): string {
  const header = 'title,quantity,status,unit_price,line_total,retailer,product_id,reason,created_at';
  const rows = (items || []).map((i) => {
    const qty = lineQuantity(i?.quantity);
    const unit = toCents(i?.unit_price);
    const unitStr = unit === null ? '' : formatCents(unit);
    const totalStr = unit === null ? '' : formatCents(unit * qty);
    return [
      csvCell(i?.title || ''), String(qty), csvCell(i?.status || 'pending'),
      unitStr, totalStr, csvCell(i?.retailer || 'walmart'),
      csvCell(i?.product_id || ''), csvCell(i?.reason || ''), csvCell(i?.created_at || ''),
    ].join(',');
  });
  return [header, ...rows].join('\r\n');
}

/** Build a formula-safe RFC-4180 CSV export of tracked order handoff history. */
export function handoffHistoryToCsv(rows: readonly any[]): string {
  const header = 'order_ref,retailer,item_count,total,handoff_url,created_at';
  const lines = normalizeHistoryRows(rows).map((h) => [
    csvCell(h.orderRef), csvCell(h.retailer), String(h.itemCount),
    h.totalFormatted, csvCell(h.handoffUrl || ''), csvCell(h.createdAt),
  ].join(','));
  return [header, ...lines].join('\r\n');
}

async function readActiveListItems(pool: Pool, sub: string, findDefaultList: (p: Pool, s: string) => Promise<string | null>): Promise<any[]> {
  const listId = await findDefaultList(pool, sub);
  if (!listId) return [];
  const res = await pool.query(
    `SELECT * FROM shop_list_items WHERE list_id = $1 AND user_sub = $2 AND status != 'removed' ORDER BY created_at`,
    [listId, sub],
  );
  return res.rows || [];
}

async function readPurchaseHistory(pool: Pool, sub: string): Promise<any[]> {
  const res = await pool.query(
    `SELECT order_ref, retailer, items, total, handoff_url, created_at FROM shop_purchase_history WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 25`,
    [sub],
  );
  return res.rows || [];
}

/** Build a credential-free JSON snapshot combining active list items, budget summary, and handoff history. */
export function buildShoppingSnapshot(input: {
  items: readonly any[];
  summary: ShoppingBudgetSummary;
  history: readonly HistorySummaryRow[];
  exportedAt?: string;
}): Record<string, unknown> {
  const items = (input.items || []).map((i) => {
    const qty = lineQuantity(i?.quantity);
    const unitCents = toCents(i?.unit_price);
    return {
      title: String(i?.title || ''),
      quantity: qty,
      status: String(i?.status || 'pending'),
      unitPriceCents: unitCents,
      lineTotalCents: unitCents === null ? null : unitCents * qty,
      retailer: String(i?.retailer || 'walmart'),
      productId: i?.product_id ? String(i.product_id) : null,
      reason: i?.reason ? String(i.reason) : null,
      createdAt: i?.created_at ? String(i.created_at) : null,
    };
  });
  return {
    format: 'shopping-snapshot-v1',
    exportedAt: input.exportedAt || new Date().toISOString(),
    budget: input.summary,
    items,
    history: [...input.history],
  };
}

function setExportHeaders(res: Response, contentType: string, filename: string, body: string): void {
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('content-disposition', `attachment; filename="${filename}"`);
  res.setHeader('content-length', String(Buffer.byteLength(body, 'utf8')));
  if (typeof res.type === 'function') res.type(contentType);
  else res.setHeader('content-type', contentType);
}

function sendExportBody(req: Request, res: Response, forceHead: boolean, body: string): void {
  if (forceHead || req.method === 'HEAD') {
    if (typeof res.end === 'function') { res.status(200).end(); return; }
    res.status(200).send('');
    return;
  }
  res.status(200).send(body);
}

type ShopperWrap = (fn: (req: Request, res: Response, sub: string) => Promise<void>) => RequestHandler;

function makeListCsvHandler(
  pool: Pool, shopper: ShopperWrap, findDefaultList: (p: Pool, s: string) => Promise<string | null>, forceHead: boolean,
): RequestHandler {
  return shopper(async (req, res, sub) => {
    if (findScopeSpoofKey(req.query as Record<string, unknown>)) { res.status(400).json({ error: 'scope_override_forbidden' }); return; }
    const rawStatus = String(req.query.status || 'all');
    if (!['all', 'pending', 'done'].includes(rawStatus)) { res.status(400).json({ error: 'status must be all, pending, or done' }); return; }
    const items = await readActiveListItems(pool, sub, findDefaultList);
    const scoped = rawStatus === 'all' ? items : items.filter((i) => (i.status || 'pending') === rawStatus);
    const body = listItemsToCsv(scoped);
    setExportHeaders(res, 'text/csv; charset=utf-8', 'shopping-list.csv', body);
    sendExportBody(req, res, forceHead, body);
  });
}

function makeHistoryCsvHandler(pool: Pool, shopper: ShopperWrap, forceHead: boolean): RequestHandler {
  return shopper(async (req, res, sub) => {
    if (findScopeSpoofKey(req.query as Record<string, unknown>)) { res.status(400).json({ error: 'scope_override_forbidden' }); return; }
    const body = handoffHistoryToCsv(await readPurchaseHistory(pool, sub));
    setExportHeaders(res, 'text/csv; charset=utf-8', 'shopping-handoffs.csv', body);
    sendExportBody(req, res, forceHead, body);
  });
}

function makeSnapshotJsonHandler(
  pool: Pool, shopper: ShopperWrap, findDefaultList: (p: Pool, s: string) => Promise<string | null>,
  loadProfile: (p: Pool, s: string) => Promise<any>, forceHead: boolean,
): RequestHandler {
  return shopper(async (req, res, sub) => {
    if (findScopeSpoofKey(req.query as Record<string, unknown>)) { res.status(400).json({ error: 'scope_override_forbidden' }); return; }
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : undefined;
    const [items, profile, historyRows] = await Promise.all([
      readActiveListItems(pool, sub, findDefaultList), loadProfile(pool, sub), readPurchaseHistory(pool, sub),
    ]);
    const summary = computeBudgetSummary({ items, profile, historyRows, monthPrefix: month });
    const body = JSON.stringify(buildShoppingSnapshot({ items, summary, history: normalizeHistoryRows(historyRows) }), null, 2);
    setExportHeaders(res, 'application/json; charset=utf-8', 'shopping-snapshot.json', body);
    sendExportBody(req, res, forceHead, body);
  });
}

/** Mount read-only budget summary, handoff history, and CSV/JSON export endpoints onto the purchasing router. */
export function registerShoppingExportRoutes(
  router: Router,
  pool: Pool,
  shopper: ShopperWrap,
  findDefaultList: (p: Pool, s: string) => Promise<string | null>,
  loadProfile: (p: Pool, s: string) => Promise<any>,
): void {
  router.get('/budget', shopper(async (req, res, sub) => {
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    if (findScopeSpoofKey(req.query as Record<string, unknown>)) { res.status(400).json({ error: 'scope_override_forbidden' }); return; }
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : undefined;
    const [items, profile, historyRows] = await Promise.all([
      readActiveListItems(pool, sub, findDefaultList), loadProfile(pool, sub), readPurchaseHistory(pool, sub),
    ]);
    const summary = computeBudgetSummary({ items, profile, historyRows, monthPrefix: month });
    res.json({ ...summary, history: normalizeHistoryRows(historyRows) });
  }));
  if (typeof (router as any).head === 'function') {
    router.head('/export/list.csv', makeListCsvHandler(pool, shopper, findDefaultList, true));
    router.head('/export/history.csv', makeHistoryCsvHandler(pool, shopper, true));
    router.head('/export/snapshot.json', makeSnapshotJsonHandler(pool, shopper, findDefaultList, loadProfile, true));
  }
  router.get('/export/list.csv', makeListCsvHandler(pool, shopper, findDefaultList, false));
  router.get('/export/history.csv', makeHistoryCsvHandler(pool, shopper, false));
  router.get('/export/snapshot.json', makeSnapshotJsonHandler(pool, shopper, findDefaultList, loadProfile, false));
}
