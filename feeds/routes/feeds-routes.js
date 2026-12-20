"use strict";
/**
 * Feeds Routes — the Feeds app surface API (mounted /api/feeds, requiresAuth).
 *
 * Serves the Feeds dashboard and reads the durable index (feed_messages) built by
 * feeds-indexing. Reading is cheap (DB only); opening the surface triggers a stale-check
 * sync (maybeSyncOnView) so the feed warms right after login. First-ever open does one
 * synchronous index so the user isn't staring at an empty board.
 *
 * ---------------------------------------------------------------------------
 * @module feeds-routes
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.createFeedsRoutes = createFeedsRoutes;
const express_1 = require("express");
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const logger_1 = require("@/shared/logger");
const connectors_routes_1 = require("@/app/routes/connectors-routes");
const feeds_indexing_1 = require("@/app/routes/feeds-indexing");
const kernel_slack_1 = require("./kernel-slack");
const feeds_export_1 = require("./feeds-export");
const logger = (0, logger_1.createChildLogger)({ module: 'feeds-routes' });
const MSG_DEFAULT = 200;
const MSG_MAX = 500;
/** What Sync now says when this account has no Slack connection. */
const SLACK_NOT_CONNECTED = 'Slack is not connected for this account: connect Slack, then sync again.';
const CALLER_OVERRIDE_HEADERS = [
    'x-user-id',
    'x-user-sub',
    'x-tenant-id',
    'x-forwarded-user',
    'x-remote-user',
    'x-auth-user',
    'x-oshal-tenant-id',
    'x-oshal-owner',
    'x-oshal-principal-id',
];
function hasOverrideHeader(headers) {
    if (!headers || typeof headers !== 'object')
        return false;
    return CALLER_OVERRIDE_HEADERS.some((k) => {
        const raw = headers[k];
        if (raw === undefined || raw === null)
            return false;
        return Array.isArray(raw)
            ? raw.some((v) => String(v ?? '').trim().length > 0)
            : String(raw).trim().length > 0;
    });
}
function registerGetAndHead(router, routePath, handler) {
    router.get(routePath, handler);
    if (typeof router.head === 'function') {
        router.head(routePath, handler);
    }
}
function sendReadOnlyPayload(req, res, opts) {
    const bytes = Buffer.byteLength(opts.body, 'utf8');
    res.setHeader('Content-Type', opts.contentType);
    if (opts.disposition)
        res.setHeader('Content-Disposition', opts.disposition);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Length', String(bytes));
    if (req.method === 'HEAD') {
        res.status(200).end();
        return;
    }
    res.status(200).send(opts.body);
}
/** Load-time-only fallback for frameworks predating ctx.appPackageDir (D10). */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';
/**
 * Resolve the Feeds page from the package's tools/ dir (ctx.appPackageDir, captured at
 * factory time per D10), with the load-time env fallback and a final cwd fallback to the
 * framework-resident /feeds page (which stays framework-served for the default toolbar tile).
 */
function feedsIndexHtml(appPackageDir) {
    const candidates = [
        appPackageDir ? path.join(appPackageDir, 'tools', 'feeds.html') : '',
        LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, 'tools', 'feeds.html') : '',
        path.resolve(__dirname, '../tools/feeds.html'),
        path.resolve(process.cwd(), 'src/pages/feeds/index.html'),
    ].filter(Boolean);
    return candidates.find((p) => fs.existsSync(p)) || candidates[candidates.length - 1];
}
/** The authenticated caller's OIDC sub (never client-supplied). */
function callerSub(req) {
    const oidc = req.oidc;
    if (oidc && typeof oidc.isAuthenticated === 'function' && oidc.isAuthenticated()) {
        const sub = (oidc.user || {}).sub || (oidc.user || {}).oid;
        if (sub)
            return String(sub);
    }
    return null;
}
async function slackConnected(ctx, sub) {
    if ((0, kernel_slack_1.nativeSlack)())
        return (0, kernel_slack_1.hasNativeSlack)(ctx);
    return !!(await (0, connectors_routes_1.getValidAccessToken)(ctx.pool, sub, 'slack'));
}
async function syncFeed(ctx, sub) {
    if (!(0, kernel_slack_1.nativeSlack)())
        return { stored: await (0, feeds_indexing_1.indexUserFeed)(ctx, sub), skipped: 0 };
    return (0, kernel_slack_1.indexNativeSlack)(ctx, sub, await (0, feeds_indexing_1.getFeedSettings)(ctx.pool, sub));
}
/**
 * @description Feeds app sub-router.
 * @param ctx - app context (db pool + appPackageDir for the surface)
 * @returns an Express router
 */
function createFeedsRoutes(ctx) {
    const router = (0, express_1.Router)();
    const assetHtml = feedsIndexHtml(ctx.appPackageDir);
    /** GET /api/feeds/dashboard — the surface (loaded in the cockpit iframe + standalone). */
    router.get(['/', '/dashboard'], (_req, res) => {
        res.sendFile(assetHtml, (err) => {
            if (err) {
                logger.error({ err }, 'feeds dashboard serve failed');
                res.status(404).send('Feeds page not found');
            }
        });
    });
    /** GET /api/feeds/status — connected? + settings + last sync. */
    router.get('/status', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not authenticated' });
            return;
        }
        try {
            const connected = await slackConnected(ctx, sub);
            const settings = await (0, feeds_indexing_1.getFeedSettings)(ctx.pool, sub);
            res.json({ connected, settings, connectUrl: '/api/connect/slack/start' });
        }
        catch (err) {
            logger.error({ err }, 'feeds status failed');
            res.status(500).json({ error: err.message });
        }
    });
    /** GET /api/feeds/messages?limit=N — the indexed feed, newest-first (with first-open backfill). */
    router.get('/messages', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not authenticated' });
            return;
        }
        const limit = Math.min(MSG_MAX, Math.max(1, parseInt(String(req.query.limit || ''), 10) || MSG_DEFAULT));
        try {
            if (!(await slackConnected(ctx, sub))) {
                res.json({
                    connected: false,
                    count: 0,
                    messages: [],
                    connectUrl: '/api/connect/slack/start',
                    error: 'not connected',
                });
                return;
            }
            let rows = await readMessages(ctx, sub, limit);
            const hasFilter = Boolean(req.query?.channel || req.query?.type || req.query?.mood || req.query?.q);
            let filter = null;
            if (hasFilter) {
                try {
                    filter = (0, feeds_export_1.parseFeedFilter)((req.query || {}), { defaultLimit: limit, maxLimit: MSG_MAX, strictKeys: false });
                }
                catch {
                    res.status(400).json({ error: 'invalid_feed_filter' });
                    return;
                }
            }
            if ((0, kernel_slack_1.nativeSlack)()) {
                const settings = await (0, feeds_indexing_1.getFeedSettings)(ctx.pool, sub);
                const out = filter ? (0, feeds_export_1.filterFeedMessages)(rows, filter) : rows;
                res.json({ count: out.length, messages: out, lastSyncedAt: settings.lastSyncedAt,
                    sentimentEnabled: settings.sentimentEnabled, syncViaPost: true });
                return;
            }
            // First-ever open: index synchronously so the board isn't empty, then re-read.
            if (rows.length === 0) {
                await (0, feeds_indexing_1.indexUserFeed)(ctx, sub).catch((err) => logger.warn({ err, sub }, 'first-open index failed'));
                rows = await readMessages(ctx, sub, limit);
            }
            else {
                (0, feeds_indexing_1.maybeSyncOnView)(ctx, sub); // warm in the background if stale
            }
            const synced = await (0, feeds_indexing_1.getFeedSettings)(ctx.pool, sub);
            const out = filter ? (0, feeds_export_1.filterFeedMessages)(rows, filter) : rows;
            res.json({ count: out.length, messages: out, lastSyncedAt: synced.lastSyncedAt, sentimentEnabled: synced.sentimentEnabled });
        }
        catch (err) {
            logger.error({ err }, 'feeds messages failed');
            res.status(500).json({ error: err.message });
        }
    });
    const guardExport = (req, res) => {
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not authenticated' });
            return null;
        }
        if (hasOverrideHeader(req.headers)) {
            res.status(400).json({ error: 'caller_override_refused' });
            return null;
        }
        try {
            return { sub, filter: (0, feeds_export_1.parseFeedFilter)((req.query || {}), { defaultLimit: MSG_MAX, maxLimit: MSG_MAX, strictKeys: true }) };
        }
        catch {
            res.status(400).json({ error: 'invalid_feed_filter' });
            return null;
        }
    };
    /** GET/HEAD /api/feeds/export.csv — read-only formula-safe CSV attachment of the caller's filtered messages. */
    registerGetAndHead(router, '/export.csv', async (req, res) => {
        const g = guardExport(req, res);
        if (!g)
            return;
        try {
            if (!(await slackConnected(ctx, g.sub))) {
                res.status(409).json({ error: 'not connected', detail: SLACK_NOT_CONNECTED, connectUrl: '/api/connect/slack/start' });
                return;
            }
            const rows = (0, feeds_export_1.filterFeedMessages)(await readMessages(ctx, g.sub, g.filter.limit), g.filter);
            sendReadOnlyPayload(req, res, {
                contentType: 'text/csv; charset=utf-8',
                disposition: 'attachment; filename="feeds-messages.csv"',
                body: (0, feeds_export_1.messagesToCsv)(rows),
            });
        }
        catch (err) {
            logger.error({ err }, 'feeds CSV export failed');
            res.status(500).json({ error: err.message });
        }
    });
    /** GET/HEAD /api/feeds/export.json — read-only structured JSON digest attachment of the caller's filtered messages. */
    registerGetAndHead(router, '/export.json', async (req, res) => {
        const g = guardExport(req, res);
        if (!g)
            return;
        try {
            if (!(await slackConnected(ctx, g.sub))) {
                res.status(409).json({ error: 'not connected', detail: SLACK_NOT_CONNECTED, connectUrl: '/api/connect/slack/start' });
                return;
            }
            const rows = (0, feeds_export_1.filterFeedMessages)(await readMessages(ctx, g.sub, g.filter.limit), g.filter);
            const settings = await (0, feeds_indexing_1.getFeedSettings)(ctx.pool, g.sub);
            const payload = (0, feeds_export_1.buildFeedDigestPayload)(rows, { filter: g.filter, lastSyncedAt: settings.lastSyncedAt || null });
            sendReadOnlyPayload(req, res, {
                contentType: 'application/json; charset=utf-8',
                disposition: 'attachment; filename="feeds-digest.json"',
                body: `${JSON.stringify(payload, null, 2)}\n`,
            });
        }
        catch (err) {
            logger.error({ err }, 'feeds JSON export failed');
            res.status(500).json({ error: err.message });
        }
    });
    registerFeedsSummaryRoutes(router, ctx, guardExport);
    /** GET /api/feeds/settings — the caller's feed settings. */
    router.get('/settings', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not authenticated' });
            return;
        }
        try {
            res.json(await (0, feeds_indexing_1.getFeedSettings)(ctx.pool, sub));
        }
        catch (err) {
            res.status(500).json({ error: err.message });
        }
    });
    /** PUT /api/feeds/settings — update the caller's feed settings. */
    router.put('/settings', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not authenticated' });
            return;
        }
        const b = req.body || {};
        try {
            const next = await (0, feeds_indexing_1.updateFeedSettings)(ctx.pool, sub, {
                pollEnabled: typeof b.pollEnabled === 'boolean' ? b.pollEnabled : undefined,
                pollIntervalMinutes: b.pollIntervalMinutes != null ? Number(b.pollIntervalMinutes) : undefined,
                maxChannels: b.maxChannels != null ? Number(b.maxChannels) : undefined,
                perChannel: b.perChannel != null ? Number(b.perChannel) : undefined,
                sentimentEnabled: typeof b.sentimentEnabled === 'boolean' ? b.sentimentEnabled : undefined,
            });
            res.json(next);
        }
        catch (err) {
            logger.error({ err }, 'feeds settings update failed');
            res.status(500).json({ error: err.message });
        }
    });
    /** POST /api/feeds/sync — force an index now; returns the row count seen. */
    router.post('/sync', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not authenticated' });
            return;
        }
        try {
            // 409, not 404: the route exists; this account has not connected Slack yet.
            if (!(await slackConnected(ctx, sub))) {
                res.status(409).json({ error: 'not connected', detail: SLACK_NOT_CONNECTED, connectUrl: '/api/connect/slack/start' });
                return;
            }
            const { stored, skipped } = await syncFeed(ctx, sub);
            const settings = await (0, feeds_indexing_1.getFeedSettings)(ctx.pool, sub);
            res.json({ ok: true, stored, ...((0, kernel_slack_1.nativeSlack)() ? { skipped } : {}), lastSyncedAt: settings.lastSyncedAt });
        }
        catch (err) {
            logger.error({ err }, 'feeds sync failed');
            if ((0, kernel_slack_1.nativeSlack)()) {
                const { status, detail } = (0, kernel_slack_1.slackFailure)(err);
                res.status(status).json({ error: 'slack_sync_failed', detail });
                return;
            }
            res.status(500).json({ error: err.message });
        }
    });
    return router;
}
/** Register read-only channel and top-voices summary/attachment routes with GET and HEAD parity. */
function registerFeedsSummaryRoutes(router, ctx, guardExport) {
    const loadFiltered = async (req, res) => {
        const g = guardExport(req, res);
        if (!g)
            return null;
        if (!(await slackConnected(ctx, g.sub))) {
            res.status(409).json({ error: 'not connected', detail: SLACK_NOT_CONNECTED, connectUrl: '/api/connect/slack/start' });
            return null;
        }
        const rows = (0, feeds_export_1.filterFeedMessages)(await readMessages(ctx, g.sub, g.filter.limit), g.filter);
        const settings = await (0, feeds_indexing_1.getFeedSettings)(ctx.pool, g.sub);
        return { rows, filter: g.filter, lastSyncedAt: settings.lastSyncedAt || null };
    };
    registerGetAndHead(router, '/summary', async (req, res) => {
        try {
            const data = await loadFiltered(req, res);
            if (!data)
                return;
            const payload = (0, feeds_export_1.summarizeFeedChannels)(data.rows, { filter: data.filter, lastSyncedAt: data.lastSyncedAt });
            sendReadOnlyPayload(req, res, {
                contentType: 'application/json; charset=utf-8',
                body: JSON.stringify(payload),
            });
        }
        catch (err) {
            logger.error({ err }, 'feeds summary failed');
            res.status(500).json({ error: err.message });
        }
    });
    registerGetAndHead(router, '/channels/export.csv', async (req, res) => {
        try {
            const data = await loadFiltered(req, res);
            if (!data)
                return;
            const payload = (0, feeds_export_1.summarizeFeedChannels)(data.rows, { filter: data.filter, lastSyncedAt: data.lastSyncedAt });
            sendReadOnlyPayload(req, res, {
                contentType: 'text/csv; charset=utf-8',
                disposition: 'attachment; filename="feeds-channels.csv"',
                body: (0, feeds_export_1.channelSummaryToCsv)(payload),
            });
        }
        catch (err) {
            logger.error({ err }, 'feeds channels CSV export failed');
            res.status(500).json({ error: err.message });
        }
    });
    registerGetAndHead(router, '/channels/export.json', async (req, res) => {
        try {
            const data = await loadFiltered(req, res);
            if (!data)
                return;
            const payload = (0, feeds_export_1.summarizeFeedChannels)(data.rows, { filter: data.filter, lastSyncedAt: data.lastSyncedAt });
            sendReadOnlyPayload(req, res, {
                contentType: 'application/json; charset=utf-8',
                disposition: 'attachment; filename="feeds-channels.json"',
                body: `${JSON.stringify((0, feeds_export_1.buildChannelsJsonExport)(payload), null, 2)}\n`,
            });
        }
        catch (err) {
            logger.error({ err }, 'feeds channels JSON export failed');
            res.status(500).json({ error: err.message });
        }
    });
    registerGetAndHead(router, '/voices/summary', async (req, res) => {
        try {
            const data = await loadFiltered(req, res);
            if (!data)
                return;
            const payload = (0, feeds_export_1.summarizeFeedVoices)(data.rows, { filter: data.filter, lastSyncedAt: data.lastSyncedAt });
            sendReadOnlyPayload(req, res, {
                contentType: 'application/json; charset=utf-8',
                body: JSON.stringify(payload),
            });
        }
        catch (err) {
            logger.error({ err }, 'feeds voices summary failed');
            res.status(500).json({ error: err.message });
        }
    });
    registerGetAndHead(router, '/voices/export.csv', async (req, res) => {
        try {
            const data = await loadFiltered(req, res);
            if (!data)
                return;
            const payload = (0, feeds_export_1.summarizeFeedVoices)(data.rows, { filter: data.filter, lastSyncedAt: data.lastSyncedAt });
            sendReadOnlyPayload(req, res, {
                contentType: 'text/csv; charset=utf-8',
                disposition: 'attachment; filename="feeds-voices.csv"',
                body: (0, feeds_export_1.voicesSummaryToCsv)(payload),
            });
        }
        catch (err) {
            logger.error({ err }, 'feeds voices CSV export failed');
            res.status(500).json({ error: err.message });
        }
    });
    registerGetAndHead(router, '/voices/export.json', async (req, res) => {
        try {
            const data = await loadFiltered(req, res);
            if (!data)
                return;
            const payload = (0, feeds_export_1.summarizeFeedVoices)(data.rows, { filter: data.filter, lastSyncedAt: data.lastSyncedAt });
            sendReadOnlyPayload(req, res, {
                contentType: 'application/json; charset=utf-8',
                disposition: 'attachment; filename="feeds-voices.json"',
                body: `${JSON.stringify(payload, null, 2)}\n`,
            });
        }
        catch (err) {
            logger.error({ err }, 'feeds voices JSON export failed');
            res.status(500).json({ error: err.message });
        }
    });
}
/** Read the indexed feed for a user, newest-first, in the shape the surface expects. */
async function readMessages(ctx, userSub, limit) {
    const rows = (await ctx.pool.query(`SELECT channel_id, channel_name, channel_type, author_id, author_name, text, ts, posted_at, sentiment, sentiment_label
       FROM feed_messages WHERE user_sub = $1 AND source = 'slack'
       ORDER BY posted_at DESC LIMIT $2`, [userSub, limit])).rows;
    return rows.map((r) => ({
        channelId: r.channel_id,
        channel: r.channel_name || r.channel_id,
        type: r.channel_type || 'channel',
        userId: r.author_id,
        user: r.author_name || r.author_id,
        text: r.text || '',
        ts: r.ts,
        time: new Date(r.posted_at).toISOString(),
        sentiment: r.sentiment != null ? Number(r.sentiment) : null,
        sentimentLabel: r.sentiment_label || null,
    }));
}
