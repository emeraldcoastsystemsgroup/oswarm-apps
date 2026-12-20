"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordNetWorthHistory = recordNetWorthHistory;
exports.listNetWorthHistory = listNetWorthHistory;
exports.syncPlaidToLedger = syncPlaidToLedger;
const finance_ledger_store_1 = require("./finance-ledger-store");
const finance_sample_1 = require("./finance-sample");
const VALID_TYPES = new Set(['depository', 'credit', 'loan', 'investment']);
function mapType(raw) {
    const value = String(raw || '').toLowerCase();
    return VALID_TYPES.has(value) ? value : 'other';
}
function postureOf(env) {
    return env === 'production' ? 'live' : env === 'sandbox' ? 'test-bank' : 'typed';
}
/** Upsert each Plaid account into finance_accounts, returning an institution+name lookup for transactions. */
async function upsertPlaidAccounts(db, sub, agg, today) {
    const existing = new Map((await (0, finance_ledger_store_1.listAccounts)(db, sub, finance_ledger_store_1.HOME_BOOK)).map((a) => [a.accountId, a]));
    const byInst = new Map();
    const stamp = (0, finance_ledger_store_1.nowStamp)(), posture = postureOf(agg.sourceEnvironment);
    for (const raw of Array.isArray(agg.accounts) ? agg.accounts : []) {
        if (!raw || typeof raw !== 'object')
            continue;
        const institution = (0, finance_ledger_store_1.cleanText)(raw.institution || 'Linked bank', 120);
        const name = (0, finance_ledger_store_1.cleanText)(raw.name || 'Linked account', 120);
        const mask = (0, finance_ledger_store_1.lastFour)(raw.mask || '');
        const accountId = (0, finance_ledger_store_1.hashId)('acct', sub, finance_ledger_store_1.HOME_BOOK, 'plaid', institution.toLowerCase(), name.toLowerCase(), mask);
        const prev = existing.get(accountId);
        const cents = typeof raw.balance === 'number' && Number.isFinite(raw.balance) ? Math.round(raw.balance * 100) : null;
        const record = {
            accountId, bookId: finance_ledger_store_1.HOME_BOOK, name, institution, type: mapType(raw.type), subtype: (0, finance_ledger_store_1.cleanText)(raw.subtype || '', 60),
            last4: mask, currency: /^[A-Z]{3}$/.test(String(raw.currency || '')) ? String(raw.currency) : 'USD',
            balanceCents: cents, balanceAsOf: cents !== null ? today : prev?.balanceAsOf || null,
            source: 'plaid', sourceLabel: `${institution} (Plaid)`, posture, linkId: prev?.linkId || '',
            importMap: prev?.importMap || null, state: 'open', createdAt: prev?.createdAt || stamp, updatedAt: stamp,
        };
        if (prev)
            await (0, finance_ledger_store_1.saveAccount)(db, sub, record);
        else
            await (0, finance_ledger_store_1.insertAccount)(db, sub, record);
        if (!byInst.has(institution.toLowerCase()))
            byInst.set(institution.toLowerCase(), record);
    }
    return byInst;
}
/** Upsert Plaid transactions into finance_transactions idempotently without overwriting manual user edits. */
async function upsertPlaidTransactions(db, sub, agg, byInst) {
    const rawTxns = Array.isArray(agg.recentTransactions) ? agg.recentTransactions : [];
    if (!rawTxns.length || !byInst.size)
        return 0;
    const fallbackAccount = [...byInst.values()][0];
    const stamp = (0, finance_ledger_store_1.nowStamp)(), posture = postureOf(agg.sourceEnvironment);
    const rows = [];
    for (const t of rawTxns) {
        if (!t || typeof t !== 'object' || typeof t.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.date))
            continue;
        if (typeof t.amount !== 'number' || !Number.isFinite(t.amount) || t.amount === 0)
            continue;
        const inst = (0, finance_ledger_store_1.cleanText)(t.institution || '', 120);
        const account = byInst.get(inst.toLowerCase()) || fallbackAccount;
        const direction = t.amount < 0 ? 'in' : 'out';
        const amountCents = Math.round(Math.abs(t.amount) * 100);
        const description = (0, finance_ledger_store_1.cleanText)(t.name || 'Bank transaction', 240);
        const sourceRef = (0, finance_ledger_store_1.cleanText)(t.id || '', 160);
        const txnId = sourceRef
            ? (0, finance_ledger_store_1.hashId)('txn', sub, finance_ledger_store_1.HOME_BOOK, 'plaid', sourceRef)
            : (0, finance_ledger_store_1.transactionId)(account.accountId, { date: t.date, amountCents, direction, description, reference: sourceRef });
        rows.push({
            txnId, bookId: finance_ledger_store_1.HOME_BOOK, accountId: account.accountId, month: (0, finance_ledger_store_1.monthOf)(t.date), date: t.date,
            amountCents, direction, currency: /^[A-Z]{3}$/.test(String(t.currency || '')) ? String(t.currency) : account.currency,
            description, merchant: description, category: (0, finance_ledger_store_1.cleanText)(t.category || '', 80),
            categorySource: t.category ? 'plaid' : '', review: 'new', flags: [], note: '',
            source: 'plaid', sourceLabel: `${account.institution} (Plaid)`, sourceRef, posture,
            importId: '', matchedBillId: '', matchedInvoiceId: '', createdAt: stamp, updatedAt: stamp,
        });
    }
    if (!rows.length)
        return 0;
    return (await (0, finance_ledger_store_1.insertTransactions)(db, sub, rows)).added;
}
/** Persist a dated net-worth snapshot into finance_net_worth_history (idempotent per user, date and source). */
async function recordNetWorthHistory(db, sub, agg, source, today) {
    const nw = agg.netWorth || { assets: null, liabilities: null, net: null };
    const toCents = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) : null);
    const snapshotId = (0, finance_ledger_store_1.hashId)('nwh', sub, today, source);
    const currency = /^[A-Z]{3}$/.test(String(agg.currency || '')) ? String(agg.currency) : 'USD';
    await db.query(`INSERT INTO finance_net_worth_history
       (user_sub, snapshot_id, as_of_date, source, currency, assets_cents, liabilities_cents, net_cents, accounts_count, recorded_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
     ON CONFLICT (snapshot_id) DO UPDATE SET
       currency = EXCLUDED.currency, assets_cents = EXCLUDED.assets_cents, liabilities_cents = EXCLUDED.liabilities_cents,
       net_cents = EXCLUDED.net_cents, accounts_count = EXCLUDED.accounts_count, recorded_at = now()`, [sub, snapshotId, today, source, currency, toCents(nw.assets), toCents(nw.liabilities), toCents(nw.net), Array.isArray(agg.accounts) ? agg.accounts.length : 0]);
}
/** Read owner-scoped historical net-worth snapshots ordered oldest-to-newest for charting. */
async function listNetWorthHistory(db, sub, limit = 90) {
    const bounded = Math.max(1, Math.min(365, Math.trunc(Number(limit) || 90)));
    const rows = (await db.query(`SELECT snapshot_id, as_of_date, source, currency, assets_cents, liabilities_cents, net_cents, accounts_count, recorded_at
       FROM finance_net_worth_history WHERE user_sub = $1 ORDER BY as_of_date DESC LIMIT $2`, [sub, bounded])).rows;
    return rows.reverse().map((r) => ({
        snapshotId: r.snapshot_id, asOfDate: r.as_of_date, source: r.source, currency: r.currency,
        assetsCents: r.assets_cents === null ? null : Number(r.assets_cents),
        liabilitiesCents: r.liabilities_cents === null ? null : Number(r.liabilities_cents),
        netCents: r.net_cents === null ? null : Number(r.net_cents),
        accountsCount: Number(r.accounts_count || 0), recordedAt: r.recorded_at,
    }));
}
/** Bridge a fresh Plaid aggregate into personal ledger tables, sample cleanup, anomaly tagging and net-worth history. */
async function syncPlaidToLedger(db, sub, agg, today) {
    const accountsList = Array.isArray(agg.accounts) ? agg.accounts : [];
    if (!accountsList.length)
        return { accounts: 0, addedTransactions: 0 };
    await (0, finance_ledger_store_1.ensureBook)(db, sub, finance_ledger_store_1.HOME_BOOK);
    await (0, finance_sample_1.clearSample)(db, sub).catch(() => undefined);
    const byInst = await upsertPlaidAccounts(db, sub, agg, today);
    const addedTransactions = await upsertPlaidTransactions(db, sub, agg, byInst);
    await recordNetWorthHistory(db, sub, agg, 'plaid', today).catch(() => undefined);
    try {
        // Load lazily so unit harnesses importing finance-routes without express stay self-contained.
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const dayMod = require('./finance-day');
        if (typeof dayMod.afterRecordsChange === 'function') {
            await dayMod.afterRecordsChange(db, sub, today, Date.now() + 3000).catch(() => undefined);
        }
    }
    catch { /* non-fatal when express is absent in lightweight unit harnesses */ }
    return { accounts: byInst.size, addedTransactions };
}
