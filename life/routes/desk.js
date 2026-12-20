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
exports.createLifeDeskRoutes = createLifeDeskRoutes;
const path = __importStar(require("path"));
const express_1 = require("express");
const life_catalog_1 = require("./life-catalog");
const ASSETS = {
    'desk.css': 'text/css; charset=utf-8',
    'desk.mjs': 'application/javascript; charset=utf-8',
};
function callerSub(req) {
    const oidc = req.oidc;
    const sub = oidc?.user?.sub || oidc?.user?.oid;
    return sub && oidc?.isAuthenticated?.() === true ? String(sub) : null;
}
function guardRead(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const sub = callerSub(req);
    if (!sub) {
        res.status(401).json({ error: 'not_authenticated' });
        return null;
    }
    const override = (0, life_catalog_1.findCallerOverrideHeader)(req.headers);
    if (override) {
        res.status(400).json({ error: 'caller_override_refused', header: override });
        return null;
    }
    try {
        return { sub, filter: (0, life_catalog_1.parseDeskFilter)((req.query || {})) };
    }
    catch {
        res.status(400).json({ error: 'invalid_life_filter' });
        return null;
    }
}
/** @description Read-only Life Desk launcher router mounted at /api/life/desk (oidc, no-sql-write). */
function createLifeDeskRoutes(ctx = {}) {
    const router = (0, express_1.Router)();
    const toolsDir = ctx.appPackageDir ? path.join(ctx.appPackageDir, 'tools') : path.resolve(__dirname, '../tools');
    router.get('/', (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.sendFile(path.join(toolsDir, 'desk.html'));
    });
    for (const [file, mime] of Object.entries(ASSETS)) {
        router.get(`/${file}`, (_req, res) => {
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Content-Type', mime);
            res.sendFile(path.join(toolsDir, file));
        });
    }
    registerDeskDataRoutes(router);
    return router;
}
function sendSizedPayload(res, contentType, body, count, headOnly, attachmentName) {
    res.setHeader('Content-Type', contentType);
    if (attachmentName) {
        res.setHeader('Content-Disposition', `attachment; filename="${attachmentName}"`);
    }
    res.setHeader('X-Export-Count', String(count));
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly) {
        res.status(200).end();
        return;
    }
    res.status(200).send(body);
}
function handleDeskApps(headOnly) {
    return (req, res) => {
        const g = guardRead(req, res);
        if (!g)
            return;
        const apps = (0, life_catalog_1.filterLifeApps)(life_catalog_1.LIFE_APPS, g.filter);
        const body = JSON.stringify({
            count: apps.length,
            total: life_catalog_1.LIFE_APPS.length,
            categories: life_catalog_1.LIFE_CATEGORIES,
            filter: g.filter,
            summary: (0, life_catalog_1.summarizeLifeApps)(apps),
            apps,
        });
        sendSizedPayload(res, 'application/json; charset=utf-8', body, apps.length, headOnly);
    };
}
function handleDeskSummary(headOnly) {
    return (req, res) => {
        const g = guardRead(req, res);
        if (!g)
            return;
        const apps = (0, life_catalog_1.filterLifeApps)(life_catalog_1.LIFE_APPS, g.filter);
        const body = JSON.stringify({
            schema: life_catalog_1.LIFE_SUMMARY_SCHEMA,
            count: apps.length,
            total: life_catalog_1.LIFE_APPS.length,
            filter: g.filter,
            summary: (0, life_catalog_1.summarizeLifeApps)(apps),
        });
        sendSizedPayload(res, 'application/json; charset=utf-8', body, apps.length, headOnly);
    };
}
function handleDeskDirectory(kind, headOnly) {
    return (req, res) => {
        const g = guardRead(req, res);
        if (!g)
            return;
        const apps = (0, life_catalog_1.filterLifeApps)(life_catalog_1.LIFE_APPS, g.filter);
        const mime = kind === 'csv'
            ? 'text/csv; charset=utf-8'
            : kind === 'md'
                ? 'text/markdown; charset=utf-8'
                : 'application/json; charset=utf-8';
        const body = kind === 'csv'
            ? (0, life_catalog_1.lifeDirectoryToCsv)(apps)
            : kind === 'md'
                ? (0, life_catalog_1.lifeDirectoryToMarkdown)(apps, g.filter)
                : `${JSON.stringify((0, life_catalog_1.buildLifeDirectoryJson)(apps, g.filter), null, 2)}\n`;
        sendSizedPayload(res, mime, body, apps.length, headOnly, `life-apps-directory.${kind}`);
    };
}
function registerDeskDataRoutes(router) {
    if (typeof router.head === 'function') {
        router.head('/apps', handleDeskApps(true));
        router.head('/summary', handleDeskSummary(true));
        router.head('/directory.csv', handleDeskDirectory('csv', true));
        router.head('/directory.json', handleDeskDirectory('json', true));
        router.head('/directory.md', handleDeskDirectory('md', true));
    }
    router.get('/apps', handleDeskApps(false));
    router.get('/summary', handleDeskSummary(false));
    router.get('/directory.csv', handleDeskDirectory('csv', false));
    router.get('/directory.json', handleDeskDirectory('json', false));
    router.get('/directory.md', handleDeskDirectory('md', false));
}
