"use strict";
/**
 *
 * @module marketing-ads-model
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
exports.AD_PLATFORM_LABELS = exports.AD_PLATFORMS = void 0;
exports.normalizeAdPlatform = normalizeAdPlatform;
exports.normalizeCycleMonth = normalizeCycleMonth;
exports.buildAdActualReferenceId = buildAdActualReferenceId;
exports.normalizeAdSpendInput = normalizeAdSpendInput;
exports.normalizeAdBudgetProposalInput = normalizeAdBudgetProposalInput;
exports.evaluateAdBudgetApplyGate = evaluateAdBudgetApplyGate;
exports.buildAdWriteIntentReceipt = buildAdWriteIntentReceipt;
exports.summarizeAdPlatformSpend = summarizeAdPlatformSpend;
const crypto = __importStar(require("crypto"));
const marketing_actuals_model_1 = require("./marketing-actuals-model");
exports.AD_PLATFORMS = ['google_ads', 'microsoft_ads', 'meta_ads', 'linkedin_ads'];
exports.AD_PLATFORM_LABELS = {
    google_ads: 'Google Ads',
    microsoft_ads: 'Microsoft Advertising',
    meta_ads: 'Meta Ads',
    linkedin_ads: 'LinkedIn Ads',
};
const EXT_REF_RE = /^[A-Za-z0-9._:@/-]{1,96}$/;
const CYCLE_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_CENTS = 100_000_000_00; // $100M safety cap
const MAX_COUNT = 1_000_000_000;
function parseNonNegCents(centsRaw, usdRaw) {
    if (centsRaw !== undefined && centsRaw !== null && centsRaw !== '') {
        const n = Number(centsRaw);
        return Number.isSafeInteger(n) && n >= 0 && n <= MAX_CENTS ? n : null;
    }
    if (usdRaw === undefined || usdRaw === null || usdRaw === '')
        return null;
    const usd = Number(String(usdRaw).trim());
    if (!Number.isFinite(usd) || usd < 0)
        return null;
    const cents = Math.round(usd * 100);
    return Number.isSafeInteger(cents) && cents >= 0 && cents <= MAX_CENTS ? cents : null;
}
function parseNonNegInt(raw, fallback = 0) {
    if (raw === undefined || raw === null || raw === '')
        return fallback;
    const n = Number(raw);
    return Number.isSafeInteger(n) && n >= 0 && n <= MAX_COUNT ? n : null;
}
/** @description Normalize a paid ads platform slug (e.g. google_ads, meta_ads). */
function normalizeAdPlatform(raw) {
    if (typeof raw !== 'string')
        return null;
    const v = raw.trim().toLowerCase().replace(/-/g, '_');
    return exports.AD_PLATFORMS.includes(v) ? v : null;
}
/** @description Validate a YYYY-MM monthly reallocation cycle string. */
function normalizeCycleMonth(raw, fallback) {
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        return fallback ?? new Date().toISOString().slice(0, 7);
    }
    const s = String(raw).trim().slice(0, 7);
    return CYCLE_MONTH_RE.test(s) ? s : null;
}
/** @description Build deterministic reference_id linking daily ad spend to campaign actuals. */
function buildAdActualReferenceId(platform, externalRef, spendDate) {
    return `ads:${platform}:${externalRef}:${spendDate}`.slice(0, 128);
}
/** @description Validate and normalize a daily paid ad spend ingest payload. */
function normalizeAdSpendInput(raw, opts = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ok: false, error: 'invalid_ad_spend_payload', message: 'Ad spend body must be a JSON object.' };
    }
    const b = raw;
    const campaignId = typeof (b.campaignId ?? b.campaign_id) === 'string' ? String(b.campaignId ?? b.campaign_id).trim() : '';
    if (!campaignId)
        return { ok: false, error: 'campaign_id_required', message: 'campaignId is required.' };
    const platform = normalizeAdPlatform(b.platform);
    if (!platform)
        return { ok: false, error: 'invalid_ad_platform', message: `platform must be one of ${exports.AD_PLATFORMS.join(', ')}.` };
    const externalCampaignRef = typeof (b.externalCampaignRef ?? b.external_campaign_ref) === 'string'
        ? String(b.externalCampaignRef ?? b.external_campaign_ref).trim()
        : '';
    if (!EXT_REF_RE.test(externalCampaignRef)) {
        return { ok: false, error: 'invalid_external_ref', message: 'externalCampaignRef must be 1–96 safe identifier characters.' };
    }
    const nowIso = opts.nowIso ?? new Date().toISOString();
    const spendDate = (0, marketing_actuals_model_1.normalizeIsoDate)(b.spendDate ?? b.spend_date, nowIso.slice(0, 10));
    if (!spendDate)
        return { ok: false, error: 'invalid_spend_date', message: 'spendDate must be a valid YYYY-MM-DD date.' };
    const spendCents = parseNonNegCents(b.spendCents ?? b.spend_cents, b.spendUsd ?? b.spend_usd);
    if (spendCents === null)
        return { ok: false, error: 'invalid_spend_amount', message: 'spendCents or spendUsd must be a non-negative amount.' };
    const impressions = parseNonNegInt(b.impressions, 0);
    const clicks = parseNonNegInt(b.clicks, 0);
    const conversions = parseNonNegInt(b.conversions, 0);
    if (impressions === null || clicks === null || conversions === null) {
        return { ok: false, error: 'invalid_ad_metrics', message: 'impressions, clicks, and conversions must be non-negative integers.' };
    }
    const note = typeof b.note === 'string' ? b.note.trim().slice(0, 300) : '';
    return {
        ok: true,
        value: {
            campaignId, platform, externalCampaignRef, spendDate, spendCents, impressions, clicks, conversions,
            currency: 'USD', actualReferenceId: buildAdActualReferenceId(platform, externalCampaignRef, spendDate), note,
        },
    };
}
/** @description Validate and normalize an approval-gated paid ad budget change proposal. */
function normalizeAdBudgetProposalInput(raw, opts = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ok: false, error: 'invalid_proposal_payload', message: 'Proposal body must be a JSON object.' };
    }
    const b = raw;
    const campaignId = typeof (b.campaignId ?? b.campaign_id) === 'string' ? String(b.campaignId ?? b.campaign_id).trim() : '';
    if (!campaignId)
        return { ok: false, error: 'campaign_id_required', message: 'campaignId is required.' };
    const platform = normalizeAdPlatform(b.platform);
    if (!platform)
        return { ok: false, error: 'invalid_ad_platform', message: `platform must be one of ${exports.AD_PLATFORMS.join(', ')}.` };
    const externalCampaignRef = typeof (b.externalCampaignRef ?? b.external_campaign_ref) === 'string'
        ? String(b.externalCampaignRef ?? b.external_campaign_ref).trim()
        : '';
    if (!EXT_REF_RE.test(externalCampaignRef)) {
        return { ok: false, error: 'invalid_external_ref', message: 'externalCampaignRef must be 1–96 safe identifier characters.' };
    }
    const nowIso = opts.nowIso ?? new Date().toISOString();
    const cycleMonth = normalizeCycleMonth(b.cycleMonth ?? b.cycle_month, nowIso.slice(0, 7));
    if (!cycleMonth)
        return { ok: false, error: 'invalid_cycle_month', message: 'cycleMonth must be YYYY-MM.' };
    const currentDailyCents = parseNonNegCents(b.currentDailyCents ?? b.current_daily_cents, b.currentDailyUsd ?? b.current_daily_usd);
    const proposedDailyCents = parseNonNegCents(b.proposedDailyCents ?? b.proposed_daily_cents, b.proposedDailyUsd ?? b.proposed_daily_usd);
    if (currentDailyCents === null || proposedDailyCents === null) {
        return { ok: false, error: 'invalid_daily_budget', message: 'currentDailyCents/Usd and proposedDailyCents/Usd must be non-negative.' };
    }
    if (currentDailyCents === proposedDailyCents) {
        return { ok: false, error: 'unchanged_daily_budget', message: 'proposedDailyCents must differ from currentDailyCents.' };
    }
    const rationale = typeof b.rationale === 'string' ? b.rationale.trim().slice(0, 500) : '';
    if (!rationale)
        return { ok: false, error: 'rationale_required', message: 'Every ad budget proposal requires a rationale.' };
    const proposedBy = typeof (b.proposedBy ?? b.proposed_by) === 'string' && String(b.proposedBy ?? b.proposed_by).trim()
        ? String(b.proposedBy ?? b.proposed_by).trim().slice(0, 64)
        : 'ads-operator';
    return { ok: true, value: { campaignId, platform, externalCampaignRef, cycleMonth, currentDailyCents, proposedDailyCents, rationale, proposedBy } };
}
/**
 * @description Strict fail-closed gate before applying any paid ad budget change:
 * only an explicitly `approved` proposal with `confirm: true` may emit a write intent.
 */
function evaluateAdBudgetApplyGate(proposal, confirm) {
    const status = typeof proposal?.status === 'string' ? proposal.status : '';
    if (status === 'rejected') {
        return { ok: false, status: 409, error: 'proposal_rejected', message: 'Rejected ad budget proposal cannot be applied.' };
    }
    if (status === 'applied') {
        return { ok: false, status: 409, error: 'proposal_already_applied', message: 'Ad budget proposal has already been applied.' };
    }
    if (status !== 'approved') {
        return { ok: false, status: 409, error: 'proposal_not_approved', message: 'Unapproved ad budget proposal cannot be applied; approve it first.' };
    }
    if (confirm !== true) {
        return { ok: false, status: 428, error: 'confirmation_required', message: 'Applying an approved ad budget change requires confirm: true.' };
    }
    return { ok: true };
}
/** @description Build a deterministic, SHA-256-fingerprinted write-intent receipt for an approved proposal. */
function buildAdWriteIntentReceipt(proposal, opts = {}) {
    const appliedAt = opts.nowIso ?? new Date().toISOString();
    const fromDailyCents = Number(proposal.current_daily_cents);
    const toDailyCents = Number(proposal.proposed_daily_cents);
    const canonical = JSON.stringify({
        proposalId: proposal.proposal_id,
        platform: proposal.platform,
        externalCampaignRef: proposal.external_campaign_ref,
        cycleMonth: proposal.cycle_month,
        fromDailyCents,
        toDailyCents,
    });
    const intentHash = crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
    return {
        mode: 'deterministic_write_intent',
        dryRun: true,
        connectorStatus: 'awaiting_connector_spec',
        intentHash,
        proposalId: proposal.proposal_id,
        platform: proposal.platform,
        externalCampaignRef: proposal.external_campaign_ref,
        cycleMonth: proposal.cycle_month,
        fromDailyCents,
        toDailyCents,
        deltaDailyCents: toDailyCents - fromDailyCents,
        appliedAt,
    };
}
/** @description Summarize exact integer-cent daily ad spend and monthly reallocation cycles per platform. */
function summarizeAdPlatformSpend(spendRows, proposalRows) {
    const byPlat = new Map();
    for (const p of exports.AD_PLATFORMS) {
        byPlat.set(p, {
            platform: p, label: exports.AD_PLATFORM_LABELS[p], spendCents: 0, impressions: 0,
            clicks: 0, conversions: 0, cpcCents: null, cpaCents: null, daysRecorded: 0, appliedProposals: 0,
        });
    }
    for (const r of spendRows) {
        const plat = normalizeAdPlatform(r.platform);
        if (!plat)
            continue;
        const acc = byPlat.get(plat);
        acc.spendCents += Math.max(0, Number(r.spend_cents ?? r.spendCents ?? 0) || 0);
        acc.impressions += Math.max(0, Number(r.impressions ?? 0) || 0);
        acc.clicks += Math.max(0, Number(r.clicks ?? 0) || 0);
        acc.conversions += Math.max(0, Number(r.conversions ?? 0) || 0);
        acc.daysRecorded += 1;
    }
    const cycleSet = new Set();
    let appliedProposals = 0;
    let pendingProposals = 0;
    for (const p of proposalRows) {
        const st = String(p.status || '');
        if (st === 'proposed' || st === 'approved')
            pendingProposals += 1;
        if (st === 'applied') {
            appliedProposals += 1;
            const cm = typeof p.cycle_month === 'string' ? p.cycle_month : (typeof p.cycleMonth === 'string' ? p.cycleMonth : '');
            if (CYCLE_MONTH_RE.test(cm))
                cycleSet.add(cm);
            const plat = normalizeAdPlatform(p.platform);
            if (plat)
                byPlat.get(plat).appliedProposals += 1;
        }
    }
    let spendCents = 0;
    let impressions = 0;
    let clicks = 0;
    let conversions = 0;
    const platforms = exports.AD_PLATFORMS.map((k) => {
        const acc = byPlat.get(k);
        acc.cpcCents = acc.clicks > 0 ? Math.round(acc.spendCents / acc.clicks) : null;
        acc.cpaCents = acc.conversions > 0 ? Math.round(acc.spendCents / acc.conversions) : null;
        spendCents += acc.spendCents;
        impressions += acc.impressions;
        clicks += acc.clicks;
        conversions += acc.conversions;
        return acc;
    });
    return {
        platforms,
        appliedCycles: [...cycleSet].sort(),
        totals: {
            spendCents, impressions, clicks, conversions,
            cpcCents: clicks > 0 ? Math.round(spendCents / clicks) : null,
            cpaCents: conversions > 0 ? Math.round(spendCents / conversions) : null,
            appliedProposals, pendingProposals,
        },
    };
}
