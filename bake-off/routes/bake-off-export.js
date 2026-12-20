"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VALID_EXPORT_FORMATS = exports.VALID_LANE_SCOPES = exports.CALLER_OVERRIDE_HEADERS = void 0;
exports.findCallerOverrideHeader = findCallerOverrideHeader;
exports.validateStrictQuery = validateStrictQuery;
exports.scrubBakeOffText = scrubBakeOffText;
exports.textCsvCell = textCsvCell;
exports.filterJobs = filterJobs;
exports.summarizeJobsPortfolio = summarizeJobsPortfolio;
exports.sanitizeExportJob = sanitizeExportJob;
exports.jobsToCsv = jobsToCsv;
exports.jobsToMarkdown = jobsToMarkdown;
exports.reportToCsv = reportToCsv;
exports.reportToMarkdown = reportToMarkdown;
const FORMULA_PREFIX_RE = /^[\u0000-\u0020\u00a0\u200b-\u200d\ufeff]*[=+\-@]|^[\t\r]/;
const BEARER_SECRET_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const KV_SECRET_RE = /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|authorization)\s*([:=])\s*([^\s,;]+)/gi;
exports.CALLER_OVERRIDE_HEADERS = [
    'x-oshal-owner', 'x-owner', 'x-owner-sub', 'x-user-sub', 'x-caller-sub',
    'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user', 'x-tenant-owner', 'x-user-id',
];
exports.VALID_LANE_SCOPES = new Set(['all', 'custom', 'default']);
exports.VALID_EXPORT_FORMATS = new Set(['csv', 'json', 'md']);
function findCallerOverrideHeader(headers) {
    const src = (headers && typeof headers === 'object') ? headers : {};
    for (const [rawKey, rawVal] of Object.entries(src)) {
        const key = rawKey.toLowerCase();
        if (!exports.CALLER_OVERRIDE_HEADERS.includes(key))
            continue;
        const val = Array.isArray(rawVal) ? rawVal.join('') : String(rawVal ?? '');
        if (val.trim().length > 0)
            return key;
    }
    return null;
}
function validateStrictQuery(rawQuery, allowedKeys, enums = {}) {
    const allowed = new Set(allowedKeys);
    const src = (rawQuery && typeof rawQuery === 'object') ? rawQuery : {};
    const values = {};
    for (const [key, raw] of Object.entries(src)) {
        if (!allowed.has(key))
            return { ok: false, detail: `unsupported query parameter: ${key}` };
        if (Array.isArray(raw) || (raw !== null && raw !== undefined && typeof raw === 'object')) {
            return { ok: false, detail: `query parameter ${key} must be a single scalar string` };
        }
        const text = String(raw ?? '').trim();
        if (text.length > 200)
            return { ok: false, detail: `query parameter ${key} exceeds maximum length` };
        const enumSet = enums[key];
        if (text && enumSet && !enumSet.has(text.toLowerCase())) {
            return { ok: false, detail: `invalid value for ${key}` };
        }
        if (text)
            values[key] = text;
    }
    return { ok: true, values };
}
function scrubBakeOffText(value) {
    return String(value ?? '')
        .replace(BEARER_SECRET_RE, 'Bearer [redacted]')
        .replace(KV_SECRET_RE, '$1$2[redacted]');
}
/**
 * @description Format a text value for RFC-4180 CSV with spreadsheet formula-injection neutralization.
 * @param value - Text cell value.
 * @returns Escaped CSV cell string.
 */
function textCsvCell(value) {
    const raw = value === null || value === undefined ? '' : scrubBakeOffText(value);
    const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function numCsvCell(value, digits) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toFixed(digits) : '';
}
function mdCell(value) {
    return scrubBakeOffText(value).replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|').trim();
}
/**
 * @description Filter caller-owned bake-off jobs by optional name substring and lane scope.
 * @param jobs - Caller's saved bake-off jobs.
 * @param query - Optional search query string.
 * @param laneScope - Optional lane scope ('all' | 'custom' | 'default').
 * @returns Matching jobs preserving original order.
 */
function filterJobs(jobs, query, laneScope = 'all') {
    const needle = String(query || '').trim().toLowerCase();
    const scope = String(laneScope || 'all').trim().toLowerCase();
    const list = Array.isArray(jobs) ? jobs : [];
    return list.filter((j) => {
        const hasCustom = Array.isArray(j.laneAgentIds) && j.laneAgentIds.length > 0;
        if (scope === 'custom' && !hasCustom)
            return false;
        if (scope === 'default' && hasCustom)
            return false;
        if (!needle)
            return true;
        return `${j.name || ''} ${j.id || ''}`.toLowerCase().includes(needle);
    });
}
/**
 * @description Summarize an owner's saved bake-off jobs portfolio.
 * @param jobs - Caller's saved bake-off jobs.
 * @returns Aggregate counts, mean quality bar, and monthly volume sum.
 */
function summarizeJobsPortfolio(jobs) {
    const list = Array.isArray(jobs) ? jobs : [];
    if (!list.length) {
        return { totalJobs: 0, avgQualityBar: null, totalMonthlyVolume: 0, customLaneJobs: 0, rubricCriteriaTotal: 0 };
    }
    let barSum = 0;
    let volumeSum = 0;
    let customLaneJobs = 0;
    let rubricCriteriaTotal = 0;
    for (const job of list) {
        barSum += Number(job.qualityBar) || 0;
        volumeSum += Number(job.monthlyVolume) || 0;
        if (Array.isArray(job.laneAgentIds) && job.laneAgentIds.length > 0)
            customLaneJobs += 1;
        rubricCriteriaTotal += Array.isArray(job.rubric) ? job.rubric.length : 0;
    }
    return {
        totalJobs: list.length,
        avgQualityBar: Number((barSum / list.length).toFixed(1)),
        totalMonthlyVolume: Math.round(volumeSum),
        customLaneJobs,
        rubricCriteriaTotal,
    };
}
function sanitizeExportJob(j) {
    return {
        id: j.id,
        name: scrubBakeOffText(j.name),
        qualityBar: j.qualityBar,
        monthlyVolume: j.monthlyVolume,
        laneAgentIds: Array.isArray(j.laneAgentIds) ? j.laneAgentIds : [],
        rubric: Array.isArray(j.rubric) ? j.rubric.map(scrubBakeOffText) : [],
        createdAt: j.createdAt,
        updatedAt: j.updatedAt,
    };
}
/**
 * @description Render caller-owned jobs as credential-free RFC-4180 CSV with formula neutralization.
 * @param jobs - Filtered jobs list.
 * @returns UTF-8 CSV payload.
 */
function jobsToCsv(jobs) {
    const header = [
        'job_id', 'name', 'quality_bar', 'monthly_volume',
        'custom_lane_count', 'rubric_criteria_count', 'created_at', 'updated_at',
    ];
    const lines = [header.join(',')];
    for (const j of jobs) {
        lines.push([
            textCsvCell(j.id),
            textCsvCell(j.name),
            numCsvCell(j.qualityBar, 1),
            numCsvCell(j.monthlyVolume, 0),
            String(Array.isArray(j.laneAgentIds) ? j.laneAgentIds.length : 0),
            String(Array.isArray(j.rubric) ? j.rubric.length : 0),
            textCsvCell(j.createdAt || ''),
            textCsvCell(j.updatedAt || ''),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/**
 * @description Render caller-owned saved jobs as a credential-free Markdown brief.
 * @param jobs - Filtered jobs list.
 * @returns UTF-8 Markdown payload.
 */
function jobsToMarkdown(jobs) {
    const summary = summarizeJobsPortfolio(jobs);
    const lines = [
        '# AI Bake-Off Saved Jobs Brief',
        '',
        `- **Saved Jobs:** ${summary.totalJobs}`,
        `- **Average Quality Bar:** ${summary.avgQualityBar !== null ? `${summary.avgQualityBar}/100` : 'N/A'}`,
        `- **Monthly Volume:** ${summary.totalMonthlyVolume} runs/mo`,
        `- **Custom Lane Scope Jobs:** ${summary.customLaneJobs}`,
        '',
        '| Job ID | Name | Quality Bar | Monthly Volume | Lane Scope | Rubric Criteria |',
        '| --- | --- | --- | --- | --- | --- |',
        ...(jobs.length
            ? jobs.map((j) => {
                const customCount = Array.isArray(j.laneAgentIds) ? j.laneAgentIds.length : 0;
                const rubricCount = Array.isArray(j.rubric) ? j.rubric.length : 0;
                return `| ${mdCell(j.id)} | ${mdCell(j.name)} | ${numCsvCell(j.qualityBar, 1)} | ${numCsvCell(j.monthlyVolume, 0)} | ${customCount ? `custom (${customCount})` : 'all'} | ${rubricCount} |`;
            })
            : ['| _none_ | No saved jobs match the active filter | - | 0 | - | 0 |']),
        '',
    ];
    return lines.join('\n');
}
/**
 * @description Render one computed bake-off report as formula-safe RFC-4180 CSV.
 * @param job - Owner's job metadata.
 * @param run - Run metadata.
 * @param report - Computed report from buildReport.
 * @param stale - Whether the job spec changed after the run started.
 * @returns UTF-8 CSV payload.
 */
function reportToCsv(job, run, report, stale) {
    const header = [
        'job_id', 'job_name', 'run_id', 'run_status', 'stale',
        'lane_bot', 'harness', 'provider', 'model', 'ok', 'qualified', 'recommended', 'rejection_reason',
        'score', 'cost_usd', 'cost_known', 'total_tokens', 'duration_ms', 'judge_mode',
        'per_run_saving_usd', 'monthly_saving_usd', 'blocked_reason',
    ];
    const lines = [header.join(',')];
    const rec = report.recommendation;
    const winnerKey = rec.winner ? rec.winner.laneKey : null;
    const ordered = [
        ...report.qualifying.map((lane) => ({ lane, qualified: true, reason: '' })),
        ...report.rejected.map((lane) => ({ lane, qualified: false, reason: lane.reason || '' })),
    ];
    for (const entry of ordered) {
        const l = entry.lane;
        const isWinner = winnerKey !== null && l.laneKey === winnerKey;
        lines.push([
            textCsvCell(job.id), textCsvCell(job.name), textCsvCell(run.id), textCsvCell(run.status), stale ? 'true' : 'false',
            textCsvCell(l.bot), textCsvCell(l.harness), textCsvCell(l.provider), textCsvCell(l.model || ''),
            l.ok ? 'true' : 'false', entry.qualified ? 'true' : 'false', isWinner ? 'true' : 'false', textCsvCell(entry.reason),
            l.ok ? numCsvCell(l.score, 2) : '', l.costKnown ? numCsvCell(l.costUsd, 6) : '', l.costKnown ? 'true' : 'false',
            numCsvCell(l.totalTokens, 0), numCsvCell(l.durationMs, 0), textCsvCell(l.judgeMode || ''),
            isWinner && rec.perRunSavingUsd !== null ? numCsvCell(rec.perRunSavingUsd, 6) : '',
            isWinner && rec.monthlySavingUsd !== null ? numCsvCell(rec.monthlySavingUsd, 2) : '',
            textCsvCell(rec.blocked || ''),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/**
 * @description Render one computed bake-off report as a credential-free Markdown brief.
 * @param job - Owner's job metadata.
 * @param run - Run metadata.
 * @param report - Computed report from buildReport.
 * @param stale - Whether the job spec changed after the run started.
 * @returns UTF-8 Markdown payload.
 */
function reportToMarkdown(job, run, report, stale) {
    const rec = report.recommendation;
    const winnerKey = rec.winner ? rec.winner.laneKey : null;
    const ordered = [
        ...report.qualifying.map((lane) => ({ lane, status: lane.laneKey === winnerKey ? 'recommended' : 'qualified' })),
        ...report.rejected.map((lane) => ({ lane, status: lane.reason || 'rejected' })),
    ];
    const verdictLine = rec.blocked
        ? `Blocked — ${mdCell(rec.blocked)}`
        : rec.winner
            ? `${mdCell(rec.winner.bot)} (${mdCell(rec.winner.harness)}/${mdCell(rec.winner.provider)}) — saves $${numCsvCell(rec.monthlySavingUsd, 2)}/mo`
            : 'No winner';
    const lines = [
        `# AI Bake-Off Report — ${mdCell(job.name)}`,
        '',
        `- **Run:** ${mdCell(run.id)} (${mdCell(run.status)}${stale ? ', stale' : ''})`,
        `- **Quality Bar:** ${numCsvCell(job.qualityBar, 1)}/100 · **Volume:** ${numCsvCell(job.monthlyVolume, 0)} runs/mo`,
        `- **Recommendation:** ${verdictLine}`,
        '',
        '| Lane | Harness / Provider | Model | Score | Cost/Run | Status |',
        '| --- | --- | --- | --- | --- | --- |',
        ...(ordered.length
            ? ordered.map(({ lane, status }) => `| ${mdCell(lane.bot)} | ${mdCell(lane.harness)}/${mdCell(lane.provider)} | ${mdCell(lane.model || '-')} | ${lane.ok ? numCsvCell(lane.score, 2) : '-'} | ${lane.costKnown ? `$${numCsvCell(lane.costUsd, 6)}` : 'unknown'} | ${mdCell(status)} |`)
            : ['| _none_ | - | - | - | - | No lanes recorded |']),
        '',
    ];
    return lines.join('\n');
}
