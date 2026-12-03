"use strict";
/**
 * Trading accounts + books surface (ADR-134 PR3) — the operator's multi-account cockpit API.
 *
 * Everything here is a thin, auth-inheriting layer over the CORE stores (trading-accounts-store /
 * trading-books-store / trading-config-overrides): discovery, the accounts⟷books join, book CRUD,
 * per-book strategy assignment, the manual mix editor, the confirm-gated breaker reset, and the
 * consolidated Schwab-style summary. Lifecycle invariants (live books born disabled, immutable
 * account binding, delete refusal, cross-user ownership) are enforced IN CORE — these routes only
 * call the core functions, never raw lifecycle SQL (adversarial-review rule).
 *
 * Registered from createTradingRoutes, so the module inherits the /api/trading mount's
 * service-or-oidc posture, and every handler resolves the caller via callerSub() — which carries
 * the SEC-01 service-secret READ refusal. The account roster and consolidated balances are the
 * most aggregation-valuable reads this surface has ever exposed; they get the same wall.
 *
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | Initial — GET /accounts (discovered accounts joined with books + connectionMissing), POST /accounts/discover, POST /accounts/books (+PATCH/DELETE), POST /accounts/books/:bookId/strategy (+DELETE revert), POST /accounts/books/:bookId/mix (overlay-merge on the ACTIVE override — never env defaults, so a mix edit cannot silently revert an applied strategy's other knobs), POST /accounts/books/:bookId/reset-breaker (confirm-gated, journaled), and GET /summary (every discovered account — unbooked rows flagged notTrading — with day-change fallback prior-close → broker day P/L → null, never 0).
 * 2 | maintainer@emeraldcoastsystemsgroup.com   | Cash-account settlement (ADR-134 D8): GET /accounts books[] carries accountType ('cash'|'margin'|null, from the core listBooks accounts join — ONE source; the UI no longer needs to derive it from accounts[]) and settlementPolicy; PATCH /accounts/books/:bookId accepts settlementPolicy as 'refuse' | 'warn' | null only (400 settlement_policy_invalid otherwise — 'off' is env-only, and the column CHECK is the DB-side pin). Not confirm-gated: the field can only tighten or soften a guard, never open an order path.
 * 3 | maintainer@emeraldcoastsystemsgroup.com   | ADR-134 pin retirement: GET /summary's double-count guard no longer reads SCHWAB_ACCOUNT_NUMBER. The kernel adapter's unbound rule is now single-account-or-refuse, so the ONLY state in which the legacy 'live' row still stands for a discovered account is: that book is UNBOUND and the login discovered exactly ONE Schwab account. The skip is now computed from those two facts (books.account_id IS NULL + the account count) instead of a last4 match against an env pin that no longer exists. On a multi-account login an unbound legacy book renders the adapter's refusal as this row's `error` - an honest row rather than another account's money.
 * 4 | maintainer@emeraldcoastsystemsgroup.com   | The arming acknowledgement (BACKLOG "Arming a second autopilot leg is a deliberate, gated act"). POST /accounts/books/:bookId/arm-ack records - or withdraws - the acknowledgement the kernel dispatch now requires before an autopilot leg pinned to a NON-LEGACY book may fire, and GET /accounts books[] carries armAckRequired/armAckAt/armAckBy so the surface can say whether an account is armed. It is a route of its own rather than another field on PATCH: `enabled` says this book may take risk, the acknowledgement says the operator has read what an armed leg does to an account whose positions the engine did not open, and one PATCH carrying both would collapse the very distinction the gate exists to hold. Recording is confirm-gated like every other risk action here; WITHDRAWING is not, because it can only ever stop a leg.
 * 5 | maintainer@emeraldcoastsystemsgroup.com   | ADR-052 addendum (paper-to-live parity): the three parity knobs — marketGapFilterPct, exitPlanSessions, yieldSleeveFloatPct — reach a book only through the confirm-gated applies, normalized by the kernel's own normalizeConfig (parityKnobsOf: absent or junk = inherit the book's env default, a number clamped to the kernel's range, 0 = an explicit off). POST /strategy normalized them already on its strategyId path; its full-snapshot body path now overlays the normalized knobs instead of storing whatever was posted. POST /mix accepts them beside the mix keys and normalizes the merged snapshot's knobs, so an edit that does not name a knob keeps the applied strategy's value. Both paths are still 428 without confirm:true before any read.
 * 6 | maintainer@emeraldcoastsystemsgroup.com   | Rail guard: the accounts summary and discovery reads ask railConfigured(reader) instead of calling reader.configured() directly, so a reader with no configured() probe (the native kernel bridge) reports broker_not_configured for that book instead of failing the request.
 * 7 | maintainer@emeraldcoastsystemsgroup.com   | The native paper book on the landing: on the native kernel the book store lists no books, so GET /accounts and GET /summary answered an empty roster and $0 ("No accounts yet - connect a Schwab login") while the person's paper book held $100,000. GET /accounts now lists that paper book (paper/landing.js rosterBook) and GET /summary carries its balances, day change and held names in the total and the positions rollup, or says it has not been started. A host that lists a stored paper book, or whose paper rail is connected, keeps its answers exactly.
 * 8 | maintainer@emeraldcoastsystemsgroup.com   | GET /summary counts each native Schwab account's measured day change toward totalDayChange; the headline read "$0 today" while the account cards showed their Day P&L.
 * 2026-10-25 | maintainer@emeraldcoastsystemsgroup.com | Expose separate real and paper capital in the consolidated summary; native research lives in the portfolio route module.
 * 9 | maintainer@emeraldcoastsystemsgroup.com   | 1.62.11: the execution CSV is the app's own GET attachment link (a page inside the cockpit frame saved nothing from a Blob). GET /reconciliation/history/export is its receipt (rows, unsupported records, binding, size, the exact link) and GET /reconciliation/history/download answers the file. Both read the same account-bound history as GET /reconciliation/history, over one exact window of at most a year in the page's 55-day chunks, verify it as the page does, build the page's 15 columns byte for byte, answer the signed-in caller only with no-store, and make no file from a failed, foreign or inconsistent read.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Bind both execution CSV reads to the SHA256 of the exact bytes the person reviewed; count and size cannot certify unchanged fills. Refuse content drift before a receipt or attachment without writing state.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.PARITY_KNOBS = void 0;
exports.parityKnobsOf = parityKnobsOf;
exports.registerTradingAccountRoutes = registerTradingAccountRoutes;
exports.routeBook = routeBook;
const trading_portfolio_model_1 = require("./trading-portfolio-model");
const node_crypto_1 = require("node:crypto");
const logger_1 = require("@/shared/logger");
const trading_1 = require("@/features/trading");
const trading_routes_helpers_1 = require("@/app/routes/trading-routes-helpers");
const trading_accounts_store_1 = require("@/app/trading-accounts-store");
const trading_books_store_1 = require("@/app/trading-books-store");
const trading_config_overrides_1 = require("@/app/trading-config-overrides");
const connector_token_crypto_1 = require("@/app/routes/connector-token-crypto");
const trading_strategy_lab_store_1 = require("@/app/trading-strategy-lab-store");
const trading_strategy_lab_sim_1 = require("@/app/trading-strategy-lab-sim");
const trading_daily_equity_store_1 = require("@/app/trading-daily-equity-store");
const trading_strategy_journal_1 = require("@/app/trading-strategy-journal");
const trading_rail_guard_1 = require("./trading-rail-guard");
const screen_1 = require("./paper/screen");
const landing_1 = require("./paper/landing");
const trading_native_reads_1 = require("./trading-native-reads");
const trading_native_reconciliation_workflow_1 = require("./trading-native-reconciliation-workflow");
const logger = (0, logger_1.createChildLogger)({ module: 'trading-accounts-routes' });
/** The ADR-052 paper-to-live parity knobs a per-book apply carries (the dispatch reads each through one resolver). */
exports.PARITY_KNOBS = ['marketGapFilterPct', 'exitPlanSessions', 'yieldSleeveFloatPct'];
/**
 * @description The parity knobs of a posted or merged config, normalized by the kernel's own
 * normalizeConfig — the Strategy Lab's rule — so a knob can reach a book only in the shape the
 * dispatch resolver reads: absent or junk = null (inherit the book's env default), a number clamped
 * to the kernel's range, 0 = an explicit off. A knob this kernel does not know yet comes back null.
 * @param raw - The config object (untrusted).
 * @returns Exactly the three knobs, normalized.
 */
function parityKnobsOf(raw) {
    const src = (raw && typeof raw === 'object' ? raw : {});
    const n = (0, trading_strategy_lab_sim_1.normalizeConfig)(Object.fromEntries(exports.PARITY_KNOBS.map((k) => [k, src[k]])));
    const pick = (k) => (typeof n[k] === 'number' && Number.isFinite(n[k]) ? n[k] : null);
    return { marketGapFilterPct: pick('marketGapFilterPct'), exitPlanSessions: pick('exitPlanSessions'), yieldSleeveFloatPct: pick('yieldSleeveFloatPct') };
}
const HISTORY_CHUNK_MS = 55 * 86400000, HISTORY_MAX_MS = 366 * 86400000;
const HISTORY_COLUMNS = ['accountId', 'accountBinding', 'windowFrom', 'windowTo', 'unsupportedRecords', 'transactionId', 'orderId', 'symbol', 'side', 'qty', 'price', 'fees', 'netAmount', 'tradeDate', 'activityAt'];
/**
 * @description The execution file's selectors: the account and its connection as the history read takes them, one exact ISO
 * window of at most a year, and the account's shown digits that name the file.
 * @param query - The request query (untrusted).
 * @returns The selectors and their link query, or null when one is missing or out of bounds.
 */
function historyFileInput(query) {
    const { accountId, connection, from, to, sha256 } = query, digits = query.digits === undefined ? '' : query.digits;
    if (![accountId, connection, from, to].every(value => typeof value === 'string' && value.length > 0 && value.length <= 200))
        return null;
    if (typeof digits !== 'string' || !/^[0-9]{0,12}$/.test(digits) || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256))
        return null;
    const start = Date.parse(from), end = Date.parse(to);
    if (!Number.isFinite(start) || !Number.isFinite(end) || new Date(start).toISOString() !== from || new Date(end).toISOString() !== to)
        return null;
    if (end <= start || end - start > HISTORY_MAX_MS)
        return null;
    const selectors = { accountId: accountId, connection: connection, from: from, to: to, digits, sha256 };
    return { ...selectors, query: new URLSearchParams(selectors).toString() };
}
/**
 * @description Read the window in the history page's 55-day chunks, verify every chunk as the page does (the account, one
 * binding, lists, no conflicting copy of a fill) and build the CSV the page offers, byte for byte.
 * @param ctx - Route context; the kernel binds every read to the signed-in person and this account.
 * @param input - The checked selectors.
 * @returns The file.
 */
async function historyFile(ctx, input) {
    const start = Date.parse(input.from), end = Date.parse(input.to), trades = new Map();
    let unsupported = 0, binding = null;
    for (let from = start; from < end; from += HISTORY_CHUNK_MS) {
        const to = Math.min(from + HISTORY_CHUNK_MS, end);
        const result = await (0, trading_native_reads_1.readNativeHistory)(ctx, { accountId: input.accountId, connection: input.connection, from: new Date(from).toISOString(), to: new Date(to).toISOString() });
        if (!result || !Array.isArray(result.transactions) || !Array.isArray(result.unsupported) || typeof result.accountBinding !== 'string' || !result.accountBinding || result.accountId !== input.accountId)
            throw new Error('Schwab history did not contain verifiable account evidence.');
        if (binding !== null && binding !== result.accountBinding)
            throw new Error('The account binding changed during the history read.');
        binding = result.accountBinding;
        unsupported += result.unsupported.length;
        for (const row of result.transactions) {
            const prior = trades.get(row.transactionId);
            if (prior && JSON.stringify(prior) !== JSON.stringify(row))
                throw new Error('Schwab returned conflicting copies of a fill.');
            trades.set(row.transactionId, row);
        }
    }
    const rows = [...trades.values()].sort((a, b) => String(a.tradeDate).localeCompare(String(b.tradeDate)) || String(a.transactionId).localeCompare(String(b.transactionId)));
    const quote = (value) => '"' + String(value == null ? '' : value).replace(/"/g, '""') + '"';
    const fixed = { accountId: input.accountId, accountBinding: binding, windowFrom: new Date(start).toISOString(), windowTo: new Date(end).toISOString(), unsupportedRecords: unsupported };
    const csv = [HISTORY_COLUMNS.join(','), ...rows.map(row => { const line = { ...fixed, ...row }; return HISTORY_COLUMNS.map(key => quote(line[key])).join(','); })].join('\r\n');
    return { bytes: Buffer.from(csv, 'utf8'), name: 'schwab-executions-' + input.digits + '.csv', rows: rows.length, unsupported, binding: binding };
}
/** Resolve + 401 helper shared by every handler. */
function sub(req, res) {
    const s = (0, trading_routes_helpers_1.callerSub)(req);
    if (!s)
        res.status(401).json({ error: 'not_authenticated' });
    return s;
}
function fail(res, err) {
    if (err instanceof trading_routes_helpers_1.TradingError) {
        res.status(err.httpStatus).json({ error: err.code, message: err.message });
        return;
    }
    const msg = err.message || 'internal_error';
    const known = /account_not_owned|book_delete_refused|book_binding_undecryptable/.exec(msg);
    if (known) {
        res.status(409).json({ error: known[0], message: msg });
        return;
    }
    logger.error({ err }, 'trading accounts route failed');
    res.status(500).json({ error: 'internal_error', message: msg });
}
/**
 * @description Register the ADR-134 accounts/books/summary routes onto the /api/trading router.
 * @param router - The trading router (mounted service-or-oidc).
 * @param ctx - Package app context.
 */
function registerTradingAccountRoutes(router, ctx) {
    /** Read-only evidence for reconciliation; never accepts a subject, URL or real account number. */
    router.get('/reconciliation/history', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        if (!(0, trading_native_reads_1.nativeSchwabReads)()) {
            res.status(503).json({ error: 'history_unavailable', message: 'Native execution history is unavailable on this host.' });
            return;
        }
        const { accountId, connection, from, to } = req.query;
        if (![accountId, connection, from, to].every(value => typeof value === 'string' && value.length > 0 && value.length <= 200)) {
            res.status(400).json({ error: 'history_input_required', message: 'Select an account, its connection, and a bounded history window.' });
            return;
        }
        try {
            res.setHeader('Cache-Control', 'no-store');
            res.json(await (0, trading_native_reads_1.readNativeHistory)(ctx, { accountId: accountId, connection: connection, from: from, to: to }));
        }
        catch (err) {
            logger.error({ err }, 'native execution history read failed');
            res.status(502).json({ error: 'history_read_failed', message: 'Schwab execution history could not be verified. No reconciliation or ledger changes were made.' });
        }
    });
    /** The execution history as a file from the app's own GET link: a page inside the cockpit frame saves no Blob download.
     *  /export is the receipt the page checks against the history it shows; /download answers the file. Both are the signed-in
     *  caller's only, as the history read is, and are answered with no-store. */
    for (const kind of ['export', 'download'])
        router.get('/reconciliation/history/' + kind, async (req, res) => {
            res.setHeader('Cache-Control', 'no-store');
            const s = sub(req, res);
            if (!s)
                return;
            if (!(0, trading_native_reads_1.nativeSchwabReads)()) {
                res.status(503).json({ error: 'history_unavailable', message: 'Native execution history is unavailable on this host.' });
                return;
            }
            const input = historyFileInput(req.query);
            if (!input) {
                res.status(400).json({ error: 'history_file_input_required', message: 'Select an account, its connection and an exact history window of at most a year.' });
                return;
            }
            let file;
            try {
                file = await historyFile(ctx, input);
            }
            catch (err) {
                logger.error({ err }, 'native execution history file failed');
                res.status(502).json({ error: 'history_file_failed', message: 'Schwab execution history could not be verified, so no file was made. View the execution history again.' });
                return;
            }
            const sha256 = (0, node_crypto_1.createHash)('sha256').update(file.bytes).digest('hex');
            if (sha256 !== input.sha256) {
                res.status(409).json({ error: 'history_file_changed', message: 'Execution history changed since it was reviewed, so no file was made. View the execution history again.' });
                return;
            }
            if (kind === 'export') {
                res.json({ status: 'ready', accountId: input.accountId, accountBinding: file.binding, rows: file.rows, unsupportedRecords: file.unsupported, bytes: file.bytes.length, sha256, name: file.name, downloadUrl: '/api/trading/reconciliation/history/download?' + input.query });
                return;
            }
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Content-Disposition', 'attachment; filename="' + file.name + '"');
            res.status(200).send(file.bytes);
        });
    for (const action of ['preview', 'apply'])
        router.post('/reconciliation/' + action, async (req, res) => {
            res.setHeader('Cache-Control', 'no-store');
            const s = sub(req, res);
            if (!s)
                return;
            if (!(0, trading_native_reads_1.nativeSchwabReads)()) {
                res.status(503).json({ error: 'reconciliation_unavailable', message: 'Native reconciliation is unavailable on this host.' });
                return;
            }
            const { accountId, connection, fingerprint, confirm } = req.body || {};
            if (![accountId, connection].every(v => typeof v === 'string' && v.length > 0 && v.length <= 200)) {
                res.status(400).json({ error: 'account_required', message: 'Select an account and connection.' });
                return;
            }
            if (action === 'apply' && (confirm !== true || typeof fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(fingerprint))) {
                res.status(428).json({ error: 'preview_confirmation_required', message: 'Review a current preview and confirm its historical ledger corrections.' });
                return;
            }
            try {
                if (action === 'apply') {
                    res.json(await (0, trading_native_reconciliation_workflow_1.nativeReconciliationApply)(ctx, { accountId, connection }, fingerprint, s));
                    return;
                }
                const report = await (0, trading_native_reconciliation_workflow_1.nativeReconciliationPreview)(ctx, { accountId, connection });
                // The private witness remains on the server; the browser sees proposed corrections and exceptions.
                const { ledger: ignored, ...publicReport } = report;
                void ignored;
                res.json(publicReport);
            }
            catch (error) {
                if (error instanceof trading_native_reconciliation_workflow_1.ReconciliationError) {
                    res.status(error.status).json({ error: error.code, message: error.message });
                    return;
                }
                logger.error({ error }, 'native reconciliation failed');
                res.status(502).json({ error: 'reconciliation_failed', message: 'Reconciliation could not be verified. Refresh the preview before retrying.' });
            }
        });
    /** GET /accounts — the roster: discovered accounts LEFT-joined with their books, plus link
     *  state. connectionMissing flags a book whose login's connection row is gone (a dropped Schwab
     *  login otherwise fail-closed-skips every fire invisibly — the watchdog counts these). */
    router.get('/accounts', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        try {
            await (0, trading_books_store_1.ensureLegacyBooks)(ctx.pool, s);
            const native = (0, trading_native_reads_1.nativeSchwabReads)() ? await (0, trading_native_reads_1.readNativeAccounts)(ctx) : null;
            const [storedAccounts, books] = await Promise.all([(0, trading_accounts_store_1.listAccounts)(ctx.pool, s), (0, trading_books_store_1.listBooks)(ctx.pool, s)]);
            const accounts = native ? native.accounts.map(a => ({ ...a, book: null, nativeReadOnly: true })) : storedAccounts;
            const conns = (await ctx.pool.query(`SELECT DISTINCT account_key FROM oshal_connections WHERE user_sub=$1 AND provider='schwab'`, [s])).rows;
            const liveKeys = new Set(conns.map((r) => String(r.account_key || 'default')));
            const bookByAccount = new Map();
            const accountIds = (await ctx.pool.query('SELECT book_id, account_id FROM oshal_trading_books WHERE user_sub=$1 AND account_id IS NOT NULL', [s])).rows;
            for (const r of accountIds) {
                const b = books.find((x) => x.bookId === String(r.book_id));
                if (b)
                    bookByAccount.set(String(r.account_id), b);
            }
            // Each book's CURRENT strategy — the answer to "what is this account running", shown on the
            // roster itself (operator doctrine 2026-09-02: strategy selection lives with the ACCOUNT,
            // not inside the research lab).
            const activeByBook = new Map((await ctx.pool.query(`SELECT book_id, strategy_name, apply_pct FROM trading_config_overrides
            WHERE user_sub = $1 AND active AND book_id IS NOT NULL`, [s])).rows
                .map((r) => [String(r.book_id), { name: String(r.strategy_name), applyPct: Number(r.apply_pct) }]));
            const labels = new Map((await ctx.pool.query(`SELECT b.book_id, b.label, a.account_last4
             FROM oshal_trading_books b LEFT JOIN oshal_trading_accounts a ON a.account_id = b.account_id AND a.user_sub = b.user_sub
            WHERE b.user_sub = $1`, [s])).rows
                .map((r) => [String(r.book_id), { label: String(r.label), last4: r.account_last4 ? String(r.account_last4) : null }]));
            res.json({
                multiAccountEnabled: native ? false : (0, trading_books_store_1.multiAccountEnabled)(),
                nativeReadOnly: Boolean(native),
                errors: native?.errors || [],
                accounts: accounts.map((a) => {
                    const book = bookByAccount.get(a.accountId) ?? null;
                    return {
                        ...a,
                        book: book ? { bookId: book.bookId, ref: book.ref, label: labels.get(book.bookId)?.label ?? book.ref, enabled: book.enabled } : null,
                        connectionMissing: native ? false : !liveKeys.has(a.connectionKey),
                    };
                }),
                books: books.map((b) => ({
                    bookId: b.bookId, ref: b.ref, kind: b.kind, enabled: b.enabled, learn: b.learn,
                    label: labels.get(b.bookId)?.label ?? b.ref, accountMasked: labels.get(b.bookId)?.last4 ? `…${labels.get(b.bookId)?.last4}` : null,
                    strategy: activeByBook.get(b.bookId) ?? null,
                    capitalCapUsd: b.capitalCapUsd, connectionMissing: b.connectionKey ? !liveKeys.has(b.connectionKey) : false,
                    accountType: b.accountType ?? null, settlementPolicy: b.settlementPolicy ?? null,
                    // The arming gate, so the surface can say "armed" / "not armed yet" rather than implying
                    // that a book being enabled is the same thing as a leg being allowed to fire for it.
                    armAckRequired: (0, trading_books_store_1.requiresArmAcknowledgement)(b), armAckAt: b.armAckAt ?? null, armAckBy: b.armAckBy ?? null,
                })).concat(await nativePaperRoster(ctx, s, books)),
            });
        }
        catch (err) {
            fail(res, err);
        }
    });
    /** POST /accounts/discover — enumerate every Schwab login's accounts and upsert the roster. */
    router.post('/accounts/discover', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        try {
            if ((0, trading_native_reads_1.nativeSchwabReads)()) {
                const result = await (0, trading_native_reads_1.readNativeAccounts)(ctx);
                res.json({ accounts: result.accounts.length, connections: new Set(result.accounts.map(a => a.connectionKey)).size, errors: result.errors.map(e => e.message), nativeReadOnly: true });
            }
            else
                res.json(await (0, trading_accounts_store_1.discoverBrokerAccounts)(ctx.pool, s));
        }
        catch (err) {
            fail(res, err);
        }
    });
    /** POST /accounts/books {accountId, label, confirm:true} — create a live book (born DISABLED). */
    router.post('/accounts/books', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        const b = (req.body || {});
        if (b.confirm !== true) {
            res.status(428).json({ error: 'confirm_required', message: 'Creating a live trading book requires confirm:true.' });
            return;
        }
        if ((0, trading_native_reads_1.nativeSchwabReads)()) {
            res.status(503).json({ error: 'native_live_book_unavailable', message: 'Schwab accounts are available for viewing. Live book creation and trading are not enabled on this installation.' });
            return;
        }
        if (!b.accountId || !b.label) {
            res.status(400).json({ error: 'account_and_label_required' });
            return;
        }
        try {
            res.json({ book: await (0, trading_books_store_1.createBook)(ctx.pool, s, String(b.accountId), String(b.label)) });
        }
        catch (err) {
            fail(res, err);
        }
    });
    /** PATCH /accounts/books/:bookId — label / enabled / capitalCapUsd / settlementPolicy. NEVER account_id
     *  (immutable once traded — re-pointing carries the old HWM onto a new account, the phantom-drawdown class). */
    router.patch('/accounts/books/:bookId', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        const b = (req.body || {});
        // ADR-134 D8: the per-book override is refuse | warn | null (fleet default). 'off' is refused here
        // and by the column CHECK — only the env (TRADING_CASH_SETTLEMENT_POLICY) can disarm the guard.
        if (b.settlementPolicy !== undefined && b.settlementPolicy !== null && b.settlementPolicy !== 'refuse' && b.settlementPolicy !== 'warn') {
            res.status(400).json({ error: 'settlement_policy_invalid', message: "settlementPolicy must be 'refuse', 'warn' or null (the fleet default)." });
            return;
        }
        // ARMING a live account to trade real money needs a server-side confirm, not just the browser
        // dialog (surface-audit 2026-09-03): every sibling risk action (create book, apply strategy,
        // reset breaker) is 428-gated; enabling a live book was the one that trusted the client alone.
        if (b.enabled === true && b.confirm !== true) {
            res.status(428).json({ error: 'confirm_required', message: 'Turning ON trading for a live account trades REAL money — resend with confirm:true.' });
            return;
        }
        try {
            const book = await (0, trading_books_store_1.updateBook)(ctx.pool, s, String(req.params.bookId), {
                label: b.label != null ? String(b.label) : undefined,
                enabled: typeof b.enabled === 'boolean' ? b.enabled : undefined,
                capitalCapUsd: b.capitalCapUsd === undefined ? undefined : (b.capitalCapUsd == null ? null : Number(b.capitalCapUsd)),
                settlementPolicy: b.settlementPolicy === undefined ? undefined : b.settlementPolicy,
            });
            if (!book) {
                res.status(404).json({ error: 'unknown_book' });
                return;
            }
            res.json({ book });
        }
        catch (err) {
            fail(res, err);
        }
    });
    /** POST /accounts/books/:bookId/arm-ack { acknowledge?, note?, confirm:true } — record (or, with
     *  acknowledge:false, withdraw) the arming acknowledgement for this book. The kernel's schedule
     *  dispatch hard-skips every fire for a NON-LEGACY book that has none, so this is the deliberate
     *  act that puts a second account under the engine — deliberately NOT a field on PATCH beside
     *  `enabled`, which says only that the book may take risk. Withdrawal needs no confirm: it can
     *  only ever stop a leg. */
    router.post('/accounts/books/:bookId/arm-ack', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        const b = (req.body || {});
        const acknowledge = b.acknowledge !== false;
        if (acknowledge && b.confirm !== true) {
            res.status(428).json({
                error: 'confirm_required',
                message: 'Arming the autopilot for this account lets the engine BUY with its idle cash on its own schedule — resend with confirm:true.',
            });
            return;
        }
        try {
            const book = await (0, trading_books_store_1.recordArmAck)(ctx.pool, s, String(req.params.bookId), acknowledge, s, b.note ? String(b.note) : null);
            if (!book) {
                res.status(404).json({ error: 'unknown_book' });
                return;
            }
            res.json({ book });
        }
        catch (err) {
            fail(res, err);
        }
    });
    /** DELETE /accounts/books/:bookId — core refusal while history exists (disable instead). */
    router.delete('/accounts/books/:bookId', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        try {
            res.json({ deleted: await (0, trading_books_store_1.deleteBook)(ctx.pool, s, String(req.params.bookId)) });
        }
        catch (err) {
            fail(res, err);
        }
    });
    /** POST /accounts/books/:bookId/strategy — SET this account's strategy (the plain control the
     *  roster exposes). Body: { strategyId, applyPct?, note?, confirm:true } — the server loads the
     *  saved Strategy Library row itself (owner-checked) so the UI never ships config blobs; the
     *  legacy full-snapshot body { strategyName, config, ... } still works for the mix editor. */
    router.post('/accounts/books/:bookId/strategy', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        const b = (req.body || {});
        if (b.confirm !== true) {
            res.status(428).json({ error: 'confirm_required' });
            return;
        }
        try {
            const book = await (0, trading_books_store_1.loadBook)(ctx.pool, s, String(req.params.bookId));
            if (!book) {
                res.status(404).json({ error: 'unknown_book' });
                return;
            }
            let strategyId = b.strategyId ? String(b.strategyId) : null;
            let strategyName = b.strategyName ? String(b.strategyName) : '';
            // ADR-052 addendum: the full-snapshot body's parity knobs are normalized, never stored as posted.
            let config = b.config && typeof b.config === 'object' ? { ...b.config, ...parityKnobsOf(b.config) } : undefined;
            if (strategyId && !config) {
                const strat = await (0, trading_strategy_lab_store_1.getStrategy)(ctx.pool, s, strategyId);
                if (!strat) {
                    res.status(404).json({ error: 'unknown_strategy' });
                    return;
                }
                strategyName = strat.name;
                config = (0, trading_strategy_lab_sim_1.normalizeConfig)(strat.config);
            }
            if (!strategyName || !config) {
                res.status(400).json({ error: 'strategy_required' });
                return;
            }
            const row = await (0, trading_config_overrides_1.applyOverride)(ctx.pool, s, {
                strategyId, strategyName, config, applyPct: Number(b.applyPct) || 100,
                note: String(b.note || ''), bookId: book.bookId, bookRef: book.ref,
            });
            res.json({ override: row });
        }
        catch (err) {
            fail(res, err);
        }
    });
    /** DELETE /accounts/books/:bookId/strategy — revert THIS book to env defaults. */
    router.delete('/accounts/books/:bookId/strategy', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        try {
            const book = await (0, trading_books_store_1.loadBook)(ctx.pool, s, String(req.params.bookId));
            if (!book) {
                res.status(404).json({ error: 'unknown_book' });
                return;
            }
            res.json({ reverted: await (0, trading_config_overrides_1.revertOverride)(ctx.pool, s, book.bookId, book.ref) });
        }
        catch (err) {
            fail(res, err);
        }
    });
    /** POST /accounts/books/:bookId/mix — the manual asset-mix editor. OVERLAY-MERGE semantics: the
     *  posted fields overlay the book's CURRENT ACTIVE override (else env-default shape) — building
     *  from env would silently revert an applied strategy's non-mix knobs while the strategy strip
     *  still names it (adversarial-review rule). One rail: the merged snapshot goes through the same
     *  applyOverride as a strategy, named 'manual-mix' with the prior strategy in the note. */
    router.post('/accounts/books/:bookId/mix', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        const posted = (req.body || {});
        if (posted.confirm !== true) {
            res.status(428).json({ error: 'confirm_required' });
            return;
        }
        try {
            const book = await (0, trading_books_store_1.loadBook)(ctx.pool, s, String(req.params.bookId));
            if (!book) {
                res.status(404).json({ error: 'unknown_book' });
                return;
            }
            const current = await (0, trading_config_overrides_1.getActiveOverride)(ctx.pool, s, book.bookId);
            const base = current?.config ?? {
                kind: 'rotation', posture: 'balanced', corePct: 0, coreSymbol: 'SPY', takeProfitPct: null,
                rank: 'momentum', cadenceDays: 5, topN: 8, weighting: 'conviction', universe: [],
                warmupDays: 60, windowDays: 365, earningsGateDays: 0,
            };
            const MIX_KEYS = ['coreSymbol', 'corePct', 'universe', 'rank', 'cadenceDays', 'topN', 'weighting', 'posture', ...exports.PARITY_KNOBS];
            const merged = { ...base };
            for (const k of MIX_KEYS)
                if (posted[k] !== undefined)
                    merged[k] = posted[k];
            Object.assign(merged, parityKnobsOf(merged)); // ADR-052 addendum: the knobs are stored normalized
            const row = await (0, trading_config_overrides_1.applyOverride)(ctx.pool, s, {
                strategyId: null, strategyName: 'manual-mix', config: merged,
                applyPct: Number(posted.applyPct) || current?.applyPct || 100,
                note: current ? `mix edit over "${current.strategyName}"` : 'mix edit over env defaults',
                bookId: book.bookId, bookRef: book.ref,
            });
            res.json({ override: row });
        }
        catch (err) {
            fail(res, err);
        }
    });
    /** POST /accounts/books/:bookId/reset-breaker {confirm:true} — the explicit re-baseline for a
     *  deliberate withdrawal/transfer (the phantom-drawdown case). Confirm-gated + journaled. */
    router.post('/accounts/books/:bookId/reset-breaker', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        if ((req.body || {}).confirm !== true) {
            res.status(428).json({ error: 'confirm_required', message: 'Resetting the drawdown breaker requires confirm:true — only do this after a deliberate cash movement, never on real losses.' });
            return;
        }
        try {
            const book = await (0, trading_books_store_1.loadBook)(ctx.pool, s, String(req.params.bookId));
            if (!book) {
                res.status(404).json({ error: 'unknown_book' });
                return;
            }
            const r = await (0, trading_books_store_1.resetBreaker)(ctx.pool, s, book.bookId);
            if (!r) {
                res.status(404).json({ error: 'no_hwm_row', message: 'This book has no equity history yet.' });
                return;
            }
            void (0, trading_strategy_journal_1.recordStrategyJournal)(ctx.pool, {
                sub: s, kind: 'knob-turn', source: 'trading-accounts-routes.reset-breaker', bookRef: book.ref,
                summary: `Drawdown breaker re-baselined on [${book.ref}]: HWM ${r.prior.toFixed(2)} → ${r.next.toFixed(2)} (operator confirm)`,
                detail: { bookId: book.bookId, ...r },
            });
            res.json(r);
        }
        catch (err) {
            fail(res, err);
        }
    });
    /** GET /summary — the consolidated Schwab-style rollup: EVERY discovered account (unbooked rows
     *  read-only + flagged notTrading), per-row day change with the fallback chain prior-close →
     *  broker day P/L → null (never 0 — a book created today must read "n/a", not "flat"), and a
     *  positions rollup. One failed row degrades to an error entry — never a failed report. */
    router.get('/summary', async (req, res) => {
        const s = sub(req, res);
        if (!s)
            return;
        try {
            await (0, trading_books_store_1.ensureLegacyBooks)(ctx.pool, s);
            const books = await (0, trading_books_store_1.listBooks)(ctx.pool, s);
            const rows = [];
            const rollup = new Map();
            let totalValue = 0;
            let totalDayChange = 0;
            let sawDayChange = false;
            for (const listed of books) {
                try {
                    // THE WRONG-BALANCES ROOT (operator-caught twice, 2026-09-01/02): listBooks rows omit the
                    // decrypted account binding BY DESIGN, so a reader built from a list row silently falls
                    // back to the legacy env account — every live-kind book rendered …6771's balances and the
                    // day-change math exploded against each book's own (correct) prior close. Readers may
                    // ONLY be built from a LOADED book. loadBook decrypts the binding at point of use.
                    // NEVER fall back to the list row (surface-audit 2026-09-03): a list row's binding is
                    // null, so `?? listed` would rebuild an unbound reader = the legacy account's balances
                    // under this book (the wrong-balances class). If the book vanished between listBooks and
                    // here, skip it with an error row rather than show another account's money.
                    const book = await (0, trading_books_store_1.loadBook)(ctx.pool, s, listed.bookId);
                    if (!book) {
                        rows.push({ bookId: listed.bookId, ref: listed.ref, kind: listed.kind, error: 'book_unavailable' });
                        continue;
                    }
                    const reader = (0, trading_1.getBrokerReader)(book.kind, s, book.accountNumber ? { accountNumber: book.accountNumber, connectionKey: book.connectionKey } : undefined);
                    if (!(0, trading_rail_guard_1.railConfigured)(reader)) {
                        rows.push({ bookId: book.bookId, ref: book.ref, kind: book.kind, error: 'broker_not_configured' });
                        continue;
                    }
                    const [account, positions] = await Promise.all([reader.getAccount(), reader.getPositions()]);
                    const prior = await (0, trading_daily_equity_store_1.loadPriorCloseEquity)(ctx.pool, s, book).catch(() => null);
                    const dayChange = prior != null && account.equity > 0 ? account.equity - prior : null;
                    totalValue += account.equity;
                    if (dayChange != null) {
                        totalDayChange += dayChange;
                        sawDayChange = true;
                    }
                    rows.push({
                        bookId: book.bookId, ref: book.ref, kind: book.kind, enabled: book.enabled,
                        equity: account.equity, cash: account.cash, buyingPower: account.buyingPower,
                        dayChange, dayChangePct: dayChange != null && prior ? (dayChange / prior) * 100 : null,
                    });
                    for (const p of positions) {
                        const key = p.symbol.toUpperCase();
                        const cur = rollup.get(key) ?? { symbol: key, qty: 0, marketValue: 0, perBook: [] };
                        cur.qty += p.qty;
                        cur.marketValue += p.marketValue;
                        cur.perBook.push({ ref: book.ref, qty: p.qty, marketValue: p.marketValue });
                        rollup.set(key, cur);
                    }
                }
                catch (err) {
                    rows.push({ bookId: listed.bookId, ref: listed.ref, kind: listed.kind, error: err.message.slice(0, 200) });
                }
            }
            // The native paper book is not a stored book: its row and held names come from its own tables.
            const paper = await nativePaperSummary(ctx, s, books);
            if (paper) {
                rows.push(paper.row);
                if (paper.row.equity != null)
                    totalValue += paper.row.equity;
                if (paper.row.dayChange != null) {
                    totalDayChange += paper.row.dayChange;
                    sawDayChange = true;
                }
                addToRollup(rollup, 'paper', paper.positions);
            }
            // Discovered-but-UNBOOKED accounts (ADR-134 R6 amendment): Schwab's own summary shows every
            // account under the login, so ours does too — read-only rows flagged notTrading, in the
            // totals. Binding decrypts at point of use; a per-row failure degrades to an error entry.
            const unbooked = (await ctx.pool.query(`SELECT a.account_id, a.account_number_enc, a.account_last4, a.connection_key, a.account_type
           FROM oshal_trading_accounts a
          WHERE a.user_sub = $1 AND a.broker = 'schwab'
            AND NOT EXISTS (SELECT 1 FROM oshal_trading_books b WHERE b.user_sub = a.user_sub AND b.account_id = a.account_id)`, [s])).rows;
            // DOUBLE-COUNT GUARD (surface-audit 2026-09-03, re-derived for the ADR-134 pin retirement):
            // an UNBOUND legacy 'live' book used to read whatever SCHWAB_ACCOUNT_NUMBER pinned, and that
            // same account — once discovered — is also an unbooked row here, so both were counted and the
            // total gained a whole account. There is no pin to match a last4 against any more, and the
            // kernel adapter's unbound rule is single-account-or-refuse: the ONLY state where the legacy
            // row still stands for a discovered account is an UNBOUND legacy live book on a login with
            // exactly ONE Schwab account. Compute that from the two facts rather than guessing a number.
            // (On a multi-account login the unbound legacy row now renders the adapter's refusal as its
            // own `error` entry above — an honest row, never another account's money.)
            const legacyLiveUnbound = (await ctx.pool.query(`SELECT 1 FROM oshal_trading_books WHERE user_sub = $1 AND ref = 'live' AND account_id IS NULL`, [s])).rows.length > 0;
            const schwabAccountCount = Number((await ctx.pool.query(`SELECT count(*)::int AS n FROM oshal_trading_accounts WHERE user_sub = $1 AND broker = 'schwab'`, [s])).rows[0]?.n || 0);
            const legacyRowCoversTheOnlyAccount = legacyLiveUnbound && schwabAccountCount === 1;
            if (unbooked.length) {
                for (const a of unbooked) {
                    if (legacyRowCoversTheOnlyAccount)
                        continue; // the unbound legacy live row already counts it
                    try {
                        const num = await (0, connector_token_crypto_1.decryptToken)(ctx.pool, s, String(a.account_number_enc));
                        const reader = (0, trading_1.getBrokerReader)('live', s, { accountNumber: num, connectionKey: a.connection_key ? String(a.connection_key) : null });
                        if (!(0, trading_rail_guard_1.railConfigured)(reader))
                            continue;
                        const account = await reader.getAccount();
                        totalValue += account.equity;
                        rows.push({
                            accountMasked: `…${a.account_last4}`, kind: 'live', notTrading: true,
                            accountType: a.account_type ? String(a.account_type) : null,
                            equity: account.equity, cash: account.cash, buyingPower: account.buyingPower,
                            dayChange: null, dayChangePct: null, // no internal series yet — "n/a", never a fabricated 0
                        });
                    }
                    catch (err) {
                        rows.push({ accountMasked: `…${a.account_last4}`, kind: 'live', notTrading: true, error: err.message.slice(0, 200) });
                    }
                }
            }
            if ((0, trading_native_reads_1.nativeSchwabReads)()) {
                const first = rows.length;
                totalValue += (0, trading_native_reads_1.appendNativeSummary)(await (0, trading_native_reads_1.readNativeAccounts)(ctx), rows, rollup);
                // Each native account's measured day change counts toward the total, like every other book's.
                for (const row of rows.slice(first)) {
                    if (typeof row.dayChange === 'number') {
                        totalDayChange += row.dayChange;
                        sawDayChange = true;
                    }
                }
            }
            res.json({
                totalValue, totalDayChange: sawDayChange ? totalDayChange : null,
                capital: (0, trading_portfolio_model_1.capitalSummary)(rows),
                accounts: rows,
                positionsRollup: [...rollup.values()].sort((a, b) => b.marketValue - a.marketValue),
            });
        }
        catch (err) {
            fail(res, err);
        }
    });
}
/**
 * @description The native paper book's roster entry: one entry on the native kernel when the store lists no paper
 * book and the paper rail is not connected, none otherwise.
 * @param ctx - App context.
 * @param s - Caller sub.
 * @param books - The books the store listed.
 * @returns Zero or one books[] entries.
 */
async function nativePaperRoster(ctx, s, books) {
    const landing = await (0, landing_1.paperLanding)(ctx, s, books, (0, screen_1.readerConnected)(() => (0, trading_1.getBrokerReader)('paper', s)));
    return landing ? [(0, landing_1.rosterBook)(landing)] : [];
}
/**
 * @description The native paper book's /summary row and held names, or null when the existing answer stands.
 * @param ctx - App context.
 * @param s - Caller sub.
 * @param books - The books the store listed.
 * @returns {row, positions} or null.
 */
async function nativePaperSummary(ctx, s, books) {
    const landing = await (0, landing_1.paperLanding)(ctx, s, books, (0, screen_1.readerConnected)(() => (0, trading_1.getBrokerReader)('paper', s)));
    return landing ? (0, landing_1.summaryOf)(landing, new Date()) : null;
}
/**
 * @description Add one book's positions to the cross-account rollup.
 * @param rollup - symbol → rollup row (mutated).
 * @param ref - The book's ref.
 * @param positions - The book's positions.
 * @returns Nothing.
 */
function addToRollup(rollup, ref, positions) {
    for (const p of positions) {
        const key = p.symbol.toUpperCase();
        const cur = rollup.get(key) ?? { symbol: key, qty: 0, marketValue: 0, perBook: [] };
        cur.qty += p.qty;
        cur.marketValue += p.marketValue;
        cur.perBook.push({ ref, qty: p.qty, marketValue: p.marketValue });
        rollup.set(key, cur);
    }
}
/**
 * @description Resolve a route's book param the shared way (re-exported for the builder modules'
 * resolveMode→resolveBook conversion).
 * @param ctx - App context.
 * @param s - Caller sub.
 * @param req - The request (reads query.book then query.mode).
 * @returns The TradingBook.
 */
async function routeBook(ctx, s, req) {
    return (0, trading_routes_helpers_1.resolveBook)(ctx.pool, s, req.query.book ?? req.query.mode);
}
