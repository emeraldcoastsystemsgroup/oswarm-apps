/** CHANGE LOG
 * 7 | maintainer@emeraldcoastsystemsgroup.com | 1.62.8: assigning a version 1 or 2 strategy above 100% gross exposure to an account that is not a confirmed taxable margin account is refused with the backtest's rule and words; a save that would keep such an existing pairing is refused with why and what to do, so it is never changed silently. Daily models keep their own check.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | 1.62.7: GET /portfolio/research?view=brief answers the bot-sized research read and ?view=strategy&id= one saved strategy in full (trading-portfolio-research-brief), both within 48,000 bytes as the kernel wraps a tool answer; without a view the answer is unchanged.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Mount the separately declared continuity monitor without changing legacy order authority or schedules.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.53.5: ensure the default portfolio research window spans at least 252 NYSE sessions within the 370-day bound without altering orderAuthority modules.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Expose daily research presets and validation while enforcing account class before historical studies.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Retain owner-bound account observations and register the separate read-only account detail surface.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | The research read names each account's assigned strategy, so the concierge can compare a new strategy with the one an account runs.
 */
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.portfolioWitness = portfolioWitness;
exports.portfolioSnapshot = portfolioSnapshot;
exports.registerTradingPortfolioRoutes = registerTradingPortfolioRoutes;
const trading_routes_helpers_1 = require("@/app/routes/trading-routes-helpers");
const trading_native_reads_1 = require("./trading-native-reads");
const trading_portfolio_model_1 = require("./trading-portfolio-model");
const trading_portfolio_sim_1 = require("./trading-portfolio-sim");
const trading_portfolio_store_1 = require("./trading-portfolio-store");
const trading_portfolio_history_1 = require("./trading-portfolio-history");
const trading_congress_candidates_1 = require("./trading-congress-candidates");
const trading_portfolio_plan_routes_1 = require("./trading-portfolio-plan-routes");
const trading_native_management_1 = require("./trading-native-management");
const trading_portfolio_calendar_1 = require("./trading-portfolio-calendar");
const trading_portfolio_research_brief_1 = require("./trading-portfolio-research-brief");
const running = new Set();
const accountValues = require('./trading-account-values');
const continuity = require('../routes/live/continuity/monitor');
function portfolioWindow(now) {
    const w = (0, trading_portfolio_calendar_1.portfolioResearchWindow)(now);
    if (!w.available || !w.latestCompletedSession || !w.suggestedStart)
        return w;
    const earliest = new Date(Math.max(Date.parse('2024-01-01T00:00:00Z'), Date.parse(w.latestCompletedSession + 'T00:00:00Z') - 370 * 86400000)).toISOString().slice(0, 10);
    const days = (0, trading_portfolio_calendar_1.sessionDates)(earliest, w.latestCompletedSession), min252 = days.length >= 252 ? days[days.length - 252] : (days[0] || w.suggestedStart);
    return { ...w, suggestedStart: w.suggestedStart <= min252 && w.suggestedStart >= earliest ? w.suggestedStart : min252 };
}
function label(value, name = 'Name') {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 120)
        throw new trading_portfolio_model_1.PortfolioError(400, 'name_invalid', `${name} must contain 1 to 120 characters.`);
    return value.trim();
}
function selector(body) {
    const key = (0, trading_portfolio_model_1.accountKey)(body);
    if (!key)
        throw new trading_portfolio_model_1.PortfolioError(400, 'account_required', 'Select an account and its connection.');
    return key;
}
/** Exclude read timestamps but bind balances, positions, classification and assigned strategy. */
function portfolioWitness(account, profile) {
    return (0, trading_portfolio_store_1.fingerprint)({ account, profile: profile ? { accountId: profile.accountId, connectionKey: profile.connectionKey, registration: profile.registration, label: profile.label, strategyId: profile.strategyId } : null });
}
async function portfolioSnapshot(ctx, owner, now = new Date()) {
    const [native, profiles, outside, watch] = await Promise.all([
        (0, trading_native_reads_1.readNativeAccounts)(ctx), (0, trading_portfolio_store_1.listRecords)(ctx, owner, 'profile'), (0, trading_portfolio_store_1.listRecords)(ctx, owner, 'outside'),
        ctx.pool.query('SELECT symbol FROM oshal_trading_watchlist WHERE user_sub=$1', [owner]),
    ]);
    if (!Array.isArray(native.accounts) || !Array.isArray(native.errors) || typeof native.readAt !== 'string')
        throw new trading_portfolio_model_1.PortfolioError(502, 'account_read_invalid', 'The account roster could not be verified.');
    const rows = [...native.accounts.map(a => ({ ...a, nativeReadOnly: true })), ...outside.map(a => a.account)];
    return { native, profiles, rows, report: { ...(0, trading_portfolio_model_1.buildPortfolio)(rows, profiles, watch.rows.map(row => String(row.symbol)), native.errors, now), readAt: native.readAt, nativePortfolio: true, researchWindow: portfolioWindow(now), outsideSources: outside.map(row => ({ id: row.id, asOf: row.asOf, provider: row.provider, accountId: row.account.accountId, label: row.account.label })),
            caveat: 'Outside snapshots are owner-entered and may be stale or overlap connected accounts. Coverage does not certify net worth or active portfolio management.' } };
}
async function selected(ctx, owner, body, now = new Date()) {
    const snapshot = await portfolioSnapshot(ctx, owner, now), key = selector(body), account = snapshot.rows.find(row => (0, trading_portfolio_model_1.accountKey)(row) === key);
    if (!account)
        throw new trading_portfolio_model_1.PortfolioError(404, 'account_not_found', 'The selected account is unavailable in your current roster.');
    const profile = snapshot.profiles.find(row => (0, trading_portfolio_model_1.accountKey)(row) === key);
    return { ...snapshot, account, profile, constraints: (0, trading_portfolio_model_1.accountConstraints)(account, profile?.registration ?? (0, trading_portfolio_model_1.registration)(account.registration ?? 'unknown')) };
}
function registerTradingPortfolioRoutes(router, ctx, options = {}) {
    const clock = options.now || (() => new Date());
    const route = (method, path, fn) => {
        router[method](path, async (req, res) => {
            res.setHeader('Cache-Control', 'no-store');
            const owner = (0, trading_routes_helpers_1.callerSub)(req);
            if (!owner) {
                res.status(401).json({ error: 'not_authenticated' });
                return;
            }
            if (!(0, trading_native_reads_1.nativeSchwabReads)()) {
                res.status(503).json({ error: 'native_portfolio_unavailable', message: 'Portfolio review requires the native account read service.' });
                return;
            }
            try {
                res.json(await fn(req, owner, clock()));
            }
            catch (error) {
                if (error instanceof trading_portfolio_model_1.PortfolioError) {
                    res.status(error.status).json({ error: error.code, message: error.message });
                    return;
                }
                res.status(502).json({ error: 'portfolio_unavailable', message: 'Portfolio evidence could not be read or saved. No trades or borrowing were performed.' });
            }
        });
    };
    (0, trading_portfolio_plan_routes_1.registerPortfolioPlanRoutes)(route, ctx, { clock, selected: (owner, binding, now) => selected(ctx, owner, binding, now), witness: portfolioWitness });
    (0, trading_native_management_1.registerNativeManagementRoutes)(route, ctx, { clock, selected: (owner, binding, now) => selected(ctx, owner, binding, now) });
    continuity.registerContinuityRoutes(route, ctx, { clock, selected: (owner, binding, now) => selected(ctx, owner, binding, now) });
    accountValues.registerAccountValueRoutes(route, ctx, { selected: (owner, binding, now) => selected(ctx, owner, binding, now) });
    route('get', '/portfolio', async (_req, owner, at) => {
        const snapshot=await portfolioSnapshot(ctx, owner, at);
        await accountValues.recordAccountValues(ctx, owner, snapshot.native);
        return snapshot.report;
    });
    route('get', '/portfolio/research', async (req, owner, at) => {
        const view = (0, trading_portfolio_research_brief_1.researchView)(req.query);
        if (view.kind === 'strategy')
            return (0, trading_portfolio_research_brief_1.strategyDetail)(await (0, trading_portfolio_store_1.getRecord)(ctx, owner, 'strategy', view.id), await (0, trading_portfolio_store_1.listRecords)(ctx, owner, 'run'), require('./strategy/policies').PRESETS);
        const [strategies, runs, records, profiles] = await Promise.all([(0, trading_portfolio_store_1.listRecords)(ctx, owner, 'strategy'), (0, trading_portfolio_store_1.listRecords)(ctx, owner, 'run'), (0, trading_portfolio_store_1.listRecords)(ctx, owner, 'review'), (0, trading_portfolio_store_1.listRecords)(ctx, owner, 'profile')]);
        const approvals = new Map(records.filter(row => row.status === 'research-approved' && row.reviewId).map(row => [row.reviewId, row]));
        const reviews = records.filter(row => !row.reviewId).map(row => {
            const approval = approvals.get(row.id);
            return approval ? { ...row, status: 'research-approved', approvedAt: approval.approvedAt, approvalId: approval.id } :
                { ...row, status: at.getTime() >= Date.parse(row.expiresAt) ? 'expired' : row.status };
        });
        const accounts = profiles.map(p => ({ accountId: p.accountId, connectionKey: p.connectionKey, label: p.label, strategyId: p.strategyId ?? null }));
        const research = { strategyPresets:require('./strategy/policies').PRESETS,strategies, runs: runs.slice(0, 100).map(({ history, result, ...row }) => ({ ...row, metrics: result?.metrics, window: result?.window, costs: result?.costs, maintenanceTriggered: result?.maintenanceTriggered, validation: result?.validation })), reviews, accounts, liveExecutionAvailable: false };
        return view.kind === 'brief' ? (0, trading_portfolio_research_brief_1.researchBrief)(research, runs) : research;
    });
    route('post', '/portfolio/profiles', async (req, owner, at) => {
        const b = req.body || {}, current = await selected(ctx, owner, b, at), reg = (0, trading_portfolio_model_1.registration)(b.registration);
        const strategyId=Object.hasOwn(b,'strategyId')?(b.strategyId||null):(current.profile?.strategyId||null);
        const active=(await (0, trading_portfolio_store_1.listRecords)(ctx,owner,'watch')).find(w=>(0, trading_portfolio_model_1.accountKey)(w)===(0, trading_portfolio_model_1.accountKey)(current.account)&&w.automatedTrading);
        if(active&&strategyId!==active.strategyId)throw new trading_portfolio_model_1.PortfolioError(409,'active_strategy_assignment_locked','Stop this account’s active automatic strategy before changing its assignment. Backtests can review another saved strategy without assigning it.');
        if(strategyId){const strategy=await (0, trading_portfolio_store_1.getRecord)(ctx,owner,'strategy',strategyId);if(strategy.config?.modelVersion===3)require('./strategy/policies').assertAccount((0, trading_portfolio_sim_1.normalizePortfolioStrategy)(strategy.config),current.account,reg);
            else if(Number(strategy.config?.grossExposurePct)>100&&!(0, trading_portfolio_model_1.accountConstraints)(current.account,reg).leverageSimulationAllowed)throw strategyId===current.profile?.strategyId?new trading_portfolio_model_1.PortfolioError(409,'assigned_strategy_borrowing_refused',"This account's assigned strategy borrows (over 100% gross exposure), and borrowing scenarios require a confirmed taxable margin account. Choose a strategy at or under 100% for this account or remove its strategy, or confirm the account as taxable on a margin account, then save again."):new trading_portfolio_model_1.PortfolioError(422,'retirement_or_cash_leverage_refused','Borrowing scenarios require a confirmed taxable margin account.');}
        const profile = { accountId: current.account.accountId, connectionKey: current.account.connectionKey, registration: reg, label: label(b.label, 'Account label'), strategyId };
        return { profile: await (0, trading_portfolio_store_1.saveRecord)(ctx, owner, 'profile', profile, selector(b)), strategyAppliedToBroker: false };
    });
    route('post', '/portfolio/outside', async (req, owner, at) => {
        const b = req.body || {}, provider = label(b.provider, 'Provider'), name = label(b.label, 'Account label'), asOf = (0, trading_portfolio_calendar_1.validDay)(b.asOf);
        if (asOf > at.toISOString().slice(0, 10) || Date.parse(asOf) < at.getTime() - 366 * 86400000)
            throw new trading_portfolio_model_1.PortfolioError(400, 'snapshot_date_invalid', 'Use a statement date within the last year.');
        const reg = (0, trading_portfolio_model_1.registration)(b.registration), equity = (0, trading_portfolio_model_1.measured)(b.equity), cash = (0, trading_portfolio_model_1.measured)(b.cash);
        if (equity === null || Math.abs(equity) > 1e9 || cash === null || Math.abs(cash) > 1e9 || !Array.isArray(b.positions) || b.positions.length > 500)
            throw new trading_portfolio_model_1.PortfolioError(400, 'snapshot_invalid', 'Enter statement equity, cash, and at most 500 holdings.');
        const positions = b.positions.map((p) => {
            if (typeof p.symbol !== 'string' || !p.symbol.trim() || p.symbol.length > 64 || (0, trading_portfolio_model_1.measured)(p.qty) === null || (0, trading_portfolio_model_1.measured)(p.marketValue) === null || Math.abs(p.marketValue) > 1e9 || Math.abs(p.qty) > 1e9)
                throw new trading_portfolio_model_1.PortfolioError(400, 'holding_invalid', 'Every holding needs a symbol, numeric quantity and market value.');
            return { symbol: p.symbol.trim().toUpperCase(), qty: p.qty, marketValue: p.marketValue, unmanaged: true };
        });
        if (new Set(positions.map((p) => p.symbol)).size !== positions.length)
            throw new trading_portfolio_model_1.PortfolioError(400, 'holding_duplicate', 'Combine lots for each symbol before importing.');
        if (Math.abs(cash + positions.reduce((sum, p) => sum + p.marketValue, 0) - equity) > Math.max(1, Math.abs(equity) * 0.001))
            throw new trading_portfolio_model_1.PortfolioError(422, 'snapshot_unreconciled', 'Cash plus holding values must reconcile to statement equity. Include every holding and any debt in statement cash.');
        let id;
        if (b.id) {
            const previous = await (0, trading_portfolio_store_1.getRecord)(ctx, owner, 'outside', b.id);
            id = previous.account.accountId;
        }
        else {
            id = 'outside:' + (0, trading_portfolio_store_1.fingerprint)([owner, provider, name]);
        }
        const account = { accountId: id, connectionKey: 'outside', kind: 'outside', label: name, accountType: ['cash', 'margin'].includes(b.accountType) ? b.accountType : 'unknown', registration: reg, equity, cash, buyingPower: null, dayChange: null, positions, nativeReadOnly: true, source: 'owner-statement', asOf };
        const existingProfile = (await (0, trading_portfolio_store_1.listRecords)(ctx, owner, 'profile')).find(row => (0, trading_portfolio_model_1.accountKey)(row) === (0, trading_portfolio_model_1.accountKey)(account));
        const record = await (0, trading_portfolio_store_1.saveRecord)(ctx, owner, 'outside', { provider, asOf, account }, id);
        if (!existingProfile)
            await (0, trading_portfolio_store_1.saveRecord)(ctx, owner, 'profile', { accountId: id, connectionKey: 'outside', registration: reg, label: name, strategyId: null }, (0, trading_portfolio_model_1.accountKey)(account));
        return { outside: record, brokerVerified: false, preservedReviewSettings: Boolean(existingProfile) };
    });
    route('delete', '/portfolio/outside/:id', async (req, owner) => { await (0, trading_portfolio_store_1.removeRecord)(ctx, owner, 'outside', req.params.id); return { removed: true }; });
 route('get','/portfolio/strategy-presets',async()=>({presets:require('./strategy/policies').PRESETS,requiresAccountBacktest:true,ordersSubmitted:0}));
    route('post', '/portfolio/strategies', async (req, owner, at) => {
        const b = req.body || {}, config = (0, trading_portfolio_sim_1.normalizePortfolioStrategy)(b.config);
        if (b.parentId)
            await (0, trading_portfolio_store_1.getRecord)(ctx, owner, 'strategy', b.parentId);
        const universeEvidence = b.congressSelection === undefined ? null : await (0, trading_congress_candidates_1.congressStrategyEvidence)(ctx, b.congressSelection, config, at);
        return { strategy: await (0, trading_portfolio_store_1.saveRecord)(ctx, owner, 'strategy', { name: label(b.name, 'Strategy name'), config, ...(universeEvidence ? { universeEvidence } : {}), parentId: b.parentId || null, configFingerprint: (0, trading_portfolio_store_1.fingerprint)(config), researchOnly: true }) };
    });
    route('get', '/portfolio/runs/:id', async (req, owner) => ({ run: await (0, trading_portfolio_store_1.getRecord)(ctx, owner, 'run', req.params.id) }));
    route('post', '/portfolio/backtest', async (req, owner, at) => {
        if (running.has(owner))
            throw new trading_portfolio_model_1.PortfolioError(409, 'backtest_running', 'A portfolio backtest is already running for your account.');
        const b = req.body || {}, s = await selected(ctx, owner, b, at), strategy = await (0, trading_portfolio_store_1.getRecord)(ctx, owner, 'strategy', b.strategyId);
        const config = (0, trading_portfolio_sim_1.normalizePortfolioStrategy)(strategy.config), capital = (0, trading_portfolio_model_1.measured)(s.account.equity);
  if(config.modelVersion===3)require('./strategy/policies').assertAccount(config,s.account,s.profile?.registration);
        if (capital === null || capital < 100)
            throw new trading_portfolio_model_1.PortfolioError(422, 'capital_unavailable', 'At least $100 of measured account equity is required for this scenario.');
        if (config.grossExposurePct > 100 && !s.constraints.leverageSimulationAllowed)
            throw new trading_portfolio_model_1.PortfolioError(422, 'retirement_or_cash_leverage_refused', 'Borrowing scenarios require a confirmed taxable margin account.');
        const connection = s.account.kind === 'outside' ? s.native.accounts[0]?.connectionKey : String(s.account.connectionKey);
        if (!connection)
            throw new trading_portfolio_model_1.PortfolioError(422, 'history_connection_required', 'Connect a Schwab market-data account before running historical research.');
        (0, trading_portfolio_calendar_1.validDay)(b.startDate);
        (0, trading_portfolio_calendar_1.validDay)(b.endDate);
        running.add(owner);
        const receipt = { accountId: s.account.accountId, connectionKey: s.account.connectionKey, strategyId: strategy.id, strategy, accountWitness: portfolioWitness(s.account, s.profile), accountSnapshot: s.account, profileSnapshot: s.profile ?? null, startDate: b.startDate, endDate: b.endDate, researchOnly: true };
        try {
            const history = await (0, trading_portfolio_history_1.portfolioHistory)(ctx, connection, config, b.startDate, b.endDate, at);
            const result = (0, trading_portfolio_sim_1.simulatePortfolio)(config, { startDate: b.startDate, endDate: b.endDate, startingCapital: capital, leverageAllowed: s.constraints.leverageSimulationAllowed, series: history.series });
            if (strategy.universeEvidence)
                result.assumptions.push(strategy.universeEvidence.note);
            return { run: await (0, trading_portfolio_store_1.saveRecord)(ctx, owner, 'run', { ...receipt, status: 'completed', history, result, evidenceFingerprint: (0, trading_portfolio_store_1.fingerprint)({ receipt, history, result }) }) };
        }
        catch (error) {
            const e = error instanceof trading_portfolio_model_1.PortfolioError ? error : new trading_portfolio_model_1.PortfolioError(502, 'history_unavailable', 'Historical prices could not be verified. Retry after checking the connection.');
            const run = await (0, trading_portfolio_store_1.saveRecord)(ctx, owner, 'run', { ...receipt, status: e.code.includes('history') ? 'insufficient_or_unavailable' : 'failed', error: { code: e.code, message: e.message } });
            return { run, completed: false };
        }
        finally {
            running.delete(owner);
        }
    });
    route('post', '/portfolio/reviews', async (req, owner, at) => {
        const b = req.body || {}, run = await (0, trading_portfolio_store_1.getRecord)(ctx, owner, 'run', b.runId);
        if (run.status !== 'completed')
            throw new trading_portfolio_model_1.PortfolioError(422, 'completed_backtest_required', 'A completed price-backed historical run is required.');
        const s = await selected(ctx, owner, run, at), config = (0, trading_portfolio_sim_1.normalizePortfolioStrategy)(run.strategy.config);
        if (s.constraints.group === 'unclassified')
            throw new trading_portfolio_model_1.PortfolioError(409, 'account_classification_required', 'Confirm account registration and broker mechanics before preparing a research review.');
        if (s.account.kind === 'outside' && (typeof s.account.asOf !== 'string' || at.getTime() - Date.parse(s.account.asOf) > 7 * 86400000))
            throw new trading_portfolio_model_1.PortfolioError(409, 'outside_statement_stale', 'Replace this outside statement with a current snapshot before preparing a research review.');
        const equity = (0, trading_portfolio_model_1.measured)(s.account.equity);
        if (equity === null || equity <= 0)
            throw new trading_portfolio_model_1.PortfolioError(422, 'capital_unavailable', 'Positive measured equity is required.');
        if (config.grossExposurePct > 100 && !s.constraints.leverageSimulationAllowed)
            throw new trading_portfolio_model_1.PortfolioError(409, 'account_constraints_changed', 'This account cannot review a borrowing scenario.');
        const proposedAllocation = config.assets.map(a => ({ symbol: a.symbol, envelopeUsd: equity * a.weightPct / 100 * config.grossExposurePct / 100 }));
        const gross = proposedAllocation.reduce((sum, a) => sum + a.envelopeUsd, 0);
        const review = { accountId: s.account.accountId, connectionKey: s.account.connectionKey, accountLabel: s.profile?.label || s.account.label || s.account.accountMasked, runId: run.id, strategyId: run.strategyId, strategyName: run.strategy.name, backtest: { window: run.result.window, metrics: run.result.metrics, createdAt: run.createdAt }, portfolioCoverage: s.report.coverage, strategyFingerprint: (0, trading_portfolio_store_1.fingerprint)(config), evidenceFingerprint: run.evidenceFingerprint, accountWitness: portfolioWitness(s.account, s.profile), equity, proposedAllocation, estimatedBorrowingUsd: Math.max(0, gross - equity), constraints: s.constraints, status: 'pending', expiresAt: new Date(at.getTime() + 15 * 60000).toISOString(),
            purpose: 'Research allocation envelope only. It is not a current signal, executable order, broker credit approval, or protection for existing holdings.', liveExecutionAvailable: false };
        return { review: await (0, trading_portfolio_store_1.saveRecord)(ctx, owner, 'review', { ...review, fingerprint: (0, trading_portfolio_store_1.fingerprint)(review) }) };
    });
    route('post', '/portfolio/reviews/:id/approve', async (req, owner, at) => {
        const b = req.body || {}, review = await (0, trading_portfolio_store_1.getRecord)(ctx, owner, 'review', req.params.id);
        if (b.confirm !== true || b.fingerprint !== review.fingerprint)
            throw new trading_portfolio_model_1.PortfolioError(428, 'exact_review_confirmation_required', 'Confirm the exact displayed research review.');
        if (at.getTime() >= Date.parse(review.expiresAt))
            throw new trading_portfolio_model_1.PortfolioError(409, 'review_expired', 'This review expired. Prepare a fresh review.');
        const s = await selected(ctx, owner, review, at);
        if (portfolioWitness(s.account, s.profile) !== review.accountWitness)
            throw new trading_portfolio_model_1.PortfolioError(409, 'account_changed', 'Balances, holdings or classification changed. Prepare a fresh review.');
        const existing = (await (0, trading_portfolio_store_1.listRecords)(ctx, owner, 'review')).find(row => row.status === 'research-approved' && row.reviewId === review.id);
        if (existing)
            return { approval: existing, realOrdersPlaced: 0, borrowingAuthorized: false };
        const approval = await (0, trading_portfolio_store_1.saveRecord)(ctx, owner, 'review', { ...review, status: 'research-approved', approvedAt: at.toISOString(), reviewId: review.id, realOrdersPlaced: 0, borrowingAuthorized: false }, 'approval:' + review.id);
        return { approval, realOrdersPlaced: 0, borrowingAuthorized: false };
    });
}
