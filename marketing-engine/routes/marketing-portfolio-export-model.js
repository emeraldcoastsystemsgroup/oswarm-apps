"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.findPortfolioSpoofKey = findPortfolioSpoofKey;
exports.parsePortfolioFilters = parsePortfolioFilters;
exports.buildCampaignPortfolioSummary = buildCampaignPortfolioSummary;
exports.portfolioCsvCell = portfolioCsvCell;
exports.renderPortfolioCsv = renderPortfolioCsv;
exports.buildPortfolioExportSnapshot = buildPortfolioExportSnapshot;
const VALID_STATUSES = new Set(['all', 'draft', 'active', 'paused', 'archived']);
const VALID_MOTIONS = new Set(['all', 'adoption', 'revenue']);
const SPOOF_KEYS = new Set([
    'user_sub', 'usersub', 'owner', 'ownersub', 'owner_sub', 'tenant', 'tenantid', 'tenant_id', 'issuer', 'workspace',
]);
function formatCents(cents) {
    const neg = cents < 0 ? '-' : '';
    const abs = Math.abs(Math.round(cents));
    return `${neg}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
function toCents(raw) {
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0;
}
/** Reject caller-supplied identity or tenant scope override parameters. */
function findPortfolioSpoofKey(query) {
    if (!query || typeof query !== 'object')
        return null;
    for (const key of Object.keys(query)) {
        const val = query[key];
        if (SPOOF_KEYS.has(key.toLowerCase()) && val !== undefined && val !== null && String(val).trim() !== '') {
            return key;
        }
    }
    return null;
}
/** Validate and normalize portfolio filter query parameters. */
function parsePortfolioFilters(query) {
    if (findPortfolioSpoofKey(query))
        return { ok: false, error: 'scope_override_forbidden' };
    const status = String(query?.status ?? 'all').trim().toLowerCase() || 'all';
    if (!VALID_STATUSES.has(status))
        return { ok: false, error: 'invalid_status' };
    const motion = String(query?.motion ?? 'all').trim().toLowerCase() || 'all';
    if (!VALID_MOTIONS.has(motion))
        return { ok: false, error: 'invalid_motion' };
    const rawStage = String(query?.stage ?? 'all').trim().toLowerCase();
    let stage = null;
    if (rawStage !== '' && rawStage !== 'all') {
        const parsed = Number(rawStage);
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > 3)
            return { ok: false, error: 'invalid_stage' };
        stage = parsed;
    }
    const q = String(query?.q ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    return { ok: true, filters: { status, motion, stage, q } };
}
function normalizeChannelPosture(channelRows) {
    return (channelRows || []).map((r) => {
        const enabled = r?.enabled === true;
        const standingAuthorization = r?.standing_authorization === true;
        const cap = Number(r?.daily_cap ?? 0);
        const dailyCap = Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : 0;
        return {
            channel: String(r?.channel || ''),
            enabled,
            standingAuthorization,
            dailyCap,
            armed: enabled && dailyCap > 0,
            pausedReason: r?.paused_reason ? String(r.paused_reason) : null,
        };
    });
}
function indexCampaignCounts(content, proposals) {
    const contentByCampaign = new Map();
    for (const item of content || []) {
        const cid = item?.campaign_id ? String(item.campaign_id) : '';
        if (!cid)
            continue;
        const bucket = contentByCampaign.get(cid) || { draft: 0, approved: 0, published: 0, rejected: 0 };
        const st = String(item?.status || 'draft');
        if (st in bucket)
            bucket[st] += 1;
        contentByCampaign.set(cid, bucket);
    }
    const proposalsByCampaign = new Map();
    for (const prop of proposals || []) {
        const cid = prop?.campaign_id ? String(prop.campaign_id) : '';
        if (!cid || prop?.status !== 'proposed')
            continue;
        proposalsByCampaign.set(cid, (proposalsByCampaign.get(cid) || 0) + 1);
    }
    return { contentByCampaign, proposalsByCampaign };
}
function mapCampaignRow(raw, contentByCampaign, proposalsByCampaign) {
    const id = String(raw?.campaign_id || '');
    const counts = contentByCampaign.get(id) || { draft: 0, approved: 0, published: 0, rejected: 0 };
    const budgetCents = toCents(raw?.budget_monthly_usd);
    const channels = Array.isArray(raw?.channels) ? raw.channels.filter((c) => typeof c === 'string') : [];
    const rawStatus = String(raw?.status || 'draft');
    const status = ['draft', 'active', 'paused', 'archived'].includes(rawStatus) ? rawStatus : 'draft';
    const stageNum = Number(raw?.stage ?? 0);
    return {
        campaignId: id,
        slug: String(raw?.slug || ''),
        name: String(raw?.name || ''),
        product: String(raw?.product || ''),
        motion: raw?.motion === 'revenue' ? 'revenue' : 'adoption',
        status,
        stage: Number.isInteger(stageNum) && stageNum >= 0 && stageNum <= 3 ? stageNum : 0,
        budgetMonthlyCents: budgetCents,
        budgetMonthlyFormatted: formatCents(budgetCents),
        channels,
        draftCount: counts.draft,
        approvedCount: counts.approved,
        publishedCount: counts.published,
        rejectedCount: counts.rejected,
        pendingProposals: proposalsByCampaign.get(id) || 0,
        updatedAt: raw?.updated_at ? String(raw.updated_at) : null,
    };
}
function summarizePortfolioTotals(filtered, totalCampaigns, channels) {
    const byStatus = { draft: 0, active: 0, paused: 0, archived: 0 };
    const byMotion = { adoption: 0, revenue: 0 };
    let totalBudgetCents = 0;
    let draftContentCount = 0;
    let approvedContentCount = 0;
    let publishedContentCount = 0;
    let pendingProposalsCount = 0;
    for (const row of filtered) {
        byStatus[row.status] += 1;
        byMotion[row.motion] += 1;
        totalBudgetCents += row.budgetMonthlyCents;
        draftContentCount += row.draftCount;
        approvedContentCount += row.approvedCount;
        publishedContentCount += row.publishedCount;
        pendingProposalsCount += row.pendingProposals;
    }
    const armedChannelsCount = channels.filter((c) => c.armed).length;
    return {
        totalCampaigns, filteredCount: filtered.length, byStatus, byMotion, armedChannelsCount,
        disarmedChannelsCount: channels.length - armedChannelsCount,
        totalMonthlyBudgetCents: totalBudgetCents, totalMonthlyBudgetFormatted: formatCents(totalBudgetCents),
        draftContentCount, approvedContentCount, publishedContentCount, pendingProposalsCount,
    };
}
/** Build filtered campaign portfolio summary with integer-cent totals and channel posture. */
function buildCampaignPortfolioSummary(input) {
    const { contentByCampaign, proposalsByCampaign } = indexCampaignCounts(input.content, input.proposals);
    const allRows = (input.campaigns || []).map((c) => mapCampaignRow(c, contentByCampaign, proposalsByCampaign));
    const needle = input.filters.q.toLowerCase();
    const filtered = allRows.filter((row) => {
        if (input.filters.status !== 'all' && row.status !== input.filters.status) return false;
        if (input.filters.motion !== 'all' && row.motion !== input.filters.motion) return false;
        if (input.filters.stage !== null && row.stage !== input.filters.stage) return false;
        return !needle || [row.name, row.product, row.slug].some((f) => f.toLowerCase().includes(needle));
    });
    const channels = normalizeChannelPosture(input.channels);
    return { filters: input.filters, channels, campaigns: filtered, totals: summarizePortfolioTotals(filtered, allRows.length, channels) };
}
/** Escape one CSV cell and neutralize spreadsheet formula prefixes (=, +, -, @, tab, CR). */
function portfolioCsvCell(value) {
    const text = String(value ?? '');
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
/** Render a formula-safe RFC-4180 CSV export for the filtered campaign portfolio. */
function renderPortfolioCsv(summary) {
    const header = 'campaign_id,slug,name,product,motion,status,stage,budget_monthly_usd,channels,draft_count,approved_count,published_count,pending_proposals,updated_at';
    const lines = (summary.campaigns || []).map((c) => [
        portfolioCsvCell(c.campaignId),
        portfolioCsvCell(c.slug),
        portfolioCsvCell(c.name),
        portfolioCsvCell(c.product),
        portfolioCsvCell(c.motion),
        portfolioCsvCell(c.status),
        String(c.stage),
        c.budgetMonthlyFormatted,
        portfolioCsvCell(c.channels.join('|')),
        String(c.draftCount),
        String(c.approvedCount),
        String(c.publishedCount),
        String(c.pendingProposals),
        portfolioCsvCell(c.updatedAt ?? ''),
    ].join(','));
    return [header, ...lines].join('\r\n');
}
/** Build a credential-free JSON export snapshot for the filtered campaign portfolio. */
function buildPortfolioExportSnapshot(summary, exportedAt = new Date().toISOString()) {
    return {
        format: 'marketing-portfolio-v1',
        exportedAt,
        filters: summary.filters,
        totals: summary.totals,
        channels: summary.channels,
        campaigns: summary.campaigns,
    };
}
