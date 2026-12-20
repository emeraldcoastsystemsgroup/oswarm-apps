"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VIDEO_CALLER_OVERRIDE_HEADERS = exports.VIDEO_CATALOG_MD_FILENAME = exports.VIDEO_CATALOG_JSON_FILENAME = void 0;
exports.hasCallerOverrideHeader = hasCallerOverrideHeader;
exports.scrubVideoText = scrubVideoText;
exports.parseVideoCatalogFilters = parseVideoCatalogFilters;
exports.sanitizeVideoProject = sanitizeVideoProject;
exports.filterAndSortVideoProjects = filterAndSortVideoProjects;
exports.summarizeVideoProjects = summarizeVideoProjects;
exports.videoProjectsToJsonExport = videoProjectsToJsonExport;
exports.videoProjectsToMarkdown = videoProjectsToMarkdown;
exports.registerProjectCatalogRoutes = registerProjectCatalogRoutes;
const video_editor_types_1 = require("./video-editor-types");
const video_editor_http_1 = require("./video-editor-http");
exports.VIDEO_CATALOG_JSON_FILENAME = 'video-editor-projects.json';
exports.VIDEO_CATALOG_MD_FILENAME = 'video-editor-projects.md';
exports.VIDEO_CALLER_OVERRIDE_HEADERS = Object.freeze([
    'x-oshal-owner',
    'x-owner',
    'x-user-sub',
    'x-caller-sub',
    'x-actor-sub',
    'x-forwarded-user',
    'x-impersonate-user',
]);
const VALID_SORTS = new Set(['updated_desc', 'title', 'revision_desc']);
const ALLOWED_QUERY_KEYS = new Set(['q', 'minRevision', 'sort']);
function clipText(value, cap = 200) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, cap);
}
function isoInstant(value) {
    if (value == null || value === '')
        return null;
    const d = value instanceof Date ? value : new Date(String(value));
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}
function hasCallerOverrideHeader(headers) {
    if (!headers || typeof headers !== 'object')
        return false;
    for (const key of Object.keys(headers)) {
        if (exports.VIDEO_CALLER_OVERRIDE_HEADERS.includes(key.toLowerCase())) {
            const val = headers[key];
            if (val !== undefined && String(val).trim() !== '')
                return true;
        }
    }
    return false;
}
function scrubVideoText(value) {
    return String(value ?? '')
        .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, 'Bearer [redacted]')
        .replace(/\b(access_token|refresh_token|oauth_token|api_key|client_secret|session_secret|token|authorization)\s*([:=])\s*([^\s,;'"&]+)/gi, '$1$2[redacted]');
}
function parseVideoCatalogFilters(query) {
    const src = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(src)) {
        if (!ALLOWED_QUERY_KEYS.has(key) || Array.isArray(src[key])) {
            throw new video_editor_types_1.EditorError(400, 'invalid_video_edit_query');
        }
    }
    const q = clipText(src.q ?? '', 120);
    let minRevision = 1;
    if (src.minRevision != null && String(src.minRevision).trim() !== '') {
        const n = Number(String(src.minRevision).trim());
        if (!Number.isInteger(n) || n < 1 || n > 10000) {
            throw new video_editor_types_1.EditorError(400, 'invalid_video_edit_query');
        }
        minRevision = n;
    }
    const sort = (String(src.sort ?? 'updated_desc').trim().toLowerCase() || 'updated_desc');
    if (!VALID_SORTS.has(sort))
        throw new video_editor_types_1.EditorError(400, 'invalid_video_edit_query');
    return { q, minRevision, sort };
}
function sanitizeVideoProject(project) {
    return {
        id: clipText(project?.id, 64),
        title: clipText(scrubVideoText(project?.title), 160),
        revision: Math.max(0, Math.round(Number(project?.revision) || 0)),
        updatedAt: isoInstant(project?.updatedAt ?? project?.updated_at),
    };
}
function filterAndSortVideoProjects(projects, filters) {
    const needle = filters.q.toLowerCase();
    const minRev = filters.minRevision || 1;
    const list = (Array.isArray(projects) ? projects : []).map(sanitizeVideoProject).filter((p) => {
        if (p.revision < minRev)
            return false;
        if (!needle)
            return true;
        return `${p.title} ${p.id}`.toLowerCase().includes(needle);
    });
    if (filters.sort === 'title') {
        list.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
    }
    else if (filters.sort === 'revision_desc') {
        list.sort((a, b) => b.revision - a.revision || a.title.localeCompare(b.title));
    }
    else {
        list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || a.title.localeCompare(b.title));
    }
    return list;
}
function summarizeVideoProjects(projects) {
    const list = (Array.isArray(projects) ? projects : []).map(sanitizeVideoProject);
    let totalRevisions = 0;
    let highestRevision = 0;
    let latestUpdatedAt = null;
    for (const p of list) {
        totalRevisions += p.revision;
        if (p.revision > highestRevision)
            highestRevision = p.revision;
        if (p.updatedAt && (!latestUpdatedAt || p.updatedAt > latestUpdatedAt))
            latestUpdatedAt = p.updatedAt;
    }
    return { totalCount: list.length, totalRevisions, highestRevision, latestUpdatedAt };
}
function videoProjectsToJsonExport(allProjects, filteredProjects, filters, exportedAt = new Date().toISOString()) {
    return {
        exportedAt,
        filters,
        summary: summarizeVideoProjects(allProjects),
        filteredSummary: summarizeVideoProjects(filteredProjects),
        projects: filteredProjects,
    };
}
function videoProjectsToMarkdown(allProjects, filteredProjects, filters, exportedAt = new Date().toISOString()) {
    const summary = summarizeVideoProjects(allProjects);
    const lines = [
        '# Video Editor Projects Brief',
        '',
        `- Exported: ${exportedAt}`,
        `- Filter: query=${filters.q || 'none'}, minRevision=${filters.minRevision}, sort=${filters.sort}`,
        `- Total projects: ${summary.totalCount} (${summary.totalRevisions} total revisions, highest r${summary.highestRevision})`,
        `- Matching projects: ${filteredProjects.length}`,
        '',
    ];
    if (!filteredProjects.length) {
        lines.push('_No saved video projects match the active filter._', '');
        return lines.join('\n');
    }
    filteredProjects.forEach((p, idx) => {
        lines.push(`## ${idx + 1}. ${p.title || 'Untitled video'}`);
        lines.push(`- ID: \`${p.id}\` · Revision: r${p.revision} · Updated: ${p.updatedAt || '—'}`, '');
    });
    return lines.join('\n');
}
function sendBody(res, contentType, body, headOnly, attachmentFilename) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', contentType);
    if (attachmentFilename) {
        res.setHeader('Content-Disposition', `attachment; filename="${attachmentFilename}"`);
    }
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly) {
        res.status(200).end();
        return;
    }
    res.status(200).send(body);
}
function loadCatalogQuery(req) {
    if (hasCallerOverrideHeader(req.headers)) {
        throw new video_editor_types_1.EditorError(400, 'video_edit_caller_override_refused');
    }
    return parseVideoCatalogFilters((req.query || {}));
}
/**
 * @description Mount read-only owner-scoped Video editor project catalog summary and JSON/Markdown
 * attachment export routes behind existing own editor.view + editor.read permissions.
 * @param router - Editor Express router. @param env - Shared route environment.
 */
function registerProjectCatalogRoutes(router, env) {
    const serve = (kind, headOnly) => (0, video_editor_http_1.handler)(env, 'read', async (req, res, owner) => {
        const filters = loadCatalogQuery(req);
        const all = await env.store.list(owner);
        await (0, video_editor_http_1.confirm)(env, 'read', owner)();
        const filtered = filterAndSortVideoProjects(all, filters);
        if (kind === 'md') {
            sendBody(res, 'text/markdown; charset=utf-8', videoProjectsToMarkdown(all, filtered, filters), headOnly, exports.VIDEO_CATALOG_MD_FILENAME);
            return;
        }
        if (kind === 'json') {
            const payload = JSON.stringify(videoProjectsToJsonExport(all, filtered, filters), null, 2) + '\n';
            sendBody(res, 'application/json; charset=utf-8', payload, headOnly, exports.VIDEO_CATALOG_JSON_FILENAME);
            return;
        }
        const payload = JSON.stringify({
            filters,
            summary: summarizeVideoProjects(all),
            filteredSummary: summarizeVideoProjects(filtered),
            projects: filtered,
        });
        sendBody(res, 'application/json; charset=utf-8', payload, headOnly);
    });
    const mountBoth = (path, kind) => {
        router.get(path, (0, video_editor_http_1.admit)(env, 'read'), serve(kind, false));
        if (typeof router.head === 'function') {
            router.head(path, (0, video_editor_http_1.admit)(env, 'read'), serve(kind, true));
        }
    };
    mountBoth('/editor/catalog/summary', 'summary');
    mountBoth('/editor/catalog/export.json', 'json');
    mountBoth('/editor/catalog/export.md', 'md');
}
