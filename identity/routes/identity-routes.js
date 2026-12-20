"use strict";
/**
 * Identity Hub routes — the click-to-access launcher over the caller's connected
 * accounts (ADR-036/038).
 *
 * The Identity Hub is a VIEW over data that already exists: the provider catalog and
 * the caller's connection state come from the existing GET /api/connect/list (the
 * single source of truth — and the only place that knows which OAuth clients are
 * configured), so this module never re-derives the catalog and never touches a token.
 * The surface adds three actions per account — Open (deep-link into the provider),
 * Reconnect, and Connect — all of which reuse /api/connect/:provider/start. No secret
 * is ever shown, copied, or handed back: this launches accounts the user already
 * authorized; it does not change the security posture.
 *
 * The ONLY reasoning here is an optional "access review": the accountable
 * identity-advisor bot reads the caller's connection METADATA (provider, account
 * label, personal/shared, default flag, token expiry — NEVER the tokens themselves)
 * and flags what needs attention (expired logins, duplicates, recommended-but-missing
 * connectors). It is reason-only, so it runs INLINE on the api container (claude-code)
 * like finance-analyst / kid-lens, and its cost lands in chat_tasks under its agent_id.
 *
 * Every route is requiresAuth-gated at mount (auth is opt-in per route, CLAUDE.md).
 *
 *
 * @module identity-routes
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
exports.nativeInventory = nativeInventory;
exports.createIdentityRoutes = createIdentityRoutes;
const identity_summary_1 = require("./identity-summary");
const identity_inventory_export_1 = require("./identity-inventory-export");
const express_1 = require("express");
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const logger_1 = require("@/shared/logger");
const agent_management_1 = require("@/features/agent-management");
const connector_tenancy_1 = require("@/app/routes/connector-tenancy");
const inline_bot_execution_1 = require("@/app/routes/inline-bot-execution");
const logger = (0, logger_1.createChildLogger)({ module: 'identity-routes' });
/** The identity-advisor bot — reason-only, runs inline on the api container (claude-code). */
const IDENTITY_AGENT_ID = 'a0000000-0000-0000-0000-000000000045';
const botClient = new agent_management_1.BotNodeClient((0, agent_management_1.createRegistryEndpointResolver)());
/** Load-time-only fallback for frameworks predating ctx.appPackageDir (D10). */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';
/**
 * Resolve the Identity Hub page from the package's tools/ dir (ctx.appPackageDir,
 * captured at factory time per D10), with the load-time env fallback and a final
 * __dirname fallback into this package's own tree.
 */
function identityHtml(appPackageDir) {
    const candidates = [
        appPackageDir ? path.join(appPackageDir, 'tools', 'identity.html') : '',
        LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, 'tools', 'identity.html') : '',
        path.resolve(__dirname, '../tools/identity.html'),
    ].filter(Boolean);
    return candidates.find((p) => fs.existsSync(p)) || candidates[candidates.length - 1];
}
/** Unrenewable grants this close to lapsing count as expiring (the framework's UNRENEWABLE_EXPIRING_WINDOW_MS). */
const EXPIRING_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
/**
 * @description Map the kernel's connection metadata onto the advisor inventory with the framework's rules: expired means
 * revoked, or lapsed with nothing to renew it; expiring means unrenewable and inside the 14-day window.
 * @param connections - The connectors.metadata `connections` rows.
 * @param now - Clock seam in milliseconds.
 * @returns One metadata-only item per connection.
 */
function nativeInventory(connections, now = Date.now()) {
    return connections.map((c) => {
        const at = c.expires_at_ms == null ? null : Number(c.expires_at_ms);
        const renewable = c.renewable === true;
        const lapsed = at !== null && at <= now && !renewable;
        return {
            provider: String(c.provider || ''), label: c.label ? String(c.label) : null, account: null, shared: c.shared === true,
            isDefault: false, expiry: at === null ? null : new Date(at).toISOString(), refreshable: renewable,
            expired: c.revoked === true || lapsed, expiring: !lapsed && c.revoked !== true && at !== null && !renewable && at - now <= EXPIRING_WINDOW_MS,
        };
    });
}
/**
 * @description The access-review inventory: the kernel's connection metadata under the native kernel, else the framework
 * connection store. Null when the kernel offers no connection metadata, so the route never mistakes it for "none".
 * @param ctx - App context.
 * @param sub - The signed-in caller's OIDC sub.
 * @returns The inventory, or null when unavailable.
 */
async function buildCallerInventory(ctx, sub) {
    if (process.env.OSHAL_EGRESS !== 'kernel')
        return buildInventory(ctx.pool, sub);
    const intent = ctx.intent;
    if (typeof intent !== 'function')
        return null;
    const answer = (await intent.call(ctx, 'connectors.metadata', {}));
    return Array.isArray(answer?.connections) ? nativeInventory(answer.connections) : null;
}
/** Signed-in caller's OIDC sub. */
function callerSub(req) {
    const u = req.oidc?.user;
    const sub = u?.sub || u?.oid;
    return sub ? String(sub) : null;
}
/** Serve the packaged surface file. */
function servePage(file) {
    return (_req, res) => {
        res.sendFile(file, (err) => {
            if (err) {
                logger.error({ err, file }, 'serve identity surface failed');
                res.status(404).send('Not found');
            }
        });
    };
}
/**
 * @description Maps the caller's accessible connections to a metadata-only inventory.
 * Tokens are deliberately dropped — the advisor only ever reasons over metadata.
 * @param pool - Postgres pool.
 * @param sub - the signed-in caller's OIDC sub.
 * @returns one InventoryItem per accessible connection (personal ∪ shared).
 */
async function buildInventory(pool, sub) {
    const rows = await (0, connector_tenancy_1.accessibleConnections)(pool, sub);
    const now = Date.now();
    return rows.map((r) => ({
        provider: r.provider,
        label: r.label || r.account_email || null,
        account: r.account_email || null,
        shared: Boolean(r.tenant_id),
        isDefault: Boolean(r.is_default),
        expiry: r.expiry ? new Date(r.expiry).toISOString() : null,
        refreshable: Boolean(r.refresh_token),
        // The core definition, shared with the /api/connect/list projection. This used to be
        // `expiry < now`, which flagged every refreshable connection whose hour-long access token
        // had lapsed - on a real deployment, 9 of 18 accounts, all of them healthy (BUG-13).
        expired: (0, connector_tenancy_1.isConnectionExpired)(r, now),
        expiring: (0, connector_tenancy_1.isConnectionExpiring)(r, now),
    }));
}
/** Build the access-review prompt over the metadata inventory (no secrets present). */
function buildAdvicePrompt(inventory) {
    return [
        'You are an access-health advisor. Below is a READ-ONLY inventory of one person\'s',
        'connected accounts — METADATA ONLY (no passwords, tokens, or secrets are present or',
        'available to you). Produce a short, practical "state of your logins" review in Markdown',
        'with these sections (omit a section if it has nothing to say):',
        '',
        '## Needs attention now',
        'Authorizations that need re-consent - the `expired` flag. Name the provider and account.',
        'A past `expiry` with `refreshable: true` renews itself silently and is NOT a problem;',
        'never report one as expired.',
        '## Expiring authorizations',
        'Unrenewable connections that will lapse soon - the `expiring` flag. Name the provider, account,',
        'and approximately how many days are left until expiry so the user can reconnect before it breaks.',
        '## Housekeeping',
        'Duplicate accounts for one provider, a provider with no default set, or stale-looking accounts.',
        '## Worth adding',
        'Recommended-but-missing connectors that would genuinely round out their setup (only if useful).',
        '',
        'Be concise — short sentences, tight bullets, no preamble, no sign-off. You OBSERVE and',
        'RECOMMEND only; you never connect, reconnect, or revoke anything (those are one-click',
        'actions the person takes themselves). Ground every statement in the inventory below.',
        '',
        'CONNECTION INVENTORY (JSON, metadata only):',
        JSON.stringify(inventory, null, 2),
    ].join('\n');
}
/** Run the identity-advisor bot over the metadata inventory; returns its Markdown review. */
async function runAdvisor(ctx, sub, inventory) {
    const result = await (0, inline_bot_execution_1.executeBotOrInline)(ctx, botClient, IDENTITY_AGENT_ID, {
        text: buildAdvicePrompt(inventory), taskId: `identity-${sub}`, workspaceFolderId: `identity-${sub}`,
        agentId: IDENTITY_AGENT_ID, agenticMode: true, direct: true, userSub: sub,
    });
    return String(result.response || '').trim();
}
/**
 * @description Builds the Identity Hub router (mounted at /api/identity behind
 * requiresAuth by the manifest route mounter — auth: oidc, what core server.ts mounted).
 * @param ctx - App context (Postgres pool for the connection store + appPackageDir).
 * @returns Express router.
 */
function createIdentityRoutes(ctx) {
    const router = (0, express_1.Router)();
    router.use((0, identity_summary_1.createIdentitySummaryRoutes)(ctx));
    const surface = identityHtml(ctx.appPackageDir);
    router.get('/', servePage(surface));
    router.get('/ui', servePage(surface));
    /** GET /advice — the access review. The identity-advisor bot reasons over the
     *  caller's connection METADATA inventory (never tokens). Skips the LLM when there
     *  is nothing connected yet, so an empty hub costs nothing. */
    router.get('/advice', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        try {
            const inventory = await buildCallerInventory(ctx, sub);
            if (!inventory) {
                res.status(503).json({ error: 'connections_unavailable', message: 'Connection details are not available right now — try again.' });
                return;
            }
            if (inventory.length === 0) {
                res.json({ advice: 'You haven\'t connected any accounts yet. Connect the ones you use most — email, calendar, and your main social or storage account — and they\'ll show up here for one-click access.', count: 0, empty: true });
                return;
            }
            const advice = await runAdvisor(ctx, sub, inventory);
            if (!advice) {
                res.status(502).json({ error: 'empty_review', message: 'The advisor returned nothing — try again.' });
                return;
            }
            res.json({ advice, count: inventory.length, empty: false });
        }
        catch (err) {
            logger.error({ err }, 'identity advice failed');
            res.status(502).json({ error: err.message });
        }
    });
    function guardInventoryRead(req, res) {
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return null;
        }
        const override = (0, identity_inventory_export_1.findCallerOverrideHeader)(req.headers);
        if (override) {
            res.status(400).json({ error: 'caller_override_header_rejected', header: override });
            return null;
        }
        return sub;
    }
    const serveInventorySummary = (headOnly) => async (req, res) => {
        const sub = guardInventoryRead(req, res);
        if (!sub)
            return;
        const parsed = (0, identity_inventory_export_1.parseInventoryExportQuery)(req.query);
        if ('error' in parsed) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        try {
            const inventory = await buildCallerInventory(ctx, sub);
            if (!inventory) {
                res.status(503).json({ error: 'connections_unavailable', message: 'Connection details are not available right now — try again.' });
                return;
            }
            const summary = (0, identity_inventory_export_1.buildInventorySummary)(inventory, parsed.filter);
            const body = JSON.stringify(summary);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('X-Export-Count', String(summary.matched));
            res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
            if (headOnly) {
                res.status(200).end();
                return;
            }
            res.status(200).send(body);
        }
        catch (err) {
            logger.error({ err }, 'identity inventory summary failed');
            res.status(503).json({ error: 'connections_unavailable' });
        }
    };
    const serveInventoryExport = (kind, headOnly) => async (req, res) => {
        const sub = guardInventoryRead(req, res);
        if (!sub)
            return;
        const parsed = (0, identity_inventory_export_1.parseInventoryExportQuery)(req.query);
        if ('error' in parsed) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        try {
            const inventory = await buildCallerInventory(ctx, sub);
            if (!inventory) {
                res.status(503).json({
                    error: 'connections_unavailable',
                    message: 'Connection details are not available right now — try again.',
                });
                return;
            }
            const matched = (0, identity_inventory_export_1.filterInventoryItems)(inventory, parsed.filter).length;
            const body = kind === 'csv'
                ? (0, identity_inventory_export_1.inventoryToCsv)(inventory, parsed.filter)
                : JSON.stringify((0, identity_inventory_export_1.buildInventoryJsonExport)(inventory, parsed.filter), null, 2);
            res.setHeader('Content-Disposition', `attachment; filename="identity-connections.${kind}"`);
            res.setHeader('Content-Type', kind === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
            res.setHeader('X-Export-Count', String(matched));
            res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
            if (headOnly) {
                res.status(200).end();
                return;
            }
            res.status(200).send(body);
        }
        catch (err) {
            logger.error({ err, kind }, 'identity inventory export failed');
            res.status(503).json({ error: 'connections_unavailable' });
        }
    };
    if (typeof router.head === 'function') {
        router.head('/inventory/summary', serveInventorySummary(true));
        router.head('/inventory/export.csv', serveInventoryExport('csv', true));
        router.head('/inventory/export.json', serveInventoryExport('json', true));
    }
    router.get('/inventory/summary', serveInventorySummary(false));
    router.get('/inventory/export.csv', serveInventoryExport('csv', false));
    router.get('/inventory/export.json', serveInventoryExport('json', false));
    return router;
}
//# sourceMappingURL=identity-routes.js.map