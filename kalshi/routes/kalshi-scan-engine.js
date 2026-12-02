"use strict";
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
exports.KALSHI_SCAN_DEFAULTS = exports.DEPLOYMENT_SCOPE = exports.SCAN_STRATEGY = void 0;
exports.readCalibration = readCalibration;
exports.calibrationPaths = calibrationPaths;
exports.loadCalibration = loadCalibration;
exports.calibrationMissing = calibrationMissing;
exports.scanUnavailableReason = scanUnavailableReason;
exports.evaluableMarket = evaluableMarket;
exports.ensureScanSchema = ensureScanSchema;
exports.manifestScanDefaults = manifestScanDefaults;
exports.manifestSettingsSchema = manifestSettingsSchema;
exports.readSettingsRow = readSettingsRow;
exports.appIsActive = appIsActive;
exports.withScanLease = withScanLease;
exports.writeSettingsRow = writeSettingsRow;
exports.resolveConfig = resolveConfig;
exports.readSnapshot = readSnapshot;
exports.writeSnapshot = writeSnapshot;
exports.stakeGate = stakeGate;
exports.recordPredictions = recordPredictions;
exports.runScan = runScan;
exports.alertedTickers = alertedTickers;
exports.alertsSentToday = alertsSentToday;
exports.recordAlert = recordAlert;
exports.pruneAlertLedger = pruneAlertLedger;
exports.listAlerts = listAlerts;
exports.alertRecord = alertRecord;
exports.alertAudience = alertAudience;
exports.lookupMarketLive = lookupMarketLive;
/**
 * Kalshi scan ENGINE — the scan itself, its durable snapshot, and its settings/alert stores.
 *
 * WHY THIS MODULE EXISTS (operator report, 2026-07-30): the scan used to run on demand, inside the
 * `GET /scan` request, behind a 2-minute in-process cache. The live api's own log shows what that
 * costs — `openPaged=60000 evaluable=6 hands=1 ms=23125`: opening the app paid a 23-second feed
 * walk (60 pages of 1000 at the public tier's ~3 rps), and every api recreate threw the cache away
 * so the next visitor paid again. The scan is deployment-wide PUBLIC market data — there is no
 * reason for a person to wait on it. So it moved off the request path: the poller in
 * kalshi-scan-cron.ts runs it on a configured cadence and writes a snapshot here; the route serves
 * the snapshot instantly and reports its age.
 *
 * The snapshot is in POSTGRES, not memory, on purpose: an in-process cache dies on every api
 * recreate (the career-hunter cron learned the same lesson the hard way), which is exactly when a
 * cold 23-second scan hurts most.
 *
 * Three small owned tables (created idempotently here AND shipped as a migration, because
 * APP_PACKAGE_MIGRATIONS is a flag and this app must work either way):
 *   kalshi_scan_snapshots — the latest scan payload (one row, id = 1).
 *   kalshi_scan_settings  — config overrides: scope '__deployment__' (cadence) or a user_sub (alerts).
 *   kalshi_scan_alerts    — per-user first-seen alert ledger: dedup + the rolling daily budget.
 *
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * DATE/TIME           | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 2026-07-30 03:35:00 | roger.murphy@emeraldcoastsystemsgroup.com   | Initial — runScan (moved verbatim out of the request path in kalshi-routes, now cadence/bound-driven), the durable snapshot store, the manifest+DB config resolution (reads this package's OWN oshal-app.yaml for defaults), the settings store with per-scope allow-lists, and the alert ledger (first-seen dedup + rolling-day budget).
 * 2026-09-04 23:40:00 | roger.murphy@emeraldcoastsystemsgroup.com   | listAlerts joins each alert to its pre-registered prediction (same ticker, SCAN_STRATEGY) so the Alerts tab carries the settlement OUTCOME — settled, won, one-contract P&L — and alertRecord folds the whole ledger into a W-L line. The grades were always there (recordPredictions + the daily grader); the surface just never showed them per alert (operator, 2026-09-04: "where is the win/loss record").
 * 2026-09-04 23:55:00 | roger.murphy@emeraldcoastsystemsgroup.com   | recordContrarianPredictions — the zero-stake "contrarian-extreme" sibling of every extreme scan hand (rule in kalshi-scan-config.ts), inserted into the same immutable ledger right after the scan's own predictions so the daily grader and the Scorecard tab treat it like any strategy. Operator, 2026-09-04: "bet against ourselves at the extremes - forward test it".
 * 2026-10-10 00:00:00 | maintainer@emeraldcoastsystemsgroup.com     | ensureScanSchema issues no DDL on the native kernel (OSHAL_EGRESS=kernel): the declared migrations 074-076 provision these tables there, and the runtime ALTER and DESC index made every read refuse with "SQL mutation requires original writer admission" (logged as "kalshi scan schema ensure failed" once per read). The runtime CREATE TABLE for kalshi_scan_alerts now declares batch_id itself, as migration 076 does.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | The calibration table is read from this package's own directory (<appPackageDir>/data/kalshi-calibration.json) before the legacy <cwd>/config-seed copy; the native runtime has no config-seed, so every scan failed with "calibration table missing — run scripts/oshal-kalshi-calibration.ts", a script that does not exist there. A missing table now names both places it was looked for. scanUnavailableReason says, before any SQL or feed read, why a scan cannot run on this installation: no Kalshi market-feed reader in the runtime (the native runtime provides none) or no calibration table. Guard: tests/kalshi-scan-schedule.test.js.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | lookupMarketLive reads ONE market from Kalshi's public API (never a feed walk) and prices it against the shipped calibration table for GET /markets/:ticker's Look up; it lives here, not in the routes, so the structural guard that keeps the feed reader out of kalshi-routes still holds. Refusals are typed: no market reader (503), no calibration table (503), unknown ticker (404).
 * 7 | maintainer@emeraldcoastsystemsgroup.com | The snapshot keeps every market the walk kept (payload.markets, one browse row each: book, horizon, the evaluator's better-side hand or why it skipped the market), not only the playable hands, so the Markets tab and the quant can browse Kalshi and explain every verdict (kalshi-market-explainer). Guard: tests/kalshi-markets-routes.test.js.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | The package ships its calibration table (data/kalshi-calibration.json, the platform study's table generated 2026-07-13, with a provenance block), so the scan can run on the native runtime. A missing table's sentence is in words: the page printed it as the gate reason with /package/... file paths in it; the places looked are logged instead. Guard: tests/kalshi-calibration-shipped.test.js.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | appIsActive answers true on the native kernel without a query: there is no swarm_applications registry there, the package's SQL namespace answered the query with zero rows, and every scheduled tick quit with app_inactive (live 2026-10-30, 41 ticks, no scan). The kernel ticks only an installed, active application with a standing activation. Off the kernel the Docker stack's registry check is unchanged. Guard: tests/kalshi-scan-schedule.test.js.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | The scan and the live lookup read the calibration table through readCalibration: the newest table the package rebuilt from Kalshi's tape (lib/kalshi-calibration-store.js), else the shipped one (T48).
 * 11 | maintainer@emeraldcoastsystemsgroup.com | The scan records its hands with one read of the tickers each strategy already holds and plain INSERTs of the new ones (recordPredictions), not one `INSERT ... ON CONFLICT (strategy, ticker) DO NOTHING` per hand: on the native kernel an ON CONFLICT insert loads the whole kalshi_predictions table, so each hand cost a full read of Roger's 13,785 rows and the background tick ran to its 300 s limit (2026-11-30, PackageScheduleRefused). The ledger keeps the first-seen row as before; a row a concurrent scan stored first is skipped.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | 1.10.6: a strategy's new predictions are written in one INSERT of up to 50 rows instead of one each (each INSERT read every stored row of its strategy for the (strategy, ticker) key on the native kernel: about 240,000-630,000 rows a scan on production); a refused statement falls back to one row at a time, so a duplicate is still skipped and a failure still logged. The scan reads the scorecard once and applies the kernel's stake rule to it (stakeGate) instead of reading the whole ledger twice.
 *
 * @module kalshi-scan-engine
 */
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const logger_1 = require("@/shared/logger");
const prediction_markets_1 = require("@/features/prediction-markets");
const kalshi_scan_config_1 = require("./kalshi-scan-config");
Object.defineProperty(exports, "KALSHI_SCAN_DEFAULTS", { enumerable: true, get: function () { return kalshi_scan_config_1.KALSHI_SCAN_DEFAULTS; } });
const kalshi_market_explainer_1 = require("./kalshi-market-explainer");
const log = (0, logger_1.createChildLogger)({ module: 'kalshi-scan-engine' });
/** The calibration rebuild's storage (lib/kalshi-calibration-store.js): the newest rebuilt table, else the shipped one. */
const calibrationStore = require('../lib/kalshi-calibration-store');
/**
 * @description The calibration table the scan and the pages read: the newest table this package rebuilt from Kalshi's
 * tape (the background tick's calibration turns), else the table the package ships. A failed read of the rebuilt table is
 * logged and the shipped table is used.
 * @param pool - The caller's pool.
 * @param appPackageDir - This package's directory, where the shipped table is.
 * @returns The table, its time, and whether it was rebuilt or shipped.
 */
async function readCalibration(pool, appPackageDir) {
    return calibrationStore.calibrationTableFor(pool, () => loadCalibration(appPackageDir), (err) => log.error({ err }, 'kalshi: the rebuilt calibration table could not be read; the shipped table is used'));
}
/** The scan's hands come from the calibration engine — score them under that name. */
exports.SCAN_STRATEGY = 'calibration';
/** Deployment-scope settings row key (a real user_sub can never collide: subs never start with '__'). */
exports.DEPLOYMENT_SCOPE = '__deployment__';
/* ── calibration table ──────────────────────────────────────────────────────── */
/**
 * @description Where the calibration table may live, in the order they are read: this package's own copy, then
 * the legacy platform's config-seed directory (which the native runtime does not have).
 * @param appPackageDir - This package's directory (ctx.appPackageDir), when known.
 * @returns Absolute candidate paths.
 */
function calibrationPaths(appPackageDir) {
    const own = appPackageDir ? [path.join(appPackageDir, 'data', 'kalshi-calibration.json')] : [];
    return [...own, path.resolve(process.cwd(), 'config-seed', 'kalshi-calibration.json')];
}
/**
 * @description Load the settled-tape calibration table + its file mtime (null when absent).
 * @param appPackageDir - This package's directory, searched first.
 * @returns The table, its mtime and the path it came from; all null when no candidate is readable.
 */
function loadCalibration(appPackageDir) {
    for (const p of calibrationPaths(appPackageDir)) {
        try {
            const stat = fs.statSync(p);
            return { table: JSON.parse(fs.readFileSync(p, 'utf8')), mtime: stat.mtime.toISOString(), path: p };
        }
        catch {
            // not here (or unreadable): try the next place
        }
    }
    return { table: null, mtime: null, path: null };
}
/**
 * @description The sentence for a missing calibration table, in words a person reads on the page: no file paths
 * (the places looked are logged), and that a scan ranks nothing without it.
 * @param appPackageDir - This package's directory.
 * @returns The sentence.
 */
function calibrationMissing(appPackageDir) {
    log.warn({ looked: calibrationPaths(appPackageDir) }, 'kalshi calibration table not found');
    return 'No calibration table is installed with Kalshi on this installation. The scan ranks markets against '
        + 'that table of settled markets, so it cannot run without it.';
}
/**
 * @description Why a scan cannot run on this installation, checked before any SQL or feed read; null when it can.
 * The native runtime provides no Kalshi market-feed reader, and without the calibration table nothing can be ranked.
 * @param appPackageDir - This package's directory.
 * @returns The reason, or null.
 */
function scanUnavailableReason(appPackageDir) {
    const reader = { listMarketsFiltered: prediction_markets_1.listMarketsFiltered, getSeriesMeta: prediction_markets_1.getSeriesMeta, rankHands: prediction_markets_1.rankHands, mayStrategyStake: prediction_markets_1.mayStrategyStake };
    const missing = Object.entries(reader).filter(([, fn]) => typeof fn !== 'function').map(([name]) => name);
    if (missing.length) {
        return 'No Kalshi market feed is connected on this installation: the runtime provides no prediction-markets '
            + `market reader (${missing.join(', ')}), so the background scan cannot walk Kalshi's open markets.`;
    }
    return loadCalibration(appPackageDir).table ? null : calibrationMissing(appPackageDir);
}
/** Evaluable = real single market with a two-sided book and at least one trade printed. */
function evaluableMarket(m) {
    return !m.isMultivariate && m.yesAsk > 0 && m.noAsk > 0 && m.volume > 0;
}
/* ── owned schema (idempotent; mirrors the shipped migration) ───────────────── */
let schemaReady = null;
/**
 * @description Create this app's scan tables if absent. Runs once per process, awaited by every
 * caller — the package must work whether or not APP_PACKAGE_MIGRATIONS applied migrations/. On the
 * native kernel it issues nothing: the kernel provisions the declared migrations, and a read there
 * may not declare or alter schema.
 * @param pool - Postgres pool.
 * @returns Resolves when the schema is present (or the attempt failed and was logged).
 */
function ensureScanSchema(pool) {
    // The native kernel provisions the declared migrations (074-076) itself, and a read there may not
    // declare or alter schema: the runtime DDL below would make every read refuse.
    if (process.env.OSHAL_EGRESS === 'kernel')
        return Promise.resolve();
    if (!schemaReady) {
        schemaReady = (async () => {
            await pool.query(`
        CREATE TABLE IF NOT EXISTS kalshi_scan_snapshots (
          id INTEGER PRIMARY KEY, payload JSONB NOT NULL,
          generated_at TIMESTAMPTZ NOT NULL DEFAULT now(), scan_ms INTEGER
        );
        CREATE TABLE IF NOT EXISTS kalshi_scan_settings (
          scope_key TEXT PRIMARY KEY, settings JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS kalshi_scan_alerts (
          id BIGSERIAL PRIMARY KEY, user_sub TEXT NOT NULL, ticker TEXT NOT NULL,
          strength TEXT, edge_net NUMERIC, channel TEXT, delivered BOOLEAN NOT NULL DEFAULT FALSE,
          detail JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          batch_id UUID,
          CONSTRAINT kalshi_scan_alerts_user_ticker UNIQUE (user_sub, ticker)
        );
        -- batch_id groups the hands announced TOGETHER; the daily budget counts batches, not rows.
        ALTER TABLE kalshi_scan_alerts ADD COLUMN IF NOT EXISTS batch_id UUID;
        CREATE INDEX IF NOT EXISTS idx_kalshi_scan_alerts_user ON kalshi_scan_alerts (user_sub, created_at DESC);
      `);
        })().catch((err) => { schemaReady = null; log.error({ err }, 'kalshi scan schema ensure failed'); });
    }
    return schemaReady;
}
/* ── config: manifest defaults + DB overrides ───────────────────────────────── */
let manifestCache = null;
const MANIFEST_TTL_MS = 60_000;
/**
 * @description Parse this package's OWN oshal-app.yaml. Cached for a minute so an edited manifest
 * is picked up without a restart. js-yaml resolves from the framework's node_modules (this package
 * sits under the workspace volume, whose parent chain reaches /app/node_modules); if it cannot, the
 * in-code defaults still stand and the scan still runs.
 * @param appPackageDir - This package's directory (ctx.appPackageDir, captured at factory time).
 * @returns The parsed manifest, or null when unreadable.
 */
function readManifest(appPackageDir) {
    if (manifestCache && Date.now() - manifestCache.at < MANIFEST_TTL_MS)
        return manifestCache.manifest;
    let manifest = null;
    const candidates = [
        appPackageDir ? path.join(appPackageDir, 'oshal-app.yaml') : '',
        path.resolve(__dirname, '..', 'oshal-app.yaml'),
    ].filter(Boolean);
    for (const file of candidates) {
        try {
            if (!fs.existsSync(file))
                continue;
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            const yaml = require('js-yaml');
            manifest = yaml.load(fs.readFileSync(file, 'utf8'));
            break;
        }
        catch (err) {
            log.warn({ err, file }, 'kalshi: manifest read failed — using in-code defaults');
        }
    }
    manifestCache = { manifest, at: Date.now() };
    return manifest;
}
/**
 * @description Layer 2 of the config: the `settings.schema.*.default` values from the manifest —
 * the YAML the ask called for ("all of this should be in the yaml as config").
 * @param appPackageDir - This package's directory.
 * @returns The manifest's config patch (empty when unreadable).
 */
function manifestScanDefaults(appPackageDir) {
    return (0, kalshi_scan_config_1.manifestConfigDefaults)(readManifest(appPackageDir));
}
/**
 * @description The manifest's raw `settings.schema` — type/default/label/scope/bounds per key. The
 * Settings tab RENDERS FROM THIS, so the YAML is genuinely the source of truth for the knobs a
 * person sees (labels and bounds included), not just for their starting values.
 * @param appPackageDir - This package's directory.
 * @returns The schema map, or {} when the manifest is unreadable.
 */
function manifestSettingsSchema(appPackageDir) {
    const schema = readManifest(appPackageDir)
        ?.settings?.schema;
    if (!schema || typeof schema !== 'object')
        return {};
    const out = {};
    for (const [key, entry] of Object.entries(schema)) {
        if (entry && typeof entry === 'object')
            out[key] = entry;
    }
    return out;
}
/** Last successfully-read override row per scope. A read error must not silently revert to the
 *  DEFAULTS: `scanEnabled` defaults to TRUE, so a DB hiccup would restart a scan an operator had
 *  explicitly switched off (self-review, 2026-07-30). Falling back to the last KNOWN row preserves
 *  the operator's intent for as long as this process lives. */
const lastGoodSettings = new Map();
/** @description Read one settings row's stored patch. Absent row = {}; a failed read reuses the
 *  last successfully-read value for that scope (and only then falls back to {}). */
async function readSettingsRow(pool, scopeKey) {
    try {
        await ensureScanSchema(pool);
        const { rows } = await pool.query('SELECT settings FROM kalshi_scan_settings WHERE scope_key = $1', [scopeKey]);
        const raw = rows[0]?.settings;
        const patch = raw && typeof raw === 'object' ? raw : {};
        lastGoodSettings.set(scopeKey, patch);
        return patch;
    }
    catch (err) {
        const cached = lastGoodSettings.get(scopeKey);
        log.error({ err, scopeKey, usedCache: !!cached }, 'kalshi settings read failed — reusing the last known row (never silently re-enabling)');
        return cached ?? {};
    }
}
/**
 * @description Is this app still installed AND active? The poller lives in the api process, so
 * without this an operator toggling the app OFF (`PATCH /api/swarm/apps/kalshi/toggle`) would
 * unmount the routes while the scan kept running and kept alerting — the exact runaway ADR-085 P0
 * describes, and a direct violation of "only if you have the application" (self-review,
 * 2026-07-30). Unknown/unreadable state answers TRUE (a schema variant must not silently stop a
 * working scan); an explicit non-active status answers false.
 *
 * On the native kernel there is no `swarm_applications` registry: a package's SQL namespace answers
 * that query with zero rows, which this check read as "not installed", and every scheduled tick
 * quit with `app_inactive` (live 2026-10-30: 41 ticks in a day, each HTTP 200 in 0.2 s, the
 * person's snapshot still from 10/13). There the kernel is the authority: it mounts these routes
 * only while the application is installed and active, fires a person's schedule only while their
 * activation stands, and suspends the schedule when the package's authority changes. So on the
 * kernel this answers true without a query.
 * @param pool - Postgres pool.
 * @returns Whether the scan is allowed to run right now.
 */
async function appIsActive(pool) {
    if (process.env.OSHAL_EGRESS === 'kernel')
        return true;
    try {
        const { rows } = await pool.query("SELECT status FROM swarm_applications WHERE name = 'kalshi' LIMIT 1");
        if (!rows.length)
            return false; // not installed → nothing to scan for
        return String(rows[0].status) === 'active';
    }
    catch (err) {
        log.error({ err }, 'kalshi app-active check failed — assuming active');
        return true;
    }
}
/** Advisory-lock key for "one Kalshi scan cycle at a time", deployment-wide. A fixed bigint (not
 *  hashtext) so it needs no server function and can be looked up in pg_locks by value. */
const SCAN_LEASE_KEY = 4218271001;
/**
 * @description Run `fn` while holding a deployment-wide Postgres advisory lease, or return null
 * without running it when another process already holds it. The per-process single-flight can only
 * see its own runtime; this is what actually stops two api replicas (or a reloaded module instance)
 * from walking Kalshi's public tier twice in the same window — a claim the first version made in
 * its docs without implementing it (self-review, 2026-07-30).
 *
 * The lease is session-scoped, so it is taken on a DEDICATED client held for the whole cycle
 * (`pg_advisory_xact_lock` would mean an open transaction across a ~23s multi-query walk).
 * @param pool - Postgres pool.
 * @param fn - The cycle to run under the lease.
 * @returns fn's result, or null when the lease was already held.
 */
async function withScanLease(pool, fn) {
    const client = await pool.connect();
    let held = false;
    try {
        const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS ok', [SCAN_LEASE_KEY]);
        held = rows[0]?.ok === true;
        if (!held) {
            log.info('kalshi scan lease is held elsewhere — skipping this cycle');
            return null;
        }
        return await fn();
    }
    finally {
        if (held)
            await client.query('SELECT pg_advisory_unlock($1)', [SCAN_LEASE_KEY]).catch((err) => log.error({ err }, 'kalshi scan lease unlock failed (released with the connection)'));
        client.release();
    }
}
/**
 * @description Persist a settings patch for one scope. Only keys that scope OWNS are stored, and
 * every value passes the same clamp the runtime uses, so a hand-crafted PUT can neither reach
 * another scope's knobs nor park an out-of-range cadence in the row.
 * @param pool - Postgres pool.
 * @param scopeKey - DEPLOYMENT_SCOPE or a user sub.
 * @param scope - Which allow-list applies.
 * @param patch - Candidate values.
 * @returns The stored (merged) patch for that scope.
 */
async function writeSettingsRow(pool, scopeKey, scope, patch) {
    await ensureScanSchema(pool);
    const clean = (0, kalshi_scan_config_1.scopedPatch)(patch, scope);
    const merged = { ...(await readSettingsRow(pool, scopeKey)), ...clean };
    await pool.query(`INSERT INTO kalshi_scan_settings (scope_key, settings, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (scope_key) DO UPDATE SET settings = $2::jsonb, updated_at = now()`, [scopeKey, JSON.stringify(merged)]);
    log.info({ scopeKey, scope, keys: Object.keys(clean) }, 'kalshi scan settings updated');
    return merged;
}
/**
 * @description Resolve the effective config: in-code defaults → manifest YAML → deployment row →
 * (optionally) the user's row. Pass a sub for anything user-facing (alerts); omit it for the
 * poller's own cadence decisions.
 * @param ctx - App context (pool + appPackageDir).
 * @param userSub - The user whose alert knobs apply, when relevant.
 * @returns The fully resolved, clamped config.
 */
async function resolveConfig(ctx, userSub) {
    const deployment = await readSettingsRow(ctx.pool, exports.DEPLOYMENT_SCOPE);
    const user = userSub ? await readSettingsRow(ctx.pool, userSub) : null;
    return (0, kalshi_scan_config_1.resolveScanConfig)([
        { patch: manifestScanDefaults(ctx.appPackageDir), scope: 'any' },
        { patch: deployment, scope: 'deployment' },
        user ? { patch: user, scope: 'user' } : null,
    ]);
}
/* ── durable snapshot ───────────────────────────────────────────────────────── */
/** @description Read the latest stored scan snapshot (null before the first scan lands). */
async function readSnapshot(pool) {
    try {
        await ensureScanSchema(pool);
        const { rows } = await pool.query('SELECT payload, generated_at FROM kalshi_scan_snapshots WHERE id = 1');
        if (!rows.length)
            return null;
        return {
            payload: rows[0].payload,
            generatedAt: new Date(rows[0].generated_at).toISOString(),
        };
    }
    catch (err) {
        log.error({ err }, 'kalshi snapshot read failed');
        return null;
    }
}
/** @description Store this cycle's snapshot as the one the surface serves. */
async function writeSnapshot(pool, payload) {
    try {
        await ensureScanSchema(pool);
        await pool.query(`INSERT INTO kalshi_scan_snapshots (id, payload, generated_at, scan_ms) VALUES (1, $1::jsonb, $2, $3)
       ON CONFLICT (id) DO UPDATE SET payload = $1::jsonb, generated_at = $2, scan_ms = $3`, [JSON.stringify(payload), payload.generatedAt, payload.scanMs ?? null]);
    }
    catch (err) {
        log.error({ err }, 'kalshi snapshot write failed');
    }
}
const PREDICTION_INSERT = `INSERT INTO kalshi_predictions
         (strategy, ticker, event_ticker, series_ticker, predicted_prob, market_prob, edge_net,
          stake_fraction, side, rationale, close_time)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`;
/** Tickers one existence read names at most. */
const PREDICTION_LOOKUP = 200;
/** New rows one insert writes at most (eleven parameters a row). */
const PREDICTION_BATCH = 50;
/**
 * @description The prediction insert for `rows` rows: the same columns, one VALUES tuple a row.
 * @param rows - How many rows.
 * @returns The statement.
 */
function predictionInsert(rows) {
    const tuples = Array.from({ length: rows }, (_, r) => '(' + Array.from({ length: 11 }, (_, c) => '$' + String(r * 11 + c + 1)).join(',') + ')');
    return PREDICTION_INSERT.replace('($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', tuples.join(', '));
}
/**
 * @description May this strategy size a stake now, from a scorecard already read: the kernel's mayStrategyStake rule
 * (@/features/prediction-markets), without reading the whole ledger a second time. No for a strategy never scored.
 * @param scores - The scorecard (an empty one when it could not be read: fail closed).
 * @param strategy - Strategy name.
 * @returns The gate and its reason.
 */
function stakeGate(scores, strategy) {
    const s = Array.isArray(scores) ? scores.find((x) => x.strategy === strategy) : undefined;
    if (!s)
        return { mayStake: false, reason: `UNPROVEN \u2014 "${strategy}" has no graded predictions yet. Stakes are zero until it earns them.` };
    return { mayStake: s.mayStake, reason: s.reason };
}
/** A refusal for a row the (strategy, ticker) key already holds. */
function duplicatePrediction(err) {
    const e = err;
    return e?.code === '23505' || /23505|unique (constraint|key)|duplicate key/i.test(String(e?.message || ''));
}
/**
 * @description Add the rows the ledger does not hold yet; a (strategy, ticker) already recorded keeps its first-seen
 * row, as `ON CONFLICT DO NOTHING` did. Which are recorded is one read per strategy, and each new row is a plain
 * INSERT: on the native kernel an ON CONFLICT insert loads the whole table, once per hand. A row a concurrent scan
 * stored between the read and the insert is skipped; any other failure is logged and the scan carries on.
 * @param pool - The caller's ledger.
 * @param rows - The candidate rows.
 * @returns How many rows were written.
 */
async function recordPredictions(pool, rows) {
    const held = new Set();
    const strategies = [...new Set(rows.map((r) => r[0]))];
    for (const strategy of strategies) {
        const tickers = [...new Set(rows.filter((r) => r[0] === strategy).map((r) => r[1]))];
        for (let at = 0; at < tickers.length; at += PREDICTION_LOOKUP) {
            const chunk = tickers.slice(at, at + PREDICTION_LOOKUP);
            const marks = chunk.map((_, i) => '$' + String(i + 2)).join(', ');
            const { rows: found } = await pool.query(`SELECT ticker FROM kalshi_predictions WHERE strategy = $1 AND ticker IN (${marks})`, [strategy, ...chunk]);
            for (const f of found)
                held.add(strategy + '\u0000' + String(f.ticker));
        }
    }
    const fresh = new Map();
    for (const row of rows) {
        const key = row[0] + '\u0000' + row[1];
        if (held.has(key))
            continue;
        held.add(key);
        fresh.set(row[0], [...(fresh.get(row[0]) ?? []), row]);
    }
    let written = 0;
    for (const batch of fresh.values()) {
        for (let at = 0; at < batch.length; at += PREDICTION_BATCH)
            written += await insertPredictions(pool, batch.slice(at, at + PREDICTION_BATCH));
    }
    return written;
}
/**
 * @description One statement for a strategy's new rows: on the native kernel each INSERT reads every stored row of its
 * strategy for the (strategy, ticker) key, so one statement instead of one per row. When it is refused (a row a
 * concurrent scan stored, or anything else) each row is written alone, as before: a duplicate is skipped, any other
 * failure is logged and the scan carries on.
 * @param pool - The caller's ledger.
 * @param chunk - New rows of one strategy, at most PREDICTION_BATCH.
 * @returns How many rows were written.
 */
async function insertPredictions(pool, chunk) {
    if (chunk.length > 1) {
        try {
            await pool.query(predictionInsert(chunk.length), chunk.flat());
            return chunk.length;
        }
        catch {
            // One refused row refuses the whole statement; each row is tried alone below.
        }
    }
    let written = 0;
    for (const row of chunk) {
        try {
            await pool.query(PREDICTION_INSERT, row);
            written += 1;
        }
        catch (err) {
            if (!duplicatePrediction(err))
                log.error({ err, ticker: row[1], strategy: row[0] }, 'prediction record failed');
        }
    }
    return written;
}
/**
 * Pre-register the CONTRARIAN sibling of every extreme hand — the "bet against ourselves" hypothesis,
 * rule fixed in kalshi-scan-config.ts. Same ledger, own strategy name, zero stake, immutable, so the
 * grader scores it against the market exactly as it scores the scan, and the Scorecard can retire it.
 */
function contrarianPredictionRows(hands) {
    const rows = [];
    for (const h of hands) {
        const row = (0, kalshi_scan_config_1.contrarianExtremeRow)(h);
        if (!row)
            continue;
        rows.push([kalshi_scan_config_1.CONTRARIAN_EXTREME_STRATEGY, row.ticker, row.eventTicker, row.seriesTicker, row.predictedProb, row.marketProb,
            row.edgeNet, row.stakeFraction, row.side, JSON.stringify(row.rationale), row.closeTime]);
    }
    return rows;
}
/* ── the scan ───────────────────────────────────────────────────────────────── */
/**
 * Pre-register the scan's hands as PREDICTIONS so the strategy you can actually click "Bet" on is
 * also the strategy reality grades. Immutable: a hand already recorded keeps its first-seen row, so a
 * hand's first-seen probability is the one it is judged on.
 */
function scanPredictionRows(hands) {
    return hands.map((h) => [exports.SCAN_STRATEGY, h.ticker, h.eventTicker, h.ticker.split('-')[0], h.trueProb, h.price, h.edgeNet,
        h.stakeFraction, h.side,
        JSON.stringify({ strength: h.strength, confidence: h.confidence, calibrationN: h.calibrationN, riskFlags: h.riskFlags }),
        h.closeTime]);
}
/**
 * @description Run one full scan: walk the open-market feed (bounded by the resolved config),
 * rank the hands against the calibration table, pre-register them as predictions, then apply the
 * evidence gate (an unproven/failing strategy shows its hands with a ZERO stake). Unchanged
 * behaviour from the request-path version — only the bounds are configurable now.
 * @param pool - Postgres pool (prediction ledger + scorecard).
 * @param cfg - The resolved deployment config (feed-walk bounds).
 * @param appPackageDir - This package's directory, where its calibration table is read first.
 * @returns The scan payload, ready to store and serve.
 */
async function runScan(pool, cfg, appPackageDir) {
    const started = Date.now();
    const { table, mtime } = await readCalibration(pool, appPackageDir);
    if (!table)
        throw new Error(calibrationMissing(appPackageDir));
    const [active, walk] = await Promise.all([
        (0, prediction_markets_1.exchangeTradingActive)().catch(() => false),
        (0, prediction_markets_1.listMarketsFiltered)({ status: 'open' }, evaluableMarket, {
            maxKeep: cfg.scanMaxMarketsKept, maxPaged: cfg.scanMaxMarketsPaged,
        }),
    ]);
    const seriesByTicker = new Map();
    for (const m of walk.markets) {
        if (!seriesByTicker.has(m.seriesTicker))
            seriesByTicker.set(m.seriesTicker, await (0, prediction_markets_1.getSeriesMeta)(m.seriesTicker));
    }
    let hands = (0, prediction_markets_1.rankHands)(walk.markets, seriesByTicker, table);
    const nowMs = Date.now();
    const markets = walk.markets.map((m) => (0, kalshi_market_explainer_1.browseMarket)(m, seriesByTicker.get(m.seriesTicker), table, prediction_markets_1.evaluateMarket, nowMs));
    // Record BEFORE gating, so the prediction is judged on what the model actually believed.
    // The scan's own rows first, then the contrarian siblings, as before: one read per strategy, plain inserts.
    await recordPredictions(pool, [...scanPredictionRows(hands), ...contrarianPredictionRows(hands)]);
    // One scorecard read serves the gate and the payload: each is a GROUP BY over the whole ledger on the native kernel.
    const scorecard = await (0, prediction_markets_1.getScorecard)(pool).catch(() => []);
    const gate = stakeGate(scorecard, exports.SCAN_STRATEGY);
    if (!gate.mayStake)
        hands = hands.map((h) => ({ ...h, stakeFraction: 0 }));
    const scanMs = Date.now() - started;
    log.info({
        openPaged: walk.paged, evaluable: walk.markets.length, hands: hands.length,
        mayStake: gate.mayStake, ms: scanMs,
    }, 'kalshi scan complete');
    return {
        generatedAt: new Date().toISOString(), exchangeActive: active, calibrationGeneratedAt: table.generatedAt,
        calibrationFileMtime: mtime, openPaged: walk.paged, evaluable: walk.markets.length, hands, markets,
        strategy: exports.SCAN_STRATEGY, mayStake: gate.mayStake, gateReason: gate.reason, scorecard, scanMs,
    };
}
/* ── alert ledger ───────────────────────────────────────────────────────────── */
/** How far back the dedup read looks. A settled market never reappears in an open-market scan, so
 *  a bounded window is safe — and it stops the per-cycle read from growing without limit. Rows are
 *  pruned at twice this age (still UNIQUE-protected in between). */
const DEDUP_WINDOW_DAYS = 120;
const LEDGER_PRUNE_DAYS = DEDUP_WINDOW_DAYS * 2;
/**
 * @description Tickers this user has already been alerted about (the first-seen dedup set), within
 * the dedup window.
 *
 * Returns **null** when the ledger cannot be read — the caller must then skip this user's alerts
 * entirely. The previous version returned a set containing a sentinel string and called itself
 * "fail closed"; no real ticker ever matches a sentinel, so it actually failed OPEN and a single
 * DB blip would have re-announced every hand the user had ever been told about (self-review,
 * 2026-07-30). A guarantee in a comment that the code does not implement is worse than no comment.
 * @param pool - Postgres pool.
 * @param userSub - Whose ledger.
 * @returns The alerted-ticker set, or null when the read failed.
 */
async function alertedTickers(pool, userSub) {
    try {
        await ensureScanSchema(pool);
        const { rows } = await pool.query(`SELECT ticker FROM kalshi_scan_alerts
        WHERE user_sub = $1 AND created_at > now() - ($2 || ' days')::interval`, [userSub, String(DEDUP_WINDOW_DAYS)]);
        return new Set(rows.map((r) => String(r.ticker)));
    }
    catch (err) {
        log.error({ err, userSub }, 'kalshi alert ledger read failed — this user gets NO alerts this cycle');
        return null;
    }
}
/**
 * @description How many ALERTS (announcements, not hands) this user has had in the rolling 24h.
 * Counts DISTINCT batch ids: one announcement names up to `alertTopN` hands and writes one ledger
 * row each, so counting rows made `alertMaxPerDay: 6` behave like "6 hands/day" — roughly ONE
 * announcement — which is not what the knob says (self-review, 2026-07-30).
 * @param pool - Postgres pool.
 * @param userSub - Whose budget.
 * @returns The count, or null when the read failed (the caller then suppresses).
 */
async function alertsSentToday(pool, userSub) {
    try {
        await ensureScanSchema(pool);
        const { rows } = await pool.query(`SELECT count(DISTINCT COALESCE(batch_id::text, id::text))::int AS n FROM kalshi_scan_alerts
        WHERE user_sub = $1 AND created_at > now() - interval '24 hours'`, [userSub]);
        return Number(rows[0]?.n || 0);
    }
    catch (err) {
        log.error({ err, userSub }, 'kalshi alert budget read failed — suppressing this user this cycle');
        return null;
    }
}
/** One ledger write: this user was alerted about this ticker (UNIQUE, so it is also the dedup key).
 *  `batchId` groups the hands announced together, which is what the daily budget counts. */
async function recordAlert(pool, userSub, hand, channel, delivered, batchId, detail) {
    try {
        await pool.query(`INSERT INTO kalshi_scan_alerts (user_sub, ticker, strength, edge_net, channel, delivered, batch_id, detail)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
       ON CONFLICT (user_sub, ticker) DO NOTHING`, [userSub, hand.ticker, hand.strength ?? null, hand.edgeNet ?? null, channel, delivered, batchId,
            detail ? JSON.stringify(detail) : null]);
    }
    catch (err) {
        log.error({ err, userSub, ticker: hand.ticker }, 'kalshi alert ledger write failed');
    }
}
/** @description Drop ledger rows older than twice the dedup window. Cheap, indexed, best-effort. */
async function pruneAlertLedger(pool) {
    try {
        const res = await pool.query(`DELETE FROM kalshi_scan_alerts WHERE created_at < now() - ($1 || ' days')::interval`, [String(LEDGER_PRUNE_DAYS)]);
        if (res.rowCount)
            log.info({ pruned: res.rowCount }, 'kalshi alert ledger pruned');
    }
    catch (err) {
        log.error({ err }, 'kalshi alert ledger prune failed (non-fatal)');
    }
}
/**
 * @description The caller's recent alerts, newest first, each carrying its graded OUTCOME — the
 * surface's Alerts list. Every announced hand was pre-registered as a prediction (recordPredictions,
 * strategy = SCAN_STRATEGY) and is graded at settlement by the forward-test grader, so the join IS
 * the win/loss record: `settled`, `won` (the announced side matched settlement) and
 * `pnl_per_contract` (one contract bought at the ask, fees included) come from kalshi_predictions;
 * NULLs mean the market has not settled yet.
 * @param pool - Postgres pool.
 * @param userSub - Caller.
 * @param limit - Rows to return (1..200).
 * @returns Alert rows with outcome columns.
 */
async function listAlerts(pool, userSub, limit = 50) {
    await ensureScanSchema(pool);
    const { rows } = await pool.query(`SELECT a.ticker, a.strength, a.edge_net, a.channel, a.delivered, a.detail, a.created_at,
            p.settled, p.settled_yes, p.side AS graded_side, p.pnl_per_contract, p.graded_at,
            CASE WHEN p.settled THEN ((p.side = 'yes') = p.settled_yes) END AS won
       FROM kalshi_scan_alerts a
       LEFT JOIN kalshi_predictions p ON p.ticker = a.ticker AND p.strategy = $3
      WHERE a.user_sub = $1 ORDER BY a.created_at DESC LIMIT $2`, [userSub, Math.min(200, Math.max(1, limit)), exports.SCAN_STRATEGY]);
    return rows;
}
/**
 * @description The caller's W-L record over every alert still in the ledger (the ledger prunes
 * itself — see pruneAlertLedger — so this is "recent", not all-time). Same join as listAlerts,
 * folded by the pure summarizeAlertRecord so the math is pinned by the plain-node suite.
 * @param pool - Postgres pool.
 * @param userSub - Caller.
 * @returns The record.
 */
async function alertRecord(pool, userSub) {
    await ensureScanSchema(pool);
    const { rows } = await pool.query(`SELECT p.settled, p.pnl_per_contract,
            CASE WHEN p.settled THEN ((p.side = 'yes') = p.settled_yes) END AS won
       FROM kalshi_scan_alerts a
       LEFT JOIN kalshi_predictions p ON p.ticker = a.ticker AND p.strategy = $2
      WHERE a.user_sub = $1`, [userSub, exports.SCAN_STRATEGY]);
    return (0, kalshi_scan_config_1.summarizeAlertRecord)(rows);
}
/**
 * @description Users the background scan may alert: everyone with a Kalshi connection saved, plus
 * anyone who has explicitly touched the app's settings. "Only if you have the application" is
 * enforced twice over — this package's poller only exists while the app is ACTIVE (its routes are
 * mounted), and within that, only these subs are ever notified.
 * @param pool - Postgres pool.
 * @returns Distinct user subs.
 */
async function alertAudience(pool) {
    try {
        await ensureScanSchema(pool);
        const { rows } = await pool.query(`SELECT DISTINCT sub FROM (
         SELECT user_sub AS sub FROM oshal_connections WHERE provider = 'kalshi' AND user_sub IS NOT NULL
         UNION
         SELECT scope_key AS sub FROM kalshi_scan_settings WHERE scope_key <> $1
       ) s WHERE sub IS NOT NULL AND sub <> ''`, [exports.DEPLOYMENT_SCOPE]);
        return rows.map((r) => String(r.sub));
    }
    catch (err) {
        log.error({ err }, 'kalshi alert audience lookup failed');
        return [];
    }
}
/**
 * @description Read ONE market from Kalshi's public API and price it against the shipped calibration table — the
 * Look up box and the quant's kalshi_market tool for a ticker the last scan did not walk. One GET, one series read;
 * never a feed walk (that belongs to the scheduled tick).
 * @param ticker - The Kalshi market ticker, already validated by the route.
 * @param appPackageDir - This package's directory, where its calibration table is read.
 * @param pool - The caller's pool, where a rebuilt calibration table is read first.
 * @returns The browse row, or a typed refusal.
 */
async function lookupMarketLive(ticker, appPackageDir, pool) {
    const reader = { kalshiGet: prediction_markets_1.kalshiGet, normalizeMarket: prediction_markets_1.normalizeMarket, getSeriesMeta: prediction_markets_1.getSeriesMeta, evaluateMarket: prediction_markets_1.evaluateMarket };
    const missing = Object.entries(reader).filter(([, fn]) => typeof fn !== 'function').map(([name]) => name);
    if (missing.length) {
        return { ok: false, status: 503, error: `${ticker} is not in the last scan, and this installation has no Kalshi market reader to look it up live (${missing.join(', ')})` };
    }
    const { table } = await readCalibration(pool, appPackageDir);
    if (!table)
        return { ok: false, status: 503, error: calibrationMissing(appPackageDir) };
    let raw;
    try {
        raw = await (0, prediction_markets_1.kalshiGet)(`/markets/${encodeURIComponent(ticker)}`);
    }
    catch (err) {
        if (/\b404\b/.test(err.message || ''))
            return { ok: false, status: 404, error: `Kalshi has no market ${ticker}` };
        throw err;
    }
    if (!raw || typeof raw !== 'object' || !raw.market)
        return { ok: false, status: 404, error: `Kalshi has no market ${ticker}` };
    const m = (0, prediction_markets_1.normalizeMarket)(raw.market);
    const series = await (0, prediction_markets_1.getSeriesMeta)(m.seriesTicker).catch(() => null);
    return { ok: true, row: (0, kalshi_market_explainer_1.browseMarket)(m, series, table, prediction_markets_1.evaluateMarket, Date.now()), calibrationGeneratedAt: table.generatedAt };
}
//# sourceMappingURL=kalshi-scan-engine.js.map