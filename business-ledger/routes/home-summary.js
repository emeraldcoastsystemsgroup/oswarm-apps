"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createHomeSummaryRoutes = createHomeSummaryRoutes;
const express_1 = require("express");
const store = require('../lib/ledger-store');
const reports = require('../lib/ledger-reports');
function money(cents) {
    const value = (Number(cents) || 0) / 100;
    const sign = value < 0 ? '-' : '';
    return `${sign}$${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function createHomeSummaryRoutes(ctx) {
    const router = (0, express_1.Router)();
    router.get('/', async (req, res) => {
        const user = req.oidc?.user;
        const sub = user?.sub || user?.oid;
        if (!sub)
            return res.status(401).json({ error: 'sign in required' });
        try {
            const books = (await ctx.pool.query('SELECT id, slug, display_name FROM ledger_entities WHERE owner_sub = $1 AND status = $2 ORDER BY display_name LIMIT 5', [String(sub), 'active'])).rows;
            if (!books.length) {
                return res.json({
                    tiles: [{ label: 'Business books', value: 'None yet', tone: 'neutral' }],
                    items: [{ text: 'Set up your double-entry business ledger to track P&L, balance sheet and sales tax.', tone: 'neutral', fix: 'business-ledger' }],
                });
            }
            const primary = books[0];
            const book = await store.loadBook(ctx.pool, String(sub), primary.id);
            const today = new Date().toISOString().slice(0, 10);
            const from = `${today.slice(0, 4)}-01-01`;
            const [ytdRows, allRows] = await Promise.all([
                store.balances(ctx.pool, String(sub), primary.id, { from, to: today }),
                store.balances(ctx.pool, String(sub), primary.id, { to: today }),
            ]);
            const accounts = (book?.accounts || []).map((a) => ({ ...a }));
            const pnl = reports.profitAndLoss(ytdRows, accounts, {});
            const bs = reports.balanceSheet(allRows, accounts, { asOf: today });
            return res.json({
                tiles: [
                    { label: 'YTD revenue', value: money(pnl.revenue_cents), tone: 'neutral' },
                    { label: 'YTD net income', value: money(pnl.net_income_cents), tone: pnl.net_income_cents >= 0 ? 'good' : 'warn' },
                    { label: 'Business assets', value: money(bs.assets_cents), tone: 'neutral' },
                    { label: 'Books active', value: String(books.length), tone: 'neutral' },
                ],
                items: [
                    { text: `${primary.display_name}: ${bs.balanced ? 'Books balanced' : 'Balance sheet needs review'} as of ${today}.`, tone: bs.balanced ? 'good' : 'warn', fix: 'business-ledger' },
                ],
            });
        }
        catch {
            return res.status(500).json({ error: 'business ledger summary unavailable' });
        }
    });
    return router;
}
//# sourceMappingURL=home-summary.js.map