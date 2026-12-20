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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPortraitStudioRoutes = createPortraitStudioRoutes;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const crypto = __importStar(require("node:crypto"));
const node_async_hooks_1 = require("node:async_hooks");
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const sharp_1 = __importDefault(require("sharp"));
const logger_1 = require("@/shared/logger");
const home_summary_1 = require("./home-summary");
const portrait_face_assets_1 = require("./portrait-face-assets");
const portrait_authorization_1 = require("./portrait-authorization");
const video_generation_1 = require("@/features/video-generation");
const portrait_catalog_1 = require("./portrait-catalog");
const portrait_ops_1 = require("./portrait-ops");
const portrait_parity_1 = require("./portrait-parity");
const portrait_export_1 = require("./portrait-export");
const logger = (0, logger_1.createChildLogger)({ module: 'portrait-studio-routes' });
/** D10 discipline: package dir captured at load time, re-affirmed from ctx.appPackageDir at factory time. */
let packageDir = process.env.OSHAL_APP_PACKAGE_DIR || '';
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const DAILY_CAP = Math.max(1, parseInt(process.env.PORTRAIT_STUDIO_DAILY_CAP || '25', 10) || 25);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The accountable bot (manifest agentId) image spend is recorded under. */
const PORTRAIT_ARTIST_AGENT_ID = 'b0100000-0000-0000-0000-000000000001';
/** Hard per-attempt vendor deadline — a hung vendor call must not hold a slot forever. */
const VENDOR_TIMEOUT_MS = Math.max(10_000, parseInt(process.env.PORTRAIT_STUDIO_VENDOR_TIMEOUT_MS || '120000', 10) || 120_000);
/** A user may have at most this many portraits queued/generating at once. */
const MAX_ACTIVE_PER_USER = Math.max(1, parseInt(process.env.PORTRAIT_STUDIO_MAX_ACTIVE_PER_USER || '2', 10) || 2);
/** Rows stuck in queued/generating longer than this are swept to failed. */
const STUCK_ROW_MINUTES = 10;
/** Process-wide bound on concurrent vendor calls, shared across users. */
const generationSlots = new portrait_ops_1.Semaphore(Math.max(1, parseInt(process.env.PORTRAIT_STUDIO_MAX_CONCURRENT || '4', 10) || 4));
/**
 * @description Signed-in caller's OIDC sub, or the trusted sub from an internal
 * service-secret call — same precedence as trading/eats/rides/spotify.
 * @param req - The incoming Express request.
 * @returns The acting user's sub, or null when unauthenticated.
 */
function callerSub(ctx) { return (0, portrait_authorization_1.portraitActor)(ctx).sub; }
function callerIssuer(ctx) { return (0, portrait_authorization_1.portraitActor)(ctx).issuer; }
function errorStatus(err, fallback) { return err && typeof err === 'object' && 'status' in err && typeof err.status === 'number' ? err.status : fallback; }
/** A person the image engine does not serve: no provider for them, or one not available to them. */
const PROVIDER_UNAVAILABLE = 'portrait_provider_unavailable';
/** The subject-only command-line codex transport, refused by name: it cannot carry these app rights. */
const CLI_REFUSED = 'portrait_cli_authorization_unavailable';
/**
 * @description The image provider for this person, decided with ONE resolve and never a second
 * provider. The kernel's command-line rails serve only the deployment operator in demo mode
 * (antigravity-cli is accepted when it reports itself available for the caller), so anyone else is
 * told the engine is not configured; codex-cli is refused by name.
 * @param sub - The caller's sub, threaded to the per-caller rails (ADR-130).
 * @returns The provider, or the refusal code with a readable detail.
 */
async function portraitProviderFor(sub) {
    let provider;
    try {
        provider = await (0, video_generation_1.resolveStoryboardImageProvider)({ userSub: sub });
    }
    catch (err) {
        logger.error({ err }, 'no image provider is configured for this person; portrait generation is unavailable to them');
        return { ok: false, provider: null, refusal: PROVIDER_UNAVAILABLE, detail: err instanceof Error ? err.message : String(err) };
    }
    if (provider.id === 'codex-cli') {
        return { ok: false, provider, refusal: CLI_REFUSED, detail: 'This image transport cannot carry application permissions. Select a configured platform image provider.' };
    }
    if (!(await provider.available())) {
        // A provider that says why (the native kernel's: its model is not running) is quoted, not paraphrased.
        const health = provider.healthCheck ? await provider.healthCheck().catch(() => null) : null;
        return { ok: false, provider, refusal: PROVIDER_UNAVAILABLE, detail: health?.detail || `the ${provider.id} image provider is not available to you` };
    }
    return { ok: true, provider };
}
/**
 * @description Per-user image directory under the shared workspace. The sub is
 * hashed so filesystem names never carry identity-provider identifiers.
 * @param sub - The caller's user sub.
 * @returns Absolute directory path (created if missing).
 */
function userDir(sub, issuer) {
    const root = process.env.CLINE_WORKSPACE_ROOT || process.env.OSHAL_PACKAGE_DATA_DIR || path.resolve(process.cwd(), 'workspace-shared');
    const dir = path.join(root, 'portrait-studio', crypto.createHash('sha256').update(JSON.stringify([issuer, sub])).digest('hex'));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}
/**
 * @description Bootstrap the app's schema when the package-migration runner is
 * off — mirrors migrations/001-portrait-studio.sql (same belt-and-suspenders
 * pattern as little-monsters' ensureEducationSchema).
 * @param ctx - The app context (pool).
 */
async function ensureSchema(ctx) {
    await ctx.pool.query(`
    CREATE TABLE IF NOT EXISTS ps_portraits (
      portrait_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_sub      TEXT NOT NULL,
      mode          VARCHAR(20) NOT NULL DEFAULT 'professional',
      style         TEXT NOT NULL,
      options       JSONB NOT NULL DEFAULT '{}'::jsonb,
      prompt        TEXT,
      status        VARCHAR(16) NOT NULL DEFAULT 'queued',
      source_path   TEXT,
      original_path TEXT,
      output_path   TEXT,
      model         TEXT,
      error         TEXT,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ps_portraits_user ON ps_portraits (user_sub, created_at DESC);
    ALTER TABLE ps_portraits ADD COLUMN IF NOT EXISTS cost_usd NUMERIC(12,6);
    ALTER TABLE ps_portraits ADD COLUMN IF NOT EXISTS owner_issuer TEXT;
    ALTER TABLE ps_portraits ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS idx_ps_portraits_principal ON ps_portraits (owner_issuer, user_sub, created_at DESC);
  `);
}
/** Throttle for the lazy sweep — one UPDATE a minute is plenty. */
let lastSweepMs = 0;
/**
 * @description Sweep rows stranded in queued/generating (api restart mid-generation, or a
 * vendor hang that outlived every retry) to failed, so gallery spinners always resolve.
 * @param ctx - App context.
 * @param force - Bypass the once-a-minute throttle (used at boot).
 * @returns Number of rows swept.
 */
async function sweepStuckRows(ctx, force = false) {
    const now = Date.now();
    if (!force && now - lastSweepMs < 60_000)
        return 0;
    lastSweepMs = now;
    try {
        const r = await ctx.pool.query(`UPDATE ps_portraits SET status = 'failed',
         error = 'generation was interrupted (server restart or vendor hang) — please try again',
         updated_at = NOW()
       WHERE status IN ('queued','generating') AND updated_at < NOW() - INTERVAL '${STUCK_ROW_MINUTES} minutes'`);
        if (r.rowCount)
            logger.warn({ swept: r.rowCount }, 'swept stuck portrait rows to failed');
        return r.rowCount ?? 0;
    }
    catch (err) {
        logger.error({ err }, 'stuck-row sweep failed');
        return 0;
    }
}
/**
 * @description Mark a portrait row failed with a caller-readable reason.
 * @param ctx - App context. @param id - Portrait id. @param message - Failure reason.
 */
async function failRow(ctx, id, message) {
    try {
        await ctx.pool.query(`UPDATE ps_portraits SET status = 'failed', error = $2, updated_at = NOW() WHERE portrait_id = $1`, [id, message.slice(0, 500)]);
    }
    catch (err) {
        logger.error({ err, portraitId: id }, 'failed to record portrait failure');
    }
}
/**
 * @description Run one generation, industrially: a process-wide semaphore bounds vendor
 * concurrency; each attempt gets a hard deadline; transient vendor errors retry with
 * exponential backoff (permanent ones fail fast — retrying a refusal just triples the bill);
 * vendor-reported spend lands on the row AND in the canonical ledger (chat_tasks +
 * oshal_cost_events) attributed to the portrait-artist bot and the owning user.
 * @param ctx - App context. @param id - Portrait row id. @param sub - Owner sub.
 * @param prompt - The built prompt. @param source - The cropped photo bytes.
 */
async function runGeneration(ctx, id, sub, prompt, source) {
    const started = Date.now();
    await generationSlots.acquire();
    try {
        await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'create', id);
        await ctx.pool.query(`UPDATE ps_portraits SET status = 'generating', updated_at = NOW() WHERE portrait_id = $1`, [id]);
        // The caller's sub rides to the provider: the CLI rails authorize per caller (the demo carve at
        // the bot node); the vendor-API providers ignore it. One resolve, never a second provider.
        const chosen = await portraitProviderFor(sub);
        if (!chosen.ok)
            throw new Error(chosen.refusal);
        const provider = chosen.provider;
        const attempt = () => (0, portrait_ops_1.withTimeout)(provider.generateWithMeta
            ? provider.generateWithMeta(prompt, source)
            : provider.generate(prompt, source).then((image) => ({ image, costUsd: null, model: `${provider.id}-default` })), VENDOR_TIMEOUT_MS, 'image generation');
        const result = await (0, portrait_ops_1.withRetries)(async () => { await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'create', id); return attempt(); }, portrait_ops_1.isTransientVendorError);
        await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'create', id);
        const outPath = path.join(userDir(sub, callerIssuer(ctx)), `${id}.png`);
        fs.writeFileSync(outPath, result.image);
        await ctx.pool.query(`UPDATE ps_portraits SET status = 'done', output_path = $2, model = $3, cost_usd = $4, updated_at = NOW() WHERE portrait_id = $1`, [id, outPath, `${provider.id}:${result.model}`, result.costUsd]);
        if (typeof result.costUsd === 'number' && result.costUsd > 0) {
            await (0, video_generation_1.recordStoryboardImageCost)(ctx.pool, {
                taskId: `portrait-${id}`,
                agentId: PORTRAIT_ARTIST_AGENT_ID,
                ownerSub: sub,
                providerId: `image-provider:${provider.id}`,
                model: result.model,
                costUsd: result.costUsd,
            });
        }
        logger.info({ portraitId: id, provider: provider.id, model: result.model, costUsd: result.costUsd, durationMs: Date.now() - started, bytes: result.image.length }, 'portrait generated');
    }
    catch (err) {
        logger.error({ err, portraitId: id, durationMs: Date.now() - started }, 'portrait generation failed');
        await failRow(ctx, id, err instanceof Error ? err.message : String(err));
    }
    finally {
        generationSlots.release();
    }
}
/**
 * @description The native kernel's provider (provider.native) runs on the same machine and the
 * kernel ends the package process once the request answers, so its generation finishes inside the
 * request and the answer says how it went: 201 done, or 503 with the provider's own words.
 * @param ctx - App context. @param res - The POST response.
 * @param job - Row id, owner sub, built prompt and the cropped photo bytes.
 */
async function answerNativeGeneration(ctx, res, job) {
    await runGeneration(ctx, job.id, job.sub, job.prompt, job.source);
    const row = (await ctx.pool.query(`SELECT status, error FROM ps_portraits WHERE portrait_id = $1`, [job.id])).rows[0];
    const rerunMeta = job.rerunOf ? { rerunOf: job.rerunOf } : {};
    if (row?.status === 'done') {
        res.status(201).json({ portraitId: job.id, status: 'done', ...rerunMeta });
        return;
    }
    res.status(503).json({ error: 'portrait_generation_failed', portraitId: job.id, ...rerunMeta, detail: String(row?.error || 'the portrait could not be generated') });
}
/** @description Enforce daily cap, active cap, permission, and provider checks, then start one portrait run. */
async function startPortraitGeneration(ctx, res, input) {
    const started = Date.now();
    const issuer = callerIssuer(ctx);
    const capRow = await ctx.pool.query(`SELECT COUNT(*)::int AS n,
            COUNT(*) FILTER (WHERE status IN ('queued','generating'))::int AS active
     FROM ps_portraits WHERE user_sub = $1 AND owner_issuer = $2 AND created_at > NOW() - INTERVAL '24 hours'`, [input.sub, issuer]);
    if ((capRow.rows[0]?.n ?? 0) >= DAILY_CAP) {
        res.status(429).json({ error: `daily cap reached (${DAILY_CAP} portraits/24h) — try again tomorrow` });
        return;
    }
    if ((capRow.rows[0]?.active ?? 0) >= MAX_ACTIVE_PER_USER) {
        res.status(429).json({ error: `you already have ${capRow.rows[0].active} portrait(s) generating — wait for them to finish` });
        return;
    }
    await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'create');
    const selected = await portraitProviderFor(input.sub);
    if (!selected.ok) {
        res.status(503).json({ error: selected.refusal });
        return;
    }
    const prompt = (0, portrait_catalog_1.buildPortraitPrompt)(input.mode, input.style, input.options);
    const title = (input.title || '').trim().slice(0, 120);
    const inserted = await ctx.pool.query(`INSERT INTO ps_portraits (user_sub, mode, style, options, prompt, status, owner_issuer, title)
     VALUES ($1, $2, $3, $4::jsonb, $5, 'queued', $6, $7) RETURNING portrait_id`, [input.sub, input.mode, input.style, JSON.stringify(input.options), prompt, issuer, title]);
    const id = String(inserted.rows[0].portrait_id);
    const sourcePath = path.join(userDir(input.sub, issuer), `${id}-source.png`);
    fs.writeFileSync(sourcePath, input.source);
    await ctx.pool.query(`UPDATE ps_portraits SET source_path = $2, updated_at = NOW() WHERE portrait_id = $1`, [id, sourcePath]);
    if (selected.provider.native === true) {
        await answerNativeGeneration(ctx, res, { id, sub: input.sub, prompt, source: input.source, rerunOf: input.rerunOf });
        return;
    }
    void runGeneration(ctx, id, input.sub, prompt, input.source);
    logger.info({ portraitId: id, mode: input.mode, style: input.style, subjects: input.options.subjects ?? 1, rerunOf: input.rerunOf ?? null, bytes: input.source.length, durationMs: Date.now() - started }, 'portrait queued');
    res.status(202).json({ portraitId: id, status: 'queued', ...(input.rerunOf ? { rerunOf: input.rerunOf } : {}) });
}
/**
 * @description Ownership-checked row fetch.
 * @param ctx - App context. @param id - Portrait id. @param sub - Caller sub.
 * @returns The row, or null when absent / not the caller's.
 */
async function ownedRow(ctx, id, sub) {
    if (!UUID_RE.test(id))
        return null;
    const r = await ctx.pool.query(`SELECT * FROM ps_portraits WHERE portrait_id = $1 AND user_sub = $2 AND owner_issuer = $3`, [id, sub, callerIssuer(ctx)]);
    return r.rows[0] ?? null;
}
/**
 * @description Send a stored image file, ownership already verified by the caller.
 * @param res - Express response. @param filePath - Absolute path from the row.
 * @param download - Send as attachment when true.
 */
function sendImage(res, filePath, download) {
    if (!filePath || !fs.existsSync(filePath)) {
        res.status(404).json({ error: 'image file not found' });
        return;
    }
    if (download)
        res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filePath)}"`);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, no-store');
    fs.createReadStream(filePath).pipe(res);
}
/**
 * @description Cover-crop of a stored portrait at an exact export geometry. sharp's
 * `attention` position biases the crop toward the busiest region of the image — on these
 * portraits, the face — so a 4:5 headshot becomes a face-centered passport square or a
 * face-centered landscape band without any face-detection dependency.
 * @param filePath - Absolute path of the generated portrait PNG.
 * @param width - Validated output width (px). @param height - Validated output height (px).
 * @returns The resized PNG bytes.
 */
async function formatCrop(filePath, width, height) {
    return (0, sharp_1.default)(filePath).resize(width, height, { fit: 'cover', position: 'attention' }).png().toBuffer();
}
/** The caller-facing list of accepted `size` values, for 400 messages. */
const FORMAT_KEYS = Object.keys(portrait_ops_1.EXPORT_FORMATS).join(', ');
/**
 * @description Create the Portrait Studio routes. Mounted at /api/portrait-studio
 * by the swarm-app loader (manifest auth: oidc — the mounter guards every call).
 * @param ctx - The swarm app context (pool + appPackageDir).
 * @returns Configured Express router.
 */
function createPortraitStudioRoutes(ctx) {
    if (ctx.appPackageDir)
        packageDir = ctx.appPackageDir;
    const surfaceDir = packageDir ? path.join(packageDir, 'tools') : path.resolve(process.cwd(), 'tools');
    (0, portrait_authorization_1.registerPortraitAuthorization)(ctx);
    const router = (0, express_1.Router)();
    router.use((0, portrait_authorization_1.createPortraitAuthorizationRoutes)(ctx));
    (0, portrait_face_assets_1.registerPortraitFaceAssets)(router, surfaceDir);
    router.use('/home-summary', (0, home_summary_1.createHomeSummaryRoutes)(ctx));
    const upload = (0, multer_1.default)({ storage: multer_1.default.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
    // Multipart events originate outside the request ALS chain. Bind the continuation while
    // the core's verified actor and restricted database identity are still current.
    const jsonBody = (0, express_1.json)({ limit: '64kb' });
    const uploadPhoto = (req, res, next) => {
        const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
        if (contentType.includes('multipart/form-data')) {
            upload.single('photo')(req, res, node_async_hooks_1.AsyncResource.bind(next));
            return;
        }
        jsonBody(req, res, next);
    };
    void ensureSchema(ctx)
        .then(() => sweepStuckRows(ctx, true))
        .catch((err) => logger.error({ err }, 'portrait-studio schema bootstrap failed'));
    /** GET /app — the studio surface (iframe target of the ribbon tile). */
    router.get('/app', (_req, res) => {
        res.sendFile(path.join(surfaceDir, 'portrait-studio.html'), (err) => {
            if (err) {
                logger.error({ err }, 'failed to serve portrait studio surface');
                res.status(404).send('Portrait Studio surface not found');
            }
        });
    });
    /** GET /capture-module — the surface's camera-source decision module. Served from the package
     *  (not inlined) so the SAME file the browser runs is the one `node tests/run.js` requires:
     *  a fallback branch cannot pass in the test and differ in the page. */
    router.get('/capture-module', (_req, res) => {
        res.type('application/javascript');
        res.sendFile(path.join(surfaceDir, 'portrait-capture.js'), (err) => {
            if (err) {
                logger.error({ err }, 'failed to serve portrait capture module');
                res.status(404).send('// portrait capture module not found');
            }
        });
    });
    router.get('/gallery-tools-module', (_req, res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.type('application/javascript');
        res.sendFile(path.join(surfaceDir, 'portrait-gallery-tools.js'), (err) => {
            if (err) {
                logger.error({ err }, 'failed to serve portrait gallery tools module');
                res.status(404).send('// portrait gallery tools module not found');
            }
        });
    });
    /** GET /catalog — style/theme cards for the picker. */
    router.get('/catalog', (_req, res) => {
        res.json((0, portrait_catalog_1.clientCatalog)());
    });
    /** GET /provider — is the image engine ACTUALLY working? Runs the provider's real
     *  credential probe when it has one (key validity + credit), because key-presence lies.
     *  Resolved with the CALLER's sub: the CLI rails are per-caller (demo carve), so the banner must
     *  answer for the user who is looking at it; a refused caller is told why, never offered another. */
    router.get('/provider', async (req, res) => {
        try {
            const chosen = await portraitProviderFor(callerSub(ctx));
            if (!chosen.ok) {
                res.json({ configured: false, provider: chosen.provider?.id ?? null, unavailable: chosen.refusal, detail: chosen.detail, hint: chosen.detail });
                return;
            }
            const provider = chosen.provider;
            if (provider.healthCheck) {
                const health = await provider.healthCheck();
                res.json({ configured: health.ok, provider: provider.id, costClass: provider.costClass, detail: health.detail, ...(health.ok ? {} : { hint: health.detail }) });
                return;
            }
            res.json({ configured: true, provider: provider.id, costClass: provider.costClass, detail: 'credential present (this provider has no live probe)' });
        }
        catch (err) {
            res.json({ configured: false, hint: err instanceof Error ? err.message : String(err) });
        }
    });
    /** POST /portraits — cropped photo (multipart 'photo' or owned JSON photo reference) + mode/style/options → queue a generation. */
    router.post('/portraits', uploadPhoto, async (req, res) => {
        const started = Date.now();
        try {
            const sub = callerSub(ctx);
            if (!sub) {
                res.status(401).json({ error: 'sign in to generate portraits' });
                return;
            }
            const body = (req.body && typeof req.body === 'object' ? req.body : {});
            if ((0, portrait_parity_1.hasSpoofedScope)(body) || (0, portrait_parity_1.hasSpoofedScope)(req.query)) {
                res.status(400).json({ error: 'scope fields are not allowed' });
                return;
            }
            let photoBuffer;
            let defaults = {};
            if (req.file && req.file.buffer?.length) {
                if (!/^image\//.test(req.file.mimetype || '')) {
                    res.status(400).json({ error: 'photo must be an image' });
                    return;
                }
                photoBuffer = req.file.buffer;
            }
            else {
                const resolved = await (0, portrait_parity_1.resolveOwnedPhotoReference)(ctx, sub, body, ownedRow);
                if ('error' in resolved) {
                    res.status(resolved.status).json({ error: resolved.error });
                    return;
                }
                photoBuffer = resolved.buffer;
                defaults = resolved.defaults;
            }
            const mode = String(body.mode || defaults.mode || 'professional');
            const style = String(body.style || defaults.style || '');
            if (!(0, portrait_catalog_1.isPortraitMode)(mode)) {
                res.status(400).json({ error: `unknown mode: ${mode}` });
                return;
            }
            if (!(0, portrait_catalog_1.findStyle)(mode, style)) {
                res.status(400).json({ error: `unknown ${mode} style: ${style}` });
                return;
            }
            const options = (0, portrait_parity_1.parseCreateOptions)(body, defaults.options);
            const badOverride = (0, portrait_catalog_1.validateOverrides)(options);
            if (badOverride) {
                res.status(400).json({ error: badOverride });
                return;
            }
            const subjectsRaw = body.subjects;
            const badSubjects = (0, portrait_catalog_1.validateSubjects)(mode, subjectsRaw === undefined || subjectsRaw === '' ? undefined : subjectsRaw);
            if (badSubjects) {
                res.status(400).json({ error: badSubjects });
                return;
            }
            delete options.subjects;
            if (mode === 'group')
                options.subjects = Number(subjectsRaw);
            if (body.title !== undefined && (typeof body.title !== 'string' || body.title.trim().length > 120)) {
                res.status(400).json({ error: 'title must be a string of at most 120 characters' });
                return;
            }
            const title = typeof body.title === 'string' ? body.title : (defaults.title || '');
            await startPortraitGeneration(ctx, res, { sub, mode, style, options, source: photoBuffer, title });
        }
        catch (err) {
            logger.error({ err, durationMs: Date.now() - started }, 'portrait create failed');
            res.status(errorStatus(err, 500)).json({ error: err instanceof Error ? err.message : 'portrait create failed' });
        }
    });
    /** GET /artifacts — read-only, caller-owned PNG listing for the shared artifact picker. */
    router.get('/artifacts', async (req, res) => {
        const sub = callerSub(ctx);
        if (!sub) {
            res.status(401).json({ error: 'sign in to choose portraits' });
            return;
        }
        const cursor = String(req.query.cursor || '0');
        if (!/^\d{1,7}$/.test(cursor)) {
            res.status(400).json({ error: 'invalid cursor' });
            return;
        }
        try {
            const rows = await ctx.pool.query(`SELECT portrait_id FROM ps_portraits WHERE user_sub = $1 AND owner_issuer = $3 AND status = 'done'
         AND output_path IS NOT NULL ORDER BY created_at DESC, portrait_id DESC LIMIT 51 OFFSET $2`, [sub, Number(cursor), callerIssuer(ctx)]);
            await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'read');
            res.set('Cache-Control', 'private, no-store').json({
                items: rows.rows.slice(0, 50).map(row => ({
                    name: `portrait-${row.portrait_id}.png`, type: 'image/png',
                    source: `/api/portrait-studio/portraits/${encodeURIComponent(row.portrait_id)}/image`,
                })),
                nextCursor: rows.rows.length > 50 ? String(Number(cursor) + 50) : null,
            });
        }
        catch (err) {
            logger.error({ err }, 'portrait artifact listing failed');
            res.status(503).json({ error: 'portraits temporarily unavailable' });
        }
    });
    /** GET /portraits — the caller's gallery, newest first (lazy stuck-row sweep first). */
    router.get('/portraits', async (req, res) => {
        try {
            const sub = callerSub(ctx);
            if (!sub) {
                res.status(401).json({ error: 'sign in to see your portraits' });
                return;
            }
            const r = await ctx.pool.query(`SELECT portrait_id, title, mode, style, status, error, model, cost_usd, created_at, updated_at,
                (options->>'subjects')::int AS subjects, (source_path IS NOT NULL) AS has_source
         FROM ps_portraits WHERE user_sub = $1 AND owner_issuer = $2 ORDER BY created_at DESC LIMIT 60`, [sub, callerIssuer(ctx)]);
            await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'read');
            res.set('Cache-Control', 'private, no-store').json({ portraits: r.rows.map((row) => (0, portrait_parity_1.formatPortraitSummary)(row)) });
        }
        catch (err) {
            logger.error({ err }, 'portrait list failed');
            res.status(errorStatus(err, 500)).json({ error: 'portrait list failed' });
        }
    });
    /** GET/HEAD /gallery/summary, /gallery/export.csv & /gallery/export.json — read-only caller-scoped gallery catalog summary and exports (1.18.2). */
    const exportGallery = (format, forceHead) => async (req, res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        try {
            const sub = callerSub(ctx);
            if (!sub) {
                res.status(401).json({ error: 'sign in to export your portraits' });
                return;
            }
            await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'read');
            const parsed = (0, portrait_export_1.parsePortraitExportFilter)(req.query);
            if (!parsed.ok) {
                res.status(400).json({ error: parsed.error, message: parsed.message });
                return;
            }
            const r = await ctx.pool.query(`SELECT portrait_id, title, mode, style, status, model, cost_usd, created_at, updated_at,
                (options->>'subjects')::int AS subjects, (source_path IS NOT NULL) AS has_source
         FROM ps_portraits WHERE user_sub = $1 AND owner_issuer = $2 ORDER BY created_at DESC LIMIT 60`, [sub, callerIssuer(ctx)]);
            await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'read');
            const allRows = r.rows || [];
            const filtered = (0, portrait_export_1.sortPortraits)((0, portrait_export_1.filterPortraits)(allRows, parsed), parsed.sort);
            const isHead = forceHead || String(req.method || 'GET').toUpperCase() === 'HEAD';
            let mime = 'application/json; charset=utf-8';
            let body;
            if (format === 'summary') {
                body = JSON.stringify({
                    filter: { mode: parsed.mode, status: parsed.status, sort: parsed.sort, q: parsed.q },
                    summary: (0, portrait_export_1.summarizePortraits)(filtered),
                    allSummary: (0, portrait_export_1.summarizePortraits)(allRows),
                    count: filtered.length,
                });
            }
            else if (format === 'csv') {
                mime = 'text/csv; charset=utf-8';
                res.setHeader('Content-Disposition', 'attachment; filename="portrait-gallery.csv"');
                body = (0, portrait_export_1.portraitsToCsv)(filtered);
            }
            else {
                res.setHeader('Content-Disposition', 'attachment; filename="portrait-gallery.json"');
                body = JSON.stringify((0, portrait_export_1.buildPortraitsJsonExport)(filtered, parsed), null, 2);
            }
            res.setHeader('Content-Type', mime);
            res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
            if (isHead) {
                res.status(200).end();
                return;
            }
            res.status(200).send(body);
        }
        catch (err) {
            logger.error({ err, format }, 'portrait gallery export failed');
            res.status(errorStatus(err, 500)).json({ error: 'portrait gallery export failed' });
        }
    };
    const bindGallery = (route, format) => {
        router.get(route, exportGallery(format, false));
        if (typeof router.head === 'function')
            router.head(route, exportGallery(format, true));
    };
    bindGallery('/gallery/summary', 'summary');
    bindGallery('/gallery/export.csv', 'csv');
    bindGallery('/gallery/export.json', 'json');
    /** GET /readiness — ADR-141 per-user readiness for the Intelligent Career group's "profile
     *  picture" step: done when the caller has at least one finished portrait. Reads only the
     *  caller's own rows; asked in the signed-in user's session by the kernel setup dashboard. */
    router.get('/readiness', async (req, res) => {
        const sub = callerSub(ctx);
        if (!sub) {
            res.status(401).json({ error: 'sign in to check your setup' });
            return;
        }
        try {
            const r = await ctx.pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'done')::int AS done, COUNT(*)::int AS total
           FROM ps_portraits WHERE user_sub = $1 AND owner_issuer = $2`, [sub, callerIssuer(ctx)]);
            const done = Number(r.rows[0]?.done || 0);
            const total = Number(r.rows[0]?.total || 0);
            const detail = done > 0
                ? `${done} portrait${done === 1 ? '' : 's'} ready to use.`
                : total > 0 ? 'A portrait is still generating — check back in a moment.' : 'No portrait yet — take or upload a photo and pick a style.';
            await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'read');
            res.set('Cache-Control', 'private, no-store').json({ portrait: { ready: done > 0, done, total, detail } });
        }
        catch (err) {
            logger.error({ err }, 'portrait readiness failed');
            res.status(errorStatus(err, 500)).json({ error: 'readiness unavailable' });
        }
    });
    /** GET /portraits/:id/image — the generated portrait (owner only). */
    router.get('/portraits/:id/image', async (req, res) => {
        try {
            const sub = callerSub(ctx);
            if (!sub) {
                res.status(401).json({ error: 'unauthenticated' });
                return;
            }
            const row = await ownedRow(ctx, req.params.id, sub);
            if (!row || row.status !== 'done') {
                res.status(404).json({ error: 'portrait not found' });
                return;
            }
            await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'read', req.params.id);
            if (req.query.download !== undefined)
                await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'export', req.params.id);
            sendImage(res, String(row.output_path || ''), req.query.download !== undefined);
        }
        catch (err) {
            logger.error({ err, portraitId: req.params.id }, 'portrait image serve failed');
            res.status(errorStatus(err, 500)).json({ error: 'portrait image serve failed' });
        }
    });
    /** GET /portraits/:id/export?size=300|600|portrait|landscape — formatted PNG download
     *  (owner only). The format set is closed (portrait-ops EXPORT_FORMATS) — passport squares
     *  and 4×6-print orientations, not a free-form resizer. */
    router.get('/portraits/:id/export', async (req, res) => {
        try {
            const sub = callerSub(ctx);
            if (!sub) {
                res.status(401).json({ error: 'unauthenticated' });
                return;
            }
            const fmt = (0, portrait_ops_1.exportFormat)(req.query.size);
            if (!fmt) {
                res.status(400).json({ error: `size must be one of: ${FORMAT_KEYS}` });
                return;
            }
            const row = await ownedRow(ctx, req.params.id, sub);
            if (!row || row.status !== 'done') {
                res.status(404).json({ error: 'portrait not found' });
                return;
            }
            const filePath = String(row.output_path || '');
            if (!filePath || !fs.existsSync(filePath)) {
                res.status(404).json({ error: 'image file not found' });
                return;
            }
            const image = await formatCrop(filePath, fmt.width, fmt.height);
            await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'export', req.params.id);
            res.setHeader('Content-Disposition', `attachment; filename="portrait-${String(row.portrait_id).slice(0, 8)}-${fmt.width}x${fmt.height}.png"`);
            res.setHeader('Content-Type', 'image/png');
            res.setHeader('Cache-Control', 'private, no-store');
            res.end(image);
        }
        catch (err) {
            logger.error({ err, portraitId: req.params.id }, 'portrait export failed');
            res.status(errorStatus(err, 500)).json({ error: 'portrait export failed' });
        }
    });
    /** Email remains a declared permission; the current subject-only connection broker cannot safely execute it. */
    router.post('/portraits/:id/email', async (req, res) => {
        try {
            await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'email', req.params.id);
            res.status(503).json({ error: 'portrait_mail_identity_unavailable', message: 'Email requires an issuer-qualified connection broker. Download the portrait and use your own mail application.' });
        }
        catch {
            res.status(403).json({ error: 'portrait_permission_denied' });
        }
    });
    /** GET /portraits/:id/source — the cropped input photo (owner only). */
    router.get('/portraits/:id/source', async (req, res) => {
        try {
            const sub = callerSub(ctx);
            if (!sub) {
                res.status(401).json({ error: 'unauthenticated' });
                return;
            }
            const row = await ownedRow(ctx, req.params.id, sub);
            if (!row) {
                res.status(404).json({ error: 'portrait not found' });
                return;
            }
            await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'read', req.params.id);
            sendImage(res, String(row.source_path || ''), false);
        }
        catch (err) {
            logger.error({ err, portraitId: req.params.id }, 'portrait source serve failed');
            res.status(errorStatus(err, 500)).json({ error: 'portrait source serve failed' });
        }
    });
    /** DELETE /portraits/:id — remove the row + its files (owner only). */
    router.delete('/portraits/:id', async (req, res) => {
        try {
            const sub = callerSub(ctx);
            if (!sub) {
                res.status(401).json({ error: 'unauthenticated' });
                return;
            }
            const row = await ownedRow(ctx, req.params.id, sub);
            if (!row) {
                res.status(404).json({ error: 'portrait not found' });
                return;
            }
            await (0, portrait_authorization_1.requirePortraitPermission)(ctx, 'delete', req.params.id);
            await ctx.pool.query(`DELETE FROM ps_portraits WHERE portrait_id = $1 AND user_sub = $2 AND owner_issuer = $3`, [req.params.id, sub, callerIssuer(ctx)]);
            for (const p of [row.source_path, row.original_path, row.output_path]) {
                if (p) {
                    try {
                        fs.rmSync(String(p), { force: true });
                    }
                    catch (err) {
                        logger.error({ err, path: p }, 'portrait file cleanup failed');
                    }
                }
            }
            res.json({ ok: true });
        }
        catch (err) {
            logger.error({ err, portraitId: req.params.id }, 'portrait delete failed');
            res.status(errorStatus(err, 500)).json({ error: 'portrait delete failed' });
        }
    });
    (0, portrait_parity_1.registerPortraitParityRoutes)(router, {
        ctx,
        dailyCap: DAILY_CAP,
        maxActivePerUser: MAX_ACTIVE_PER_USER,
        ownedRow,
        portraitProviderFor,
        startGeneration: (res, input) => startPortraitGeneration(ctx, res, input),
    });
    return router;
}
