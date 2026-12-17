"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isCareerAdmin = isCareerAdmin;
exports.registerCareerCompanyRoutes = registerCareerCompanyRoutes;
const logger_1 = require("@/shared/logger");
const authz_1 = require("@/shared/middleware/authz");
const career_user_store_1 = require("./career-user-store");
const { sourceHealthByCompany, latestSourceReview, sourceMaintenance, maintenanceBriefing, decisionWaiting, KEEP_TRYING_DAYS } = require('../lib/career-source-health');
const { saveChange, sourceChanges, validTarget, addTarget, NEW_EMPLOYER, REMOVE, RESTORE, KEEP_TRYING } = require('../lib/career-source-requests');
const career_engine_dispatch_1 = require("./career-engine-dispatch");
const career_engine_response_1 = require("./career-engine-response");
const career_surface_routes_1 = require("./career-surface-routes");
const logger = (0, logger_1.createChildLogger)({ module: 'career-company-routes' });
const CAREER_ADMIN_SUBS = new Set((process.env.CAREER_HUNTER_ADMIN_SUBS || '')
    .split(',')
    .map((sub) => sub.trim())
    .filter(Boolean));
/**
 * @description Checks the fail-closed Career Hunter administrator allow-list.
 * @param sub - Authenticated OIDC subject or trusted service subject.
 * @returns True only when the subject is explicitly configured as an administrator.
 */
function isCareerAdmin(sub) {
    return !!sub && CAREER_ADMIN_SUBS.has(sub);
}
/**
 * Denial page for a BROWSER navigation to the admin-only Companies surface. The cockpit loads that
 * route in an iframe, so a JSON body renders as the browser's raw JSON viewer rather than a page.
 * Self-contained and inline on purpose: this is an error page, not a surface. It joins the
 * canonical theme rail (`surface-themes.css` + `surface-theme.js`) and derives every colour from
 * framework tokens, so it follows the cockpit theme instead of flashing dark inside a light one —
 * CSS custom properties do not cross the iframe document boundary, hence the surface must set its
 * own `data-theme` (defaulted here to `midnight` for the no-JS case). It names only the env var an
 * operator sets; it never echoes a configured subject or any other deployment value.
 */
const ADMIN_DENIED_HTML = `<!DOCTYPE html>
<html lang="en" data-theme="midnight">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Companies &mdash; administrator only</title>
<link rel="stylesheet" href="/shared/ui/css/surface-themes.css" />
<script src="/shared/ui/js/surface-theme.js"></script>
<style>
  :root { --bg: var(--bg-primary); --panel: var(--bg-card); --text: var(--text-primary);
          --muted: var(--text-muted); --line: var(--border-color); --accent: var(--accent-primary); }
  html, body { height: 100%; margin: 0; }
  body { display: flex; align-items: center; justify-content: center; padding: 24px;
         font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
         background: var(--bg); color: var(--text); }
  .card { max-width: 32rem; padding: 22px 26px; border: 1px solid var(--line);
          border-radius: 10px; background: var(--panel); }
  h1 { margin: 0 0 10px; font-size: 1.1rem; font-weight: 600; color: var(--text); }
  p { margin: 0 0 10px; line-height: 1.55; color: var(--muted); }
  p.last { margin-bottom: 0; }
  code { padding: 2px 6px; border-radius: 4px; border: 1px solid var(--line);
         background: var(--bg-tertiary); color: var(--accent); font-size: 0.92em; }
</style>
</head>
<body>
<main class="card">
  <h1>Companies is administrator only</h1>
  <p>The shared company list is open only to job source administrators, and this account is
     not one of them on this installation.</p>
  <p class="last">To get access, ask the person who runs this installation to make your account a
     job source administrator.</p>
</main>
</body>
</html>
`;
/**
 * @description Records an administrator denial so an unset allow-list is observable in the logs.
 * "No administrators are configured on this deployment" and "this caller is not an administrator"
 * are the same 403 to the caller but completely different operator actions, and an empty allow-list
 * previously required inspecting the running container to detect. Logs the configured administrator
 * COUNT only — never a subject, configured or otherwise.
 * @param req - Denied request, used for the requested path.
 * @param authenticated - Whether the request carried an authenticated subject at all.
 * @returns Nothing.
 */
function logAdminDenial(req, authenticated) {
    // req.path, not originalUrl: on a denial the query string is unbounded caller-controlled
    // input (seturl carries a full URL) and does not belong in an authorization-failure log line.
    const detail = { path: req.path, authenticated, adminsConfigured: CAREER_ADMIN_SUBS.size };
    if (CAREER_ADMIN_SUBS.size === 0) {
        logger.warn(detail, 'career admin route denied: NO administrators are configured for this application '
            + '(CAREER_HUNTER_ADMIN_SUBS is empty in its environment)');
        return;
    }
    logger.warn(detail, 'career admin route denied: caller is not a configured administrator');
}
const requireCareerAdmin = (req, res, next) => {
    const sub = (0, career_user_store_1.callerSub)(req);
    if ((0, authz_1.isOperator)(req) || isCareerAdmin(sub)) {
        next();
        return;
    }
    logAdminDenial(req, !!sub);
    // 403 either way — this is a real authorization boundary, only the representation is negotiated.
    // Never cached: once an operator configures the allow-list, a reload must re-evaluate the gate.
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.status(403);
    // Accept order matters: fetch()'s default `*/*` resolves to the FIRST entry ('json'), so the data
    // routes keep their JSON body and only a genuine document navigation (the cockpit's Companies
    // iframe, or an address-bar hit) gets the page. One negotiated gate covers every route this file
    // guards, including any surface route added behind it later.
    if (req.accepts(['json', 'html']) === 'html') {
        res.type('html').send(ADMIN_DENIED_HTML);
        return;
    }
    res.json({ error: 'admin only' });
};
/** The native kernel binds the shared corpus read-only into every request; only its nightly pull writes it. */
function canChangeSources() {
    return process.env.OSHAL_EGRESS !== 'kernel';
}
function listCompanies(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    const db = userSub && (0, career_user_store_1.openCorpusDb)();
    if (!db) {
        res.json({ companies: [] });
        return;
    }
    try {
        const companies = db.prepare(`SELECT c.id, c.name, c.ats_type, c.ats_token, c.careers_url, c.discover_status, c.source_lists,
              (SELECT COUNT(*) FROM corpus.postings_corpus p WHERE p.company_id=c.id AND p.active=1) AS active_jobs
         FROM corpus.companies c
        ORDER BY active_jobs DESC, c.name`).all();
        const health = sourceHealthByCompany(db);
        res.json({ companies: companies.map((company) => ({ ...company,
            pull_health: health.states.get(company.id) ?? { status: 'unavailable', reason: 'not_recorded_yet' },
        })), sourceHealth: { available: health.available, reason: health.reason }, sourceReview: latestSourceReview(db),
            sourceMaintenance: sourceMaintenance(db),
            sourceChangeMode: canChangeSources() ? 'now' : 'next-pull', sourceChanges: sourceChanges(db, (0, career_user_store_1.userPaths)(userSub).userDir) });
    }
    catch (err) {
        logger.error({ err, userSub }, 'company list failed');
        res.status(500).json({ error: 'read failed' });
    }
    finally {
        db.close();
    }
}
/** The change waits in the caller's store; the kernel hands it on only if this admission holds the permission. */
function queueSourceChange(req, res, userSub) {
    const companyId = parseInt(String(req.query.companyId ?? ''), 10);
    const target = validTarget(req.query.board ?? req.query.url);
    if (!companyId || companyId < 1 || !target) {
        res.status(400).json({ ok: false, error: 'A company and a job board link are required.' });
        return;
    }
    if (!corpusListsCompany(companyId)) {
        res.status(404).json({ ok: false, error: 'That company is no longer listed.' });
        return;
    }
    const request = saveChange((0, career_user_store_1.userPaths)(userSub).userDir, companyId, target);
    res.status(202).json({ ok: true, queued: true, request: { ...request, state: 'waiting', detail: {} },
        message: 'Saved. The next nightly pull applies this and reads its jobs.' });
}
/** Whether the published corpus lists this company. */
function corpusListsCompany(companyId) {
    const db = (0, career_user_store_1.openCorpusDb)();
    if (!db)
        return false;
    try {
        return !!db.prepare('SELECT 1 FROM corpus.companies WHERE id=?').get(companyId);
    }
    finally {
        db.close();
    }
}
/** The employer the published corpus lists under this id, or null. */
function corpusCompany(companyId) {
    const db = (0, career_user_store_1.openCorpusDb)();
    if (!db)
        return null;
    try {
        return db.prepare('SELECT id, name, discover_status FROM corpus.companies WHERE id=?').get(companyId) ?? null;
    }
    finally {
        db.close();
    }
}
/** An employer already listed under this name, letter case aside. The pull also matches suffixes such as "Inc.". */
function corpusEmployerNamed(name) {
    const db = (0, career_user_store_1.openCorpusDb)();
    if (!db)
        return null;
    try {
        return db.prepare('SELECT id, name, discover_status FROM corpus.companies WHERE lower(name)=lower(?)').get(name) ?? null;
    }
    finally {
        db.close();
    }
}
/** What to queue for Add: the target under the placeholder id, or an answer that refuses it. */
function addRequest(req) {
    const added = addTarget(req.query.name, req.query.url);
    if (!added)
        return { status: 400, error: 'An employer name (2 to 120 characters) and its careers page or job board link (http or https) are required.' };
    const listed = corpusEmployerNamed(added.name);
    if (listed && listed.discover_status !== 'removed')
        return { status: 409, error: `${listed.name} is already listed.`, companyId: listed.id };
    return { companyId: NEW_EMPLOYER, target: added.target, message: `Saved. The next nightly pull adds ${added.name} and reads its jobs.` };
}
/** Whether source maintenance has a decision waiting for a person on this employer. */
function corpusDecisionWaiting(companyId) {
    const db = (0, career_user_store_1.openCorpusDb)();
    if (!db)
        return false;
    try {
        return decisionWaiting(db, companyId);
    }
    finally {
        db.close();
    }
}
/** What to queue for Keep trying, or an answer that refuses it: the employer must be listed and have a decision waiting. */
function keepRequest(companyId, listed) {
    if (listed.discover_status === 'removed')
        return { status: 409, error: `${listed.name} is removed.` };
    if (!corpusDecisionWaiting(companyId))
        return { status: 409, error: `${listed.name} has no decision waiting.` };
    return { companyId, target: KEEP_TRYING,
        message: `Saved. From the next nightly pull, Career keeps trying ${listed.name} and does not ask about it again for ${KEEP_TRYING_DAYS} days.` };
}
/** What to queue for Remove, Put back or Keep trying on a listed employer, or an answer that refuses it. */
function employerRequest(req, kind) {
    const companyId = parseInt(String(req.query.companyId ?? ''), 10);
    if (!companyId || companyId < 1)
        return { status: 400, error: 'A company is required.' };
    const listed = corpusCompany(companyId);
    if (!listed)
        return { status: 404, error: 'That company is no longer listed.' };
    if (kind === 'keep')
        return keepRequest(companyId, listed);
    const removed = listed.discover_status === 'removed';
    if (kind === 'remove' && removed)
        return { status: 409, error: `${listed.name} is already removed.` };
    if (kind === 'restore' && !removed)
        return { status: 409, error: `${listed.name} is not removed.` };
    return kind === 'remove'
        ? { companyId, target: REMOVE, message: `Saved. The next nightly pull closes the jobs of ${listed.name} and stops reading it.` }
        : { companyId, target: RESTORE, message: `Saved. The next nightly pull lists ${listed.name} again and reads its jobs.` };
}
/**
 * @description Add, Remove, Put back or Keep trying an employer. The change waits in the caller's store for the next nightly
 * pull, which is the only writer of the shared corpus; the kernel hands it on only for an admission holding `career.administer`.
 * @param kind - 'add', 'remove', 'restore' or 'keep'.
 * @returns The route handler.
 */
function employerChange(kind) {
    return (req, res) => {
        const userSub = (0, career_user_store_1.callerSub)(req);
        if (!userSub) {
            res.status(401).json({ error: 'unauthorized' });
            return;
        }
        if (canChangeSources()) {
            res.status(409).json({ ok: false, error: `${kind === 'keep' ? 'Keeping a source' : 'Adding and removing employers'} is applied by the nightly pull, which this installation does not run.` });
            return;
        }
        const plan = kind === 'add' ? addRequest(req) : employerRequest(req, kind);
        if (plan.status) {
            logger.info({ kind, status: plan.status }, 'employer change refused');
            res.status(plan.status).json({ ok: false, error: plan.error, companyId: plan.companyId });
            return;
        }
        const request = saveChange((0, career_user_store_1.userPaths)(userSub).userDir, plan.companyId, plan.target);
        logger.info({ kind, companyId: plan.companyId, changeId: request.id }, 'employer change saved for the next pull');
        res.status(202).json({ ok: true, queued: true, request: { ...request, state: 'waiting', detail: {} }, message: plan.message });
    };
}
/**
 * @description Answers the daily briefing job: what last night's source maintenance left for a person, as the short
 * items the kernel's schedule report takes. Nothing to tell is an empty list, which publishes no briefing.
 * @param req - The scheduled call, admitted as an administrator.
 * @param res - Answers `{ report: [...] }`.
 * @returns Nothing.
 */
function maintenanceReport(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    const db = userSub && (0, career_user_store_1.openCorpusDb)();
    if (!db) {
        res.json({ report: [] });
        return;
    }
    try {
        const report = maintenanceBriefing(db);
        logger.info({ items: report.length }, 'source maintenance briefing answered');
        res.json({ report });
    }
    catch (err) {
        logger.error({ err, userSub }, 'source maintenance briefing failed');
        res.status(500).json({ error: 'read failed' });
    }
    finally {
        db.close();
    }
}
async function setCompanyUrl(ctx, req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    if (!canChangeSources()) {
        queueSourceChange(req, res, userSub);
        return;
    }
    const companyId = parseInt(String(req.query.companyId ?? ''), 10);
    const url = String(req.query.url ?? '').trim();
    if (!companyId || !url) {
        res.status(400).json({ error: 'companyId and url required' });
        return;
    }
    const result = await (0, career_engine_dispatch_1.runCareerCliAwait)(ctx.pool, userSub, ['seturl', '--company-id', String(companyId), '--url', url]);
    if (result.limitReason) {
        (0, career_engine_response_1.rejectEngineStart)(res, { started: false, limitReason: result.limitReason }, 'company refresh');
        return;
    }
    let parsed = null;
    try {
        parsed = JSON.parse((result.out || '').trim().split('\n').pop() || '{}');
    }
    catch (err) {
        logger.warn({ err, companyId }, 'company refresh returned non-JSON output');
    }
    res.json({
        ok: result.ok,
        result: parsed,
        error: result.ok ? undefined : (result.err || '').slice(-300),
    });
}
/**
 * @description Registers the administrator-only shared-company routes.
 * @param router - Authenticated Career Hunter router.
 * @param ctx - Kernel context used to run the brokered company refresh command.
 * @returns Nothing.
 */
function registerCareerCompanyRoutes(router, ctx) {
    router.get('/companies-admin', requireCareerAdmin, (0, career_surface_routes_1.createCareerToolFileHandler)('career-companies.html'));
    router.get('/companies-admin/list', requireCareerAdmin, listCompanies);
    router.post('/companies-admin/seturl', requireCareerAdmin, (req, res) => {
        void setCompanyUrl(ctx, req, res);
    });
    router.post('/companies-admin/add', requireCareerAdmin, employerChange('add'));
    router.post('/companies-admin/remove', requireCareerAdmin, employerChange('remove'));
    router.post('/companies-admin/restore', requireCareerAdmin, employerChange('restore'));
    router.post('/companies-admin/keep', requireCareerAdmin, employerChange('keep'));
    router.post('/companies-admin/maintenance-report', requireCareerAdmin, maintenanceReport);
}
//# sourceMappingURL=career-company-routes.js.map
