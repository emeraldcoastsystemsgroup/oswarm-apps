/**
 * Finance — Plaid client + aggregate builder (the cheap, deterministic data-access half).
 *
 * ADR-036 split: this module is the raw I/O the controller caches. It talks to Plaid
 * (https://<env>.plaid.com) with the OSHAL Plaid app credentials + a per-user, per-item
 * `access_token`, and folds the raw read into a compact `FinanceAggregate`. The REASONING
 * over that aggregate (the finance brief) always runs on the accountable finance-analyst
 * bot — never here. v1 is READ-ONLY aggregation: balances, holdings, transactions. No trade
 * execution, no crypto.
 *
 * Plaid does NOT use a redirect OAuth handshake, so it is intentionally NOT a generic
 * connectors-routes provider — connections are made through Plaid Link (or, for local
 * testing, the Sandbox public_token path) and stored in finance-owned tables.
 *
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * DATE/TIME           | AUTHOR                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 2026-06-17 23:55:00 | roger.murphy@emeraldcoastsystemsgroup.com | Initial — Plaid request helper (env-selectable sandbox/production), link-token + public_token exchange + sandbox-item helpers, and fetchFinanceAggregate (balances + investment holdings + transactions → compact net-worth/holdings/spend aggregate). Read-only; per-product try/catch so one unready product never fails the whole sync.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | T8: createLinkToken retries without PLAID_REDIRECT_URI when Plaid answers INVALID_FIELD (the return address is not registered yet), the same fallback the kernel adapter has, so Link still opens with Plaid's pop-up OAuth. removeItem answers whether Plaid was told ({providerDisconnected}); ITEM_NOT_FOUND counts as disconnected (nothing left at Plaid), INVALID_ACCESS_TOKEN no longer does: after a PLAID_ENV change the item stays live and billable, so it throws with the reconnect-or-dashboard message and the caller keeps the row.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Same Plaid contract as the native kernel adapter: Link asks for transactions with investments optional (banks without brokerage products are listed), sends PLAID_REDIRECT_URI for OAuth banks when set, balances come from /accounts/get, transactions page up to 2000 in the window, and removeItem disconnects an item at Plaid (an already-gone item counts as removed).
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Preserve unreported balances as null and mark unreadable balance inventory incomplete so unknown or partial totals never become zero.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Preserve bounded provider-window transaction coverage and withhold complete-window rollups when pages or reported counts are partial or unknown.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Require bounded case-sensitive provider transaction identities before declaring a reported window complete; retain available duplicate or invalid rows without aggregation.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | 1.8.4: propagate ITEM_LOGIN_REQUIRED and INVALID_ACCESS_TOKEN from balance, holding and transaction reads as reauthenticationRequired errors naming the institution instead of folding expired logins into partial or empty snapshots.
 *
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Replace person-facing OSHAL product references with Open Swarm / plain app names (BRAND-4).
 * @module finance-plaid
 */

import { finiteAmount, roundAmount, sumAmounts } from './finance-values';

const PLAID_ENV = process.env.PLAID_ENV || 'sandbox';
const PLAID_BASE = `https://${PLAID_ENV}.plaid.com`;
/** Default Sandbox institution for the demo-connect path (First Platypus Bank). */
const SANDBOX_INSTITUTION = process.env.PLAID_SANDBOX_INSTITUTION || 'ins_109508';

/** An error from the Plaid API, carrying its machine-readable error_code. */
export interface PlaidError extends Error {
  plaidCode?: string;
  status?: number;
  reauthenticationRequired?: boolean;
  institution?: string;
}

/** A single bank/brokerage account in the compact aggregate. */
export interface FinanceAccount {
  name: string;
  type: string;
  subtype: string | null;
  mask: string | null;
  balance: number | null;
  currency: string;
  institution: string;
}

/** A single investment holding in the compact aggregate. */
export interface FinanceHolding {
  name: string;
  ticker: string | null;
  type: string | null;
  quantity: number;
  value: number;
  costBasis: number | null;
  institution: string;
  accountName: string;
}

/** Provider-reported transaction-window coverage, independently of bank-history completeness. */
export interface FinanceTransactionInstitutionCoverage {
  institution: string;
  state: 'complete' | 'partial' | 'unknown';
  returned: number;
  total: number | null;
  pages: number;
  reason: TransactionCoverageReason;
}

/** Combined evidence across every institution included in this aggregate. */
export interface FinanceTransactionCoverage {
  state: 'complete' | 'partial' | 'unknown';
  returned: number;
  total: number | null;
  institutions: FinanceTransactionInstitutionCoverage[];
}

type TransactionCoverageReason = 'page_limit' | 'unknown_total' | 'total_changed' | 'invalid_total'
  | 'invalid_page' | 'short_page' | 'unavailable' | 'invalid_metadata'
  | 'invalid_transaction_id' | 'duplicate_transaction' | null;
type FinanceTransaction = { date: string; name: string; amount: number; category: string };
interface TransactionAccumulator {
  txns: FinanceTransaction[];
  notes: string[];
  transactionCoverage: FinanceTransactionInstitutionCoverage[];
}
interface AggregateAccumulator extends TransactionAccumulator {
  accounts: FinanceAccount[];
  holdings: FinanceHolding[];
  balancesComplete: boolean;
}
interface TransactionWindow { rows: PlaidApiTxn[]; total: number | null; pages: number; reason: TransactionCoverageReason; }

/** The compact, bot-ready view of a user's finances (read-only aggregation). */
export interface FinanceAggregate {
  generatedAt: string;
  sourceEnvironment?: string;
  currency: string;
  netWorth: { assets: number | null; liabilities: number | null; net: number | null };
  balancesComplete?: boolean;
  transactionsComplete?: boolean;
  transactionCoverage?: FinanceTransactionCoverage;
  accounts: FinanceAccount[];
  holdings: FinanceHolding[];
  topSpending: Array<{ category: string; total: number; count: number }>;
  spendByMonth: Array<{ month: string; spend: number; income: number }>;
  recentTransactions: Array<{ date: string; name: string; amount: number; category: string }>;
  transactionWindowDays: number;
  notes: string[];
}

/** The OSHAL Plaid app credentials (client_id + secret) from the environment. */
function plaidCreds(): { client_id: string; secret: string } {
  return { client_id: process.env.PLAID_CLIENT_ID || '', secret: process.env.PLAID_SECRET || '' };
}

/** True when both Plaid credentials are configured (else the surface shows a setup note). */
export function plaidConfigured(): boolean {
  const c = plaidCreds();
  return Boolean(c.client_id && c.secret);
}

/** The active Plaid environment label (sandbox/development/production), for the surface. */
export function plaidEnv(): string {
  return PLAID_ENV;
}

/**
 * @description Low-level Plaid POST. Injects the app credentials, throws a `PlaidError`
 * carrying `plaidCode` on a non-2xx so callers can branch on product-not-ready, etc.
 * @param pathname - The Plaid API path (e.g. '/accounts/balance/get').
 * @param body - The request body (credentials are merged in).
 * @returns The parsed JSON response.
 */
export async function plaidRequest<T = Record<string, unknown>>(pathname: string, body: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${PLAID_BASE}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...plaidCreds(), ...body }),
  });
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) {
    const err = new Error(String(j.error_message || `plaid ${pathname} ${r.status}`)) as PlaidError;
    err.plaidCode = j.error_code ? String(j.error_code) : undefined;
    err.status = r.status;
    throw err;
  }
  return j as T;
}

/**
 * @description Create a Plaid Link token for the surface's Link widget. Scopes to the
 * caller via `client_user_id` so Link is tied to the signed-in user.
 * @param userSub - The caller's OIDC sub (Plaid client_user_id).
 * @returns The short-lived link_token the browser hands to Plaid.create({token}).
 */
export async function createLinkToken(userSub: string): Promise<string> {
  const body: Record<string, unknown> = {
    user: { client_user_id: userSub },
    client_name: 'Open Swarm Finance',
    products: ['transactions'],
    optional_products: ['investments'],
    country_codes: ['US'],
    language: 'en',
  };
  if (process.env.PLAID_REDIRECT_URI) {
    try {
      return (await plaidRequest<{ link_token: string }>('/link/token/create', { ...body, redirect_uri: process.env.PLAID_REDIRECT_URI })).link_token;
    } catch (err) {
      // The return address is not registered in the Plaid dashboard yet: Link still opens, and OAuth
      // banks use Plaid's pop-up window instead of a redirect (the kernel adapter falls back the same way).
      if ((err as PlaidError).plaidCode !== 'INVALID_FIELD') throw err;
    }
  }
  return (await plaidRequest<{ link_token: string }>('/link/token/create', body)).link_token;
}

/** A linked Plaid Item (one institution login) ready to store. */
export interface ExchangedItem {
  accessToken: string;
  itemId: string;
  institution: string;
}

/**
 * @description Exchange a Link `public_token` for a long-lived `access_token` + item id,
 * and resolve the institution's display name for labeling.
 * @param publicToken - The public_token Plaid Link returned to the browser.
 * @returns The access token, item id, and a human institution label.
 */
export async function exchangePublicToken(publicToken: string): Promise<ExchangedItem> {
  const ex = await plaidRequest<{ access_token: string; item_id: string }>(
    '/item/public_token/exchange', { public_token: publicToken });
  const institution = await resolveInstitution(ex.access_token);
  return { accessToken: ex.access_token, itemId: ex.item_id, institution };
}

/**
 * @description Sandbox-only: mint a public_token for a test institution and exchange it,
 * so the whole flow is testable from localhost without the Link JS widget or real bank
 * credentials. Refuses to run outside the sandbox environment.
 * @param institutionId - The Sandbox institution id (defaults to First Platypus Bank).
 * @returns The exchanged item, ready to store for the caller.
 */
export async function createSandboxItem(institutionId?: string): Promise<ExchangedItem> {
  if (PLAID_ENV !== 'sandbox') throw new Error('sandbox item creation is only allowed when PLAID_ENV=sandbox');
  const pt = await plaidRequest<{ public_token: string }>('/sandbox/public_token/create', {
    institution_id: institutionId || SANDBOX_INSTITUTION,
    initial_products: ['transactions', 'investments'],
  });
  return exchangePublicToken(pt.public_token);
}

/**
 * @description Disconnect an item at Plaid so it stops sharing data and being billed. An item
 * Plaid no longer knows is already disconnected.
 * @param accessToken - The item's Plaid access token.
 * @returns Whether Plaid was told (ITEM_NOT_FOUND counts: nothing is left at Plaid); throws a PlaidError when
 * Plaid refuses, including INVALID_ACCESS_TOKEN, after which the item may still be live and billed.
 */
export async function removeItem(accessToken: string): Promise<{ providerDisconnected: boolean; reason?: string }> {
  try {
    await plaidRequest('/item/remove', { access_token: accessToken });
    return { providerDisconnected: true };
  } catch (err) {
    const code = (err as PlaidError).plaidCode;
    if (code === 'ITEM_NOT_FOUND') return { providerDisconnected: true, reason: code };
    if (code === 'INVALID_ACCESS_TOKEN') {
      const refusal: PlaidError = new Error("Plaid no longer accepts this connection's credential (often after a PLAID_ENV change), so the item may still be live and billed. Reconnect the bank, or remove the item in the Plaid dashboard; the connection stays listed here until then.");
      refusal.plaidCode = code; refusal.status = (err as PlaidError).status;
      throw refusal;
    }
    throw err;
  }
}

/** Resolve an item's institution display name; falls back to a generic label. */
async function resolveInstitution(accessToken: string): Promise<string> {
  try {
    const item = await plaidRequest<{ item: { institution_id?: string } }>('/item/get', { access_token: accessToken });
    const id = item.item?.institution_id;
    if (!id) return 'Linked institution';
    const inst = await plaidRequest<{ institution: { name?: string } }>('/institutions/get_by_id', {
      institution_id: id, country_codes: ['US'],
    });
    return inst.institution?.name || 'Linked institution';
  } catch {
    return 'Linked institution';
  }
}

/* ─── aggregate builder ─────────────────────────────────────────────────────── */

/** Plaid balances treats credit/loan balances as amounts owed → liabilities. */
const LIABILITY_TYPES = new Set(['credit', 'loan']);

/**
 * @description Pull balances + investment holdings + transactions for ONE item and fold
 * them into the running aggregate. Each product is wrapped so an unready/again-later product
 * (common right after a sandbox link) degrades to a note instead of failing the whole sync.
 * @param accessToken - The item's Plaid access token.
 * @param institution - The item's institution label.
 * @param windowDays - How many days of transactions to request.
 * @param acc - The aggregate accumulators being built up across items.
 */
async function foldItem(
  accessToken: string,
  institution: string,
  windowDays: number,
  acc: AggregateAccumulator,
): Promise<void> {
  await foldBalances(accessToken, institution, acc);
  await foldHoldings(accessToken, institution, acc);
  await foldTransactions(accessToken, institution, windowDays, acc);
}

/** True when Plaid rejected the item's login or access token so the person must reconnect it. */
function isPlaidReconnectError(err: unknown): err is PlaidError {
  const e = err as PlaidError | null | undefined;
  return Boolean(e && (e.reauthenticationRequired === true || e.plaidCode === 'ITEM_LOGIN_REQUIRED' || e.plaidCode === 'INVALID_ACCESS_TOKEN'));
}

/** Add an item's account balances to the aggregate. */
async function foldBalances(accessToken: string, institution: string, acc: { accounts: FinanceAccount[]; notes: string[]; balancesComplete: boolean }): Promise<void> {
  try {
    const bal = await plaidRequest<{ accounts: PlaidApiAccount[] }>('/accounts/get', { access_token: accessToken });
    if (!Array.isArray(bal.accounts)) throw new Error('Account balances were not reported');
    for (const a of bal.accounts || []) {
      acc.accounts.push({
        name: a.name || a.official_name || 'Account',
        type: a.type || 'other', subtype: a.subtype || null, mask: a.mask || null,
        balance: finiteAmount(a.balances?.current ?? a.balances?.available),
        currency: a.balances?.iso_currency_code || 'USD', institution,
      });
    }
  } catch (err) {
    if (isPlaidReconnectError(err)) { err.reauthenticationRequired = true; err.institution = institution; throw err; }
    acc.balancesComplete = false;
    acc.notes.push(`balances unavailable for ${institution} (${(err as PlaidError).plaidCode || 'error'})`);
  }
}

/** Add an item's investment holdings to the aggregate. */
async function foldHoldings(accessToken: string, institution: string, acc: { holdings: FinanceHolding[]; notes: string[] }): Promise<void> {
  try {
    const inv = await plaidRequest<{ holdings: PlaidApiHolding[]; securities: PlaidApiSecurity[]; accounts: PlaidApiAccount[] }>(
      '/investments/holdings/get', { access_token: accessToken });
    const secById = new Map((inv.securities || []).map((s) => [s.security_id, s]));
    const acctById = new Map((inv.accounts || []).map((a) => [a.account_id, a]));
    for (const h of inv.holdings || []) {
      const sec = secById.get(h.security_id);
      const acct = acctById.get(h.account_id);
      const qty = Number(h.quantity || 0);
      acc.holdings.push({
        name: sec?.name || sec?.ticker_symbol || 'Holding', ticker: sec?.ticker_symbol || null,
        type: sec?.type || null, quantity: qty,
        value: Number(h.institution_value ?? qty * Number(sec?.close_price || 0)),
        costBasis: h.cost_basis != null ? Number(h.cost_basis) : null,
        institution, accountName: acct?.name || 'Investment',
      });
    }
  } catch (err) {
    if (isPlaidReconnectError(err)) { err.reauthenticationRequired = true; err.institution = institution; throw err; }
    const code = (err as PlaidError).plaidCode;
    if (code !== 'PRODUCTS_NOT_SUPPORTED' && code !== 'NO_INVESTMENT_ACCOUNTS') {
      acc.notes.push(`holdings unavailable for ${institution} (${code || 'error'})`);
    }
  }
}

/** Add available rows and independently reported coverage without inventing full-window totals. */
async function foldTransactions(
  accessToken: string, institution: string, windowDays: number, acc: TransactionAccumulator,
): Promise<void> {
  const end = new Date();
  const start = new Date(end.getTime() - windowDays * 86_400_000);
  const fmt = (d: Date): string => d.toISOString().slice(0, 10);
  try {
    const window = await readTransactionWindow(accessToken, fmt(start), fmt(end));
    recordTransactionCoverage(acc, institution, window);
    for (const t of window.rows) {
      acc.txns.push({
        date: t.date || '', name: t.merchant_name || t.name || 'Transaction',
        amount: Number(t.amount || 0),
        category: t.personal_finance_category?.primary || (t.category && t.category[0]) || 'Other',
      });
    }
  } catch (err) {
    if (isPlaidReconnectError(err)) { err.reauthenticationRequired = true; err.institution = institution; throw err; }
    acc.transactionCoverage.push({ institution: institution.slice(0, 200), state: 'unknown', returned: 0,
      total: null, pages: 0, reason: 'unavailable' });
    acc.notes.push(`transactions not ready for ${institution} (${(err as PlaidError).plaidCode || 'error'}) — try syncing again shortly`);
  }
}

/** Keep the existing four-page read budget and require consistent reported counts. */
async function readTransactionWindow(accessToken: string, start: string, end: string): Promise<TransactionWindow> {
  const window: TransactionWindow = { rows: [], total: null, pages: 0, reason: 'page_limit' };
  const identities = new Set<string>();
  for (let page = 0; page < 4; page++) {
    const response = await plaidRequest<{ transactions?: unknown; total_transactions?: unknown }>('/transactions/get', {
      access_token: accessToken, start_date: start, end_date: end, options: { count: 500, offset: window.rows.length },
    });
    window.pages++;
    const batch = response.transactions;
    if (!Array.isArray(batch) || batch.length > 500
      || !batch.every(row => row && typeof row === 'object' && !Array.isArray(row))) {
      window.reason = 'invalid_page';
      break;
    }
    window.rows.push(...batch as PlaidApiTxn[]);
    const reported = transactionTotal(response.total_transactions, window.total, window.rows.length);
    window.total = reported.total;
    if (reported.reason !== null) {
      window.reason = reported.reason;
      break;
    }
    const identityFailure = transactionIdentity(batch as PlaidApiTxn[], identities);
    if (identityFailure !== null) {
      window.reason = identityFailure;
      break;
    }
    if (window.total === window.rows.length) {
      window.reason = null;
      break;
    }
    if (batch.length < 500) {
      window.reason = 'short_page';
      break;
    }
  }
  return window;
}

/** Missing, inconsistent or impossible provider totals cannot attest complete coverage. */
function transactionTotal(value: unknown, previous: number | null, returned: number): { total: number | null; reason: TransactionCoverageReason } {
  if (!Number.isSafeInteger(value) || (value as number) < 0) return { total: null, reason: 'unknown_total' };
  const total = value as number;
  if (previous !== null && previous !== total) return { total: null, reason: 'total_changed' };
  if (total < returned) return { total: null, reason: 'invalid_total' };
  return { total, reason: null };
}

/** An opaque provider identity is case-sensitive and never normalized or silently deduplicated. */
function transactionIdentity(rows: PlaidApiTxn[], seen: Set<string>): TransactionCoverageReason {
  for (const row of rows) {
    const id = row.transaction_id;
    if (typeof id !== 'string' || !id.trim() || Buffer.byteLength(id, 'utf8') > 512) return 'invalid_transaction_id';
    if (seen.has(id)) return 'duplicate_transaction';
    seen.add(id);
  }
  return null;
}

/** Keep the bounded reason and available row count with the institution that reported it. */
function recordTransactionCoverage(acc: TransactionAccumulator, institution: string, window: TransactionWindow): void {
  const state = window.reason === null ? 'complete'
    : window.reason === 'page_limit' && window.total !== null ? 'partial' : 'unknown';
  acc.transactionCoverage.push({ institution: institution.slice(0, 200), state, returned: window.rows.length,
    total: window.total, pages: window.pages, reason: window.reason });
  if (state !== 'complete') {
    const count = window.total === null ? `${window.rows.length} available` : `${window.rows.length} of ${window.total} reported`;
    acc.notes.push(`Transaction coverage is ${state} for ${institution}: ${count} transactions. Full-window spending and income totals are unavailable.`);
  }
}

/** Unknown evidence dominates partial evidence; no institution means no verified provider window. */
function combinedTransactionCoverage(institutions: FinanceTransactionInstitutionCoverage[]): FinanceTransactionCoverage {
  let state: FinanceTransactionCoverage['state'] = !institutions.length || institutions.some(c => c.state === 'unknown') ? 'unknown'
    : institutions.some(c => c.state === 'partial') ? 'partial' : 'complete';
  const returned = institutions.reduce((sum, c) => sum + c.returned, 0);
  const sum = institutions.length && institutions.every(c => c.total !== null)
    ? institutions.reduce((total, c) => total + (c.total as number), 0) : null;
  const total = sum !== null && Number.isSafeInteger(sum) ? sum : null;
  if (!Number.isSafeInteger(returned) || sum !== null && total === null) state = 'unknown';
  return { state, returned, total, institutions };
}

/**
 * @description Fetch + fold every supplied item into ONE compact aggregate (net worth,
 * accounts, holdings, spend rollups, recent transactions). Pure read-only; safe to re-run.
 * @param items - The caller's linked items ({ accessToken, institution }).
 * @param windowDays - Transaction look-back window (default 90).
 * @returns The compact FinanceAggregate handed to the surface + the reasoning bot.
 */
export async function fetchFinanceAggregate(
  items: Array<{ accessToken: string; institution: string }>,
  windowDays = 90,
): Promise<FinanceAggregate> {
  const acc = { accounts: [] as FinanceAccount[], holdings: [] as FinanceHolding[], txns: [] as Array<{ date: string; name: string; amount: number; category: string }>, notes: [] as string[], balancesComplete: true, transactionCoverage: [] as FinanceTransactionInstitutionCoverage[] };
  for (const it of items) await foldItem(it.accessToken, it.institution, windowDays, acc);
  return assembleAggregate(acc, windowDays);
}

/** Roll the raw accumulators into the final aggregate (net worth + spend analytics). */
function assembleAggregate(
  acc: AggregateAccumulator,
  windowDays: number,
): FinanceAggregate {
  const assets = acc.balancesComplete ? sumAmounts(acc.accounts.filter((a) => !LIABILITY_TYPES.has(a.type)).map((a) => a.balance)) : null;
  const liabilities = acc.balancesComplete ? sumAmounts(acc.accounts.filter((a) => LIABILITY_TYPES.has(a.type)).map((a) => a.balance === null ? null : Math.abs(a.balance))) : null;
  const currency = acc.accounts.find((a) => a.currency)?.currency || 'USD';
  const transactionCoverage = combinedTransactionCoverage(acc.transactionCoverage);
  const transactionsComplete = transactionCoverage.state === 'complete';
  const spendByCat = new Map<string, { total: number; count: number }>();
  const byMonth = new Map<string, { spend: number; income: number }>();
  for (const t of transactionsComplete ? acc.txns : []) {
    const month = (t.date || '').slice(0, 7);
    const m = byMonth.get(month) || { spend: 0, income: 0 };
    if (t.amount > 0) { // Plaid: positive = money out
      m.spend += t.amount;
      const c = spendByCat.get(t.category) || { total: 0, count: 0 };
      c.total += t.amount; c.count += 1; spendByCat.set(t.category, c);
    } else { m.income += Math.abs(t.amount); }
    if (month) byMonth.set(month, m);
  }
  return {
    generatedAt: new Date().toISOString(), sourceEnvironment: PLAID_ENV, currency,
    balancesComplete: acc.balancesComplete, transactionsComplete, transactionCoverage,
    netWorth: { assets: roundAmount(assets), liabilities: roundAmount(liabilities), net: assets === null || liabilities === null ? null : round(assets - liabilities) },
    accounts: acc.accounts.map((a) => ({ ...a, balance: roundAmount(a.balance) })),
    holdings: acc.holdings.sort((a, b) => b.value - a.value).map((h) => ({ ...h, value: round(h.value) })),
    topSpending: [...spendByCat.entries()].map(([category, v]) => ({ category, total: round(v.total), count: v.count }))
      .sort((a, b) => b.total - a.total).slice(0, 10),
    spendByMonth: [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, v]) => ({ month, spend: round(v.spend), income: round(v.income) })),
    recentTransactions: acc.txns.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 25),
    transactionWindowDays: windowDays, notes: acc.notes,
  };
}

/** Round to cents. */
function round(n: number): number { return Math.round(n * 100) / 100; }

/* ─── minimal Plaid response shapes (only the fields we read) ─────────────────── */
interface PlaidApiAccount { account_id: string; name?: string; official_name?: string; type?: string; subtype?: string; mask?: string; balances?: { current?: number | null; available?: number | null; iso_currency_code?: string }; }
interface PlaidApiSecurity { security_id: string; name?: string; ticker_symbol?: string; type?: string; close_price?: number; }
interface PlaidApiHolding { account_id: string; security_id: string; quantity?: number; institution_value?: number; cost_basis?: number; }
interface PlaidApiTxn { transaction_id?: unknown; date?: string; name?: string; merchant_name?: string; amount?: number; category?: string[]; personal_finance_category?: { primary?: string }; }
