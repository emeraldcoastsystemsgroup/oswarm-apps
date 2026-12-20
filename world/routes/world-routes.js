"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createWorldRoutes = createWorldRoutes;
/**
 * /api/world — the surface over the World-Intelligence Service (Layer B).
 *
 * World data is SHARED + public (market/news/sentiment), and it's fed by machines (the news-aggregator
 * bot, cron feeders) — not per-user. So this is mounted WITHOUT the OIDC wall: writes are token-guarded
 * (WORLD_INGEST_TOKEN) for machine-to-machine posting; reads are open. Start-param gated inside the
 * factory (ENABLE_WORLD_INTELLIGENCE) → 503 when disabled.
 */
const express_1 = require("express");
const node_crypto_1 = require("node:crypto");
const logger_1 = require("@/shared/logger");
const world_intelligence_service_1 = require("@/features/world-data/world-intelligence-service");
const world_types_1 = require("@/features/world-data/world-types");
const outlet_ratings_1 = require("@/features/world-data/outlet-ratings");
const news_fetcher_1 = require("@/features/world-data/news-fetcher");
const world_app_html_1 = require("./world-app-html");
const world_export_1 = require("./world-export");
const logger = (0, logger_1.createChildLogger)({ module: 'world-routes' });
const WORLD_TOKEN_HEADER = 'x-world-ingest-token';
/** Compare credentials without a content-dependent equality branch. */
function tokenMatches(candidate, expected) {
    const candidateBytes = Buffer.from(candidate, 'utf8');
    const expectedBytes = Buffer.from(expected, 'utf8');
    return candidateBytes.length === expectedBytes.length
        && (0, node_crypto_1.timingSafeEqual)(candidateBytes, expectedBytes);
}
/** Read only credential headers; query parameters are never an authentication source. */
function readWriteCredentials(req) {
    const auth = req.header('authorization') || '';
    const bearer = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim() || '';
    return { bearer, dedicated: (req.header(WORLD_TOKEN_HEADER) || '').trim() };
}
/** @description Whether a World archive read failed on the kernel's read bound rather than on its query. */
function archiveTimedOut(error) {
    return /World archive read timed out/i.test(String(error?.message ?? error));
}
/**
 * @description Run a World archive read, and once more if the first ran past the archive's read bound: the
 * first read after the kernel starts is cold (observed 1602 ms against a 1.6 s bound, then 404 ms, then ~50 ms).
 * @param read - The read.
 * @param operation - What is read, for the log.
 * @returns The read's answer; a second timeout or any other failure rejects as before.
 */
function retryColdRead(read, operation) {
    return read().catch((error) => {
        if (!archiveTimedOut(error))
            throw error;
        logger.warn({ operation }, 'World archive read timed out on a cold read; retrying once');
        return read();
    });
}
function registerGetAndHead(router, path, handler) {
    router.get(path, handler);
    if (typeof router.head === 'function') {
        router.head(path, handler);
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
function mountNeighborsExportRoutes(router, svc) {
    const handle = (format) => (req, res) => {
        const overrideErr = (0, world_export_1.rejectWorldOverrideHeaders)(req.headers);
        if (overrideErr) {
            res.status(400).json({ error: overrideErr.error, message: overrideErr.message });
            return;
        }
        if (!svc) {
            res.status(503).json({ error: 'world intelligence disabled' });
            return;
        }
        const parsed = (0, world_export_1.parseWorldNeighborsExportQuery)(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error, message: parsed.message });
            return;
        }
        retryColdRead(() => svc.neighbors(parsed.id, parsed.depth), `neighbors-export-${format}`)
            .then((rows) => {
            const filename = `world-neighbors-${(0, world_export_1.safeEntitySlug)(parsed.id)}-d${parsed.depth}.${format}`;
            const list = rows;
            const body = format === 'csv'
                ? (0, world_export_1.neighborsToCsv)(list, parsed)
                : JSON.stringify((0, world_export_1.buildNeighborsJsonExport)(parsed, list), null, 2);
            sendReadOnlyPayload(req, res, {
                contentType: format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
                disposition: `attachment; filename="${filename}"`,
                body,
            });
        })
            .catch((e) => {
            logger.error({ err: e }, `world neighbors ${format} export failed`);
            if (archiveTimedOut(e)) {
                res.status(503).json({ error: 'archive_unavailable', message: 'The World archive did not answer in time. Try again in a moment.' });
                return;
            }
            res.status(500).json({ error: 'read failed' });
        });
    };
    registerGetAndHead(router, '/neighbors/export.csv', handle('csv'));
    registerGetAndHead(router, '/neighbors/export.json', handle('json'));
}
function mountEntitiesExportRoutes(router, svc) {
    const handle = (mode) => (req, res) => {
        const overrideErr = (0, world_export_1.rejectWorldOverrideHeaders)(req.headers);
        if (overrideErr) {
            res.status(400).json({ error: overrideErr.error, message: overrideErr.message });
            return;
        }
        if (!svc) {
            res.status(503).json({ error: 'world intelligence disabled' });
            return;
        }
        const parsed = (0, world_export_1.parseWorldEntitiesExportQuery)(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error, message: parsed.message });
            return;
        }
        retryColdRead(() => svc.listEntities(parsed.limit), `entities-${mode}`)
            .then((rows) => {
            const list = rows;
            const suffix = parsed.kind ? `-${parsed.kind}` : '';
            if (mode === 'summary') {
                sendReadOnlyPayload(req, res, {
                    contentType: 'application/json; charset=utf-8',
                    body: JSON.stringify((0, world_export_1.buildWorldEntitiesSummary)(parsed, list)),
                });
                return;
            }
            const body = mode === 'csv'
                ? (0, world_export_1.entitiesToCsv)(list, parsed)
                : JSON.stringify((0, world_export_1.buildWorldEntitiesJsonExport)(parsed, list), null, 2);
            sendReadOnlyPayload(req, res, {
                contentType: mode === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
                disposition: `attachment; filename="world-subjects${suffix}.${mode}"`,
                body,
            });
        })
            .catch((e) => {
            logger.error({ err: e }, `world entities ${mode} failed`);
            if (archiveTimedOut(e)) {
                res.status(503).json({ error: 'archive_unavailable', message: 'The World archive did not answer in time. Try again in a moment.' });
                return;
            }
            res.status(500).json({ error: 'read failed' });
        });
    };
    registerGetAndHead(router, '/entities/summary', handle('summary'));
    registerGetAndHead(router, '/entities/export.csv', handle('csv'));
    registerGetAndHead(router, '/entities/export.json', handle('json'));
}
function createWorldRoutes() {
    const router = (0, express_1.Router)();
    const svc = (0, world_intelligence_service_1.createWorldIntelligenceService)();
    const token = (process.env.WORLD_INGEST_TOKEN || '').trim();
    if (svc)
        logger.info('World-Intelligence Service enabled (/api/world)');
    else
        logger.info('World-Intelligence Service disabled (ENABLE_WORLD_INTELLIGENCE / ARANGO_URL / TSDB_URL)');
    // Shared-secret guard for machine writes. FAIL-CLOSED: with no WORLD_INGEST_TOKEN
    // configured the write endpoints reject everything (this router is mounted WITHOUT
    // the OIDC wall, so an unset token previously left them open to the internet).
    const sendDisabled = (req, res, payload = {}) => {
        if (req.query.surface === '1') {
            res.json({
                enabled: false,
                message: 'World Intelligence is not configured. Set ENABLE_WORLD_INTELLIGENCE with graph and series backends to activate this surface.',
                ...payload,
            });
            return true;
        }
        res.status(503).json({ error: 'world intelligence disabled' });
        return true;
    };
    const guard = async (req, res, next) => {
        if (Object.prototype.hasOwnProperty.call(req.query, 'token')) {
            logger.warn({ method: req.method, path: req.path, queryTokenPresent: true }, 'World ingest rejected: URL query credentials are prohibited');
            res.status(401).json({ error: 'query_token_not_allowed' });
            return;
        }
        const native = svc;
        if (native?.runtimeKind === 'native-scoped') {
            try {
                await native.authorizeWrite();
                next();
            }
            catch {
                res.status(403).json({ error: 'native_world_write_refused' });
            }
            return;
        }
        if (!token) {
            logger.warn('World ingest rejected: WORLD_INGEST_TOKEN is not configured');
            res.status(401).json({ error: 'world ingest token not configured' });
            return;
        }
        const credentials = readWriteCredentials(req);
        if ([credentials.bearer, credentials.dedicated].some((value) => tokenMatches(value, token))) {
            next();
            return;
        }
        logger.warn({
            method: req.method,
            path: req.path,
            bearerPresent: credentials.bearer.length > 0,
            dedicatedHeaderPresent: credentials.dedicated.length > 0,
        }, 'World ingest authentication rejected');
        res.status(401).json({ error: 'unauthorized' });
    };
    /** POST /api/world/contribute — a WorldContribution → upsert graph + append series. */
    router.post('/contribute', guard, (req, res) => {
        if (!svc) {
            res.status(503).json({ error: 'world intelligence disabled' });
            return;
        }
        const parsed = world_types_1.WorldContributionSchema.safeParse(req.body || {});
        if (!parsed.success) {
            res.status(400).json({ error: 'invalid contribution', details: parsed.error.issues });
            return;
        }
        svc.ingest(parsed.data)
            .then((result) => res.json({ ok: true, result }))
            .catch((e) => { logger.error({ err: e }, 'world ingest failed'); res.status(500).json({ error: 'ingest failed' }); });
    });
    /** GET /api/world/metric?entity=&metric=&days= — the historical series avg (the join's world side). */
    router.get('/metric', (req, res) => {
        if (!svc) {
            sendDisabled(req, res, { value: null, points: 0 });
            return;
        }
        const entity = String(req.query.entity || '');
        const metric = String(req.query.metric || 'sentiment');
        const days = Number(req.query.days) || 90;
        if (!entity) {
            res.status(400).json({ error: 'entity required' });
            return;
        }
        svc.metricAvg(entity, metric, days)
            .then((r) => res.json(r))
            .catch((e) => { logger.error({ err: e }, 'world metric read failed'); res.status(500).json({ error: 'read failed' }); });
    });
    /** POST /api/world/seed-outlets — seed the known outlets' identity nodes into the graph and clear the
     *  rating props the retired seed table wrote there (ratings are observed on read, never seeded). */
    router.post('/seed-outlets', guard, (req, res) => {
        if (!svc) {
            res.status(503).json({ error: 'world intelligence disabled' });
            return;
        }
        svc.ingest((0, outlet_ratings_1.buildOutletSeedContribution)(new Date().toISOString()))
            .then((result) => res.json({ ok: true, result }))
            .catch((e) => { logger.error({ err: e }, 'outlet seed failed'); res.status(500).json({ error: 'seed failed' }); });
    });
    /** POST /api/world/ingest-news?q=&entity=&label=&sources= — pull the requested registry feeds for a
     *  query, classify each item, score news/social sentiment (via the swarm's Claude creds), and ingest
     *  per-source contributions. `sources` = comma-sep feed ids (default google-news,bing-news). */
    router.post('/ingest-news', guard, (req, res) => {
        if (!svc) {
            res.status(503).json({ error: 'world intelligence disabled' });
            return;
        }
        const body = (req.body || {});
        const q = String(req.query.q || body.q || '');
        const entity = String(req.query.entity || body.entity || '');
        const label = String(req.query.label || body.label || q);
        const limit = Number(req.query.limit || body.limit) || 15;
        const rawSources = req.query.sources ?? body.sources;
        const sources = Array.isArray(rawSources)
            ? rawSources
            : (typeof rawSources === 'string' && rawSources.trim() ? rawSources.split(',').map((s) => s.trim()).filter(Boolean) : undefined);
        if (!q || !entity) {
            res.status(400).json({ error: 'q and entity required' });
            return;
        }
        (0, news_fetcher_1.ingestFeeds)(svc, q, entity, label, sources, { limit })
            .then((result) => res.json({ ok: true, result }))
            .catch((e) => { logger.error({ err: e }, 'feed ingest failed'); res.status(500).json({ error: 'feed ingest failed' }); });
    });
    /** GET /api/world/sentiment?entity=&days= — BIAS-AWARE sentiment read through oshal's own observed
     *  outlet ratings: the lean axis, balanced, consensus, reliability-weighted, and per-source ratings with
     *  their counts and date range. The signal a naive average destroys. */
    router.get('/sentiment', (req, res) => {
        if (!svc) {
            sendDisabled(req, res, {
                naive: null,
                reliabilityWeighted: null,
                lean: { balanced: null, consensus: 'unavailable', byLean: {} },
                bySource: [],
                ratings: null,
            });
            return;
        }
        const entity = String(req.query.entity || '');
        const days = Number(req.query.days) || 90;
        if (!entity) {
            res.status(400).json({ error: 'entity required' });
            return;
        }
        retryColdRead(() => svc.sentimentBreakdown(entity, days), 'sentiment')
            .then((r) => res.json(r))
            .catch((e) => {
            logger.error({ err: e }, 'world sentiment read failed');
            if (archiveTimedOut(e)) {
                res.status(503).json({ error: 'archive_unavailable', message: 'The World archive did not answer in time. Try again in a moment.' });
                return;
            }
            res.status(500).json({ error: 'read failed' });
        });
    });
    /** GET/HEAD /api/world/sentiment/export.csv — formula-safe RFC 4180 CSV attachment of observed-rating sentiment by source. */
    registerGetAndHead(router, '/sentiment/export.csv', (req, res) => {
        const overrideErr = (0, world_export_1.rejectWorldOverrideHeaders)(req.headers);
        if (overrideErr) {
            res.status(400).json({ error: overrideErr.error, message: overrideErr.message });
            return;
        }
        if (!svc) {
            res.status(503).json({ error: 'world intelligence disabled' });
            return;
        }
        const parsed = (0, world_export_1.parseWorldExportQuery)(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error, message: parsed.message });
            return;
        }
        retryColdRead(() => svc.sentimentBreakdown(parsed.entity, parsed.days), 'sentiment-export-csv')
            .then((r) => {
            const filename = `world-sentiment-${(0, world_export_1.safeEntitySlug)(parsed.entity)}-${parsed.days}d.csv`;
            sendReadOnlyPayload(req, res, {
                contentType: 'text/csv; charset=utf-8',
                disposition: `attachment; filename="${filename}"`,
                body: (0, world_export_1.sentimentToCsv)(r, parsed),
            });
        })
            .catch((e) => {
            logger.error({ err: e }, 'world sentiment csv export failed');
            if (archiveTimedOut(e)) {
                res.status(503).json({ error: 'archive_unavailable', message: 'The World archive did not answer in time. Try again in a moment.' });
                return;
            }
            res.status(500).json({ error: 'read failed' });
        });
    });
    /** GET/HEAD /api/world/sentiment/export.json — allowlisted JSON attachment of observed-rating sentiment breakdown. */
    registerGetAndHead(router, '/sentiment/export.json', (req, res) => {
        const overrideErr = (0, world_export_1.rejectWorldOverrideHeaders)(req.headers);
        if (overrideErr) {
            res.status(400).json({ error: overrideErr.error, message: overrideErr.message });
            return;
        }
        if (!svc) {
            res.status(503).json({ error: 'world intelligence disabled' });
            return;
        }
        const parsed = (0, world_export_1.parseWorldExportQuery)(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error, message: parsed.message });
            return;
        }
        retryColdRead(() => svc.sentimentBreakdown(parsed.entity, parsed.days), 'sentiment-export-json')
            .then((r) => {
            const filename = `world-sentiment-${(0, world_export_1.safeEntitySlug)(parsed.entity)}-${parsed.days}d.json`;
            sendReadOnlyPayload(req, res, {
                contentType: 'application/json; charset=utf-8',
                disposition: `attachment; filename="${filename}"`,
                body: JSON.stringify((0, world_export_1.buildSentimentJsonExport)(parsed, r), null, 2),
            });
        })
            .catch((e) => {
            logger.error({ err: e }, 'world sentiment json export failed');
            if (archiveTimedOut(e)) {
                res.status(503).json({ error: 'archive_unavailable', message: 'The World archive did not answer in time. Try again in a moment.' });
                return;
            }
            res.status(500).json({ error: 'read failed' });
        });
    });
    /** GET /api/world/pulls?entity=&days= — pull-rate accounting: per source, fetched vs unique vs new. */
    router.get('/pulls', (req, res) => {
        if (!svc) {
            sendDisabled(req, res, { bySource: [] });
            return;
        }
        const entity = String(req.query.entity || '');
        const days = Number(req.query.days) || 30;
        if (!entity) {
            res.status(400).json({ error: 'entity required' });
            return;
        }
        retryColdRead(() => svc.pullStats(entity, days), 'pulls')
            .then((r) => res.json(r))
            .catch((e) => {
            logger.error({ err: e }, 'world pulls read failed');
            if (archiveTimedOut(e)) {
                res.status(503).json({ error: 'archive_unavailable', message: 'The World archive did not answer in time. Try again in a moment.' });
                return;
            }
            res.status(500).json({ error: 'read failed' });
        });
    });
    /** POST /api/world/backtest?entity=&days= — replay archived items through the current classifier and
     *  report sentiment drift, directional agreement, and entity-extraction stability. (Uses the swarm
     *  Claude creds, so it's a write-class op → token-guarded even though it persists nothing.) */
    router.post('/backtest', guard, (req, res) => {
        if (!svc) {
            res.status(503).json({ error: 'world intelligence disabled' });
            return;
        }
        const entity = String(req.query.entity || (req.body || {}).entity || '');
        const days = Number(req.query.days || (req.body || {}).days) || 30;
        const limit = Number(req.query.limit || (req.body || {}).limit) || 40;
        if (!entity) {
            res.status(400).json({ error: 'entity required' });
            return;
        }
        (0, news_fetcher_1.backtest)(svc, entity, days, { limit })
            .then((r) => res.json({ ok: true, result: r }))
            .catch((e) => { logger.error({ err: e }, 'world backtest failed'); res.status(500).json({ error: 'backtest failed' }); });
    });
    /** GET /api/world/neighbors?id=&depth= — graph neighbourhood of a world node. */
    router.get('/neighbors', (req, res) => {
        if (!svc) {
            sendDisabled(req, res, { neighbors: [] });
            return;
        }
        const id = String(req.query.id || '');
        const depth = Number(req.query.depth) || 1;
        if (!id) {
            res.status(400).json({ error: 'id required' });
            return;
        }
        svc.neighbors(id, depth)
            .then((neighbors) => res.json({ neighbors }))
            .catch((e) => { logger.error({ err: e }, 'world neighbors read failed'); res.status(500).json({ error: 'read failed' }); });
    });
    mountNeighborsExportRoutes(router, svc);
    /** GET /api/world/entities?limit= — the catalog of tracked subjects (for the surface + tool). */
    router.get('/entities', (req, res) => {
        if (!svc) {
            sendDisabled(req, res, { entities: [] });
            return;
        }
        const limit = Number(req.query.limit) || 50;
        svc.listEntities(limit)
            .then((entities) => res.json({ entities }))
            .catch((e) => { logger.error({ err: e }, 'world entities read failed'); res.status(500).json({ error: 'read failed' }); });
    });
    mountEntitiesExportRoutes(router, svc);
    /** GET /api/world/app — the cockpit World Intelligence surface (read-only dashboard). */
    router.get('/app', (_req, res) => {
        res.type('html').send(world_app_html_1.WORLD_APP_HTML);
    });
    return router;
}
