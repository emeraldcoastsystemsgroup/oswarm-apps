"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateStreamsExportQuery = validateStreamsExportQuery;
exports.buildStreamPostsJsonExport = buildStreamPostsJsonExport;
exports.textCsvCell = textCsvCell;
exports.summarizeStreamPipeline = summarizeStreamPipeline;
exports.streamPostsToCsv = streamPostsToCsv;
const switchboard_streams_model_1 = require("./switchboard-streams-model");
const FORMULA_PREFIX_RE = /^[\s\u0000]*[=+\-@\t\r]/;
const BODY_EXCERPT_MAX = 500;
const BASE_QUERY_KEYS = new Set(['state', 'workspace', 'platform', 'q', 'limit']);
/** Validate Streams summary/export query keys against a strict allowlist, rejecting unknown/array params. */
function validateStreamsExportQuery(query, allowFormat = false) {
    const src = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(src)) {
        if (!BASE_QUERY_KEYS.has(key) && !(allowFormat && key === 'format')) {
            return { ok: false, error: `unsupported query parameter: ${key}` };
        }
        if (Array.isArray(src[key])) {
            return { ok: false, error: `query parameter ${key} must be a single value` };
        }
    }
    if (!allowFormat)
        return { ok: true, format: 'json' };
    const rawFormat = String(src.format ?? 'csv').trim().toLowerCase() || 'csv';
    if (rawFormat !== 'csv' && rawFormat !== 'json') {
        return { ok: false, error: 'unsupported export format — use csv or json' };
    }
    return { ok: true, format: rawFormat };
}
/** Build a schema-versioned, owner-secret-free JSON export payload of Switchboard Streams posts. */
function buildStreamPostsJsonExport(posts, filters = {}, generatedAt) {
    const safePosts = (Array.isArray(posts) ? posts : []).map((post) => ({
        postId: post.postId ?? null,
        workspaceId: post.workspaceId ?? null,
        title: post.title ?? '',
        body: post.body ?? '',
        state: post.state ?? 'draft',
        tags: Array.isArray(post.tags) ? [...post.tags] : [],
        source: post.source ?? 'manual',
        judgeScore: post.judgeScore ?? null,
        revisionCount: Number(post.revisionCount) || 0,
        scheduledAt: post.scheduledAt ?? null,
        publishedAt: post.publishedAt ?? null,
        updatedAt: post.updatedAt ?? null,
        variants: (Array.isArray(post.variants) ? post.variants : []).map((v) => ({
            platform: v?.platform ?? null,
            status: v?.status ?? 'pending',
        })),
    }));
    return {
        schema: 'oshal.switchboard.streams.v1',
        generatedAt: generatedAt || new Date().toISOString(),
        exported: safePosts.length,
        filters: {
            state: filters.state ? String(filters.state) : null,
            workspace: filters.workspace ? String(filters.workspace) : null,
            platform: filters.platform ? String(filters.platform) : null,
            q: filters.q ? String(filters.q) : null,
        },
        summary: summarizeStreamPipeline(posts),
        posts: safePosts,
    };
}
/**
 * @description Format a text value for RFC-4180 CSV with spreadsheet formula-injection neutralization.
 * @param value - Text cell value.
 * @returns Escaped RFC-4180 cell string.
 */
function textCsvCell(value) {
    const raw = value === null || value === undefined ? '' : String(value);
    const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function numCsvCell(value) {
    if (value === null || value === undefined || value === '')
        return '';
    const n = Number(value);
    return Number.isFinite(n) ? String(n) : '';
}
/**
 * @description Summarize an owner's Switchboard Streams editorial pipeline across states, platforms, and revisions.
 * @param posts - Mapped caller-owned stream posts.
 * @param nowMs - Reference clock in epoch milliseconds.
 * @returns Aggregate pipeline summary counts and averages.
 */
function summarizeStreamPipeline(posts, nowMs = Date.now()) {
    const list = Array.isArray(posts) ? posts : [];
    const countsByState = Object.fromEntries(switchboard_streams_model_1.STATES.map((s) => [s, 0]));
    const platformCounts = {};
    let scheduledUpcoming = 0;
    let scoreSum = 0;
    let scoreCount = 0;
    let totalRevisions = 0;
    for (const post of list) {
        const state = String(post.state || 'draft');
        countsByState[state] = (countsByState[state] || 0) + 1;
        totalRevisions += Math.max(0, Number(post.revisionCount) || 0);
        if (post.judgeScore !== null && post.judgeScore !== undefined && post.judgeScore !== '') {
            const score = Number(post.judgeScore);
            if (Number.isFinite(score)) {
                scoreSum += score;
                scoreCount += 1;
            }
        }
        if (state === 'scheduled' && post.scheduledAt) {
            const at = Date.parse(String(post.scheduledAt));
            if (Number.isFinite(at) && at > nowMs)
                scheduledUpcoming += 1;
        }
        for (const v of Array.isArray(post.variants) ? post.variants : []) {
            const plat = String(v?.platform || '').trim().toLowerCase();
            if (plat)
                platformCounts[plat] = (platformCounts[plat] || 0) + 1;
        }
    }
    return {
        totalPosts: list.length,
        countsByState,
        platformCounts,
        scheduledUpcoming,
        averageJudgeScore: scoreCount ? Number((scoreSum / scoreCount).toFixed(1)) : null,
        totalRevisions,
    };
}
/**
 * @description Render caller-owned Switchboard Streams posts as formula-safe RFC-4180 CSV.
 * @param posts - Filtered mapped stream posts.
 * @returns UTF-8 CSV payload.
 */
function streamPostsToCsv(posts) {
    const header = [
        'post_id', 'state', 'title', 'source', 'workspace_id',
        'platforms', 'tags', 'judge_score', 'revision_count',
        'scheduled_at', 'published_at', 'updated_at', 'body_excerpt',
    ];
    const lines = [header.join(',')];
    for (const post of Array.isArray(posts) ? posts : []) {
        const platforms = (Array.isArray(post.variants) ? post.variants : [])
            .map((v) => String(v?.platform || '').trim())
            .filter(Boolean)
            .join(';');
        const tags = (Array.isArray(post.tags) ? post.tags : [])
            .map((t) => String(t || '').trim())
            .filter(Boolean)
            .join(';');
        const excerpt = String(post.body || '').replace(/\s+/g, ' ').trim().slice(0, BODY_EXCERPT_MAX);
        lines.push([
            textCsvCell(post.postId),
            textCsvCell(post.state),
            textCsvCell(post.title),
            textCsvCell(post.source),
            textCsvCell(post.workspaceId || ''),
            textCsvCell(platforms),
            textCsvCell(tags),
            numCsvCell(post.judgeScore),
            numCsvCell(post.revisionCount ?? 0),
            textCsvCell(post.scheduledAt || ''),
            textCsvCell(post.publishedAt || ''),
            textCsvCell(post.updatedAt || ''),
            textCsvCell(excerpt),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
