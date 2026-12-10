"use strict";
/**
 * CHANGE LOG
 * 55 | maintainer@emeraldcoastsystemsgroup.com | 1.82.5: add `POST /jobs/status-batch` (`lib/career-status-batch.js`, up to 2,000 personal-row status/save/pin updates in one SQLite `BEGIN IMMEDIATE` transaction), support `exclude` query IDs on `GET /jobs` (up to 2,000 postings excluded prior to page slicing), and raise `POST /history/archive` batch slice from 500 to 2,000.
 * 54 | maintainer@emeraldcoastsystemsgroup.com | 1.82.4: decorate `status=queue` (Prepared) rows with `failedCaptcha: Boolean(failedInfo?.captchaBlocked)` alongside `failedApply`, `failedReason`, `failedNext`, and `failedAt`.
 * 53 | maintainer@emeraldcoastsystemsgroup.com | 1.82.3: serve standalone `kind=addendum` (`Project_Addendum` PDF/DOCX/RTF/HTML preview) on `GET /resume` and expose `has_addendum` on `GET /jobs/:id` when `career_db.json` or `profile_snapshot` has a non-empty `project_ledger`.
 * 52 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: join 100% of non-submitted Failed postings (`failedItemsByPosting`) into `status=queue` (Prepared) and `getJobStats.queued` regardless of 60-day posting age, decorating each Prepared row with `failedApply`, `failedReason`, `failedNext`, and `failedAt`.
 * 51 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: auto-reconcile held submission confirmations (`kind === 'acknowledged'`) on `GET /jobs/updates` so confirmed submissions never prompt for manual review on Home.
 * 50 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: enforce mutually exclusive Saved (`savedStageIds`) and Prepared (`queue` with generated résumé, including Failed items decorated with `failedApply`), persist pasted `jobDescription` to `job-context/<id>.json` before starting or queueing async generation (`asyncQueue: true`), support `useSavedTailoring: true`, and create/update `career_hunter_applications` + archive submitted packet artifacts on manual `status='applied'`.
 * 49 | maintainer@emeraldcoastsystemsgroup.com | 1.81.5: accept `pinned` boolean mutations on `POST /jobs/:id/status` and pass `boardState.pinnedIds(state)` into `fetchBoardPage()` so pinned jobs lead every stage list across pagination until unpinned.
 * 48 | maintainer@emeraldcoastsystemsgroup.com | 1.81.3: attach resume_generated_at on GET /jobs/:id, serve today's submission date on unsubmitted cover-letter previews and downloads via career-cover-letter.js without invoking any LLM, and persist today's cover-letter date when marking an unsubmitted job applied.
 * 47 | maintainer@emeraldcoastsystemsgroup.com | Enforce 60-day archive exclusion in stats/counts and POST /jobs/:id/generate (startGeneration), expose archived_by_age on GET /jobs/:id, and attach prepared_at/cover_date/cover_stale_day and posted_age_label on GET /jobs and GET /jobs/:id.
 * 46 | maintainer@emeraldcoastsystemsgroup.com | Serve and resolve the original owner's stored mail review candidates.
 * 45 | maintainer@emeraldcoastsystemsgroup.com | Serve the Job market progress counts without computing the actionable-match count when the caller requests only progress.
 * 40 | maintainer@emeraldcoastsystemsgroup.com | 1.68.19: route draft.acceptCurrent through career-application-draft.acceptCurrent() on POST /jobs/:id/status so a user with saved documents and no missing required roles can review them directly without forced regeneration.
 * 41 | maintainer@emeraldcoastsystemsgroup.com | 1.68.20: extend GET /resume and GET /resume/:id to serve matched executive DOCX/RTF/PDF artifacts with optional template family selection via lib/career-docx-export.js, and expose GET /resume/template for zero-PII reusable DOCX/DOTX/RTF templates under the existing career.read binding.
 * 42 | maintainer@emeraldcoastsystemsgroup.com | 1.68.25 (store gate, 2026-11-19: tests/career-letter-truth-route.test.mjs failed once with "Cannot read properties of null (reading 'needsReview')"): GET /jobs/:id reads the saved job state (the preparation receipt) once, BEFORE the job's row, and answers `board` and `application` from that one read. It read the row first and the receipt last, so a read the engine finished during answered a completed receipt over a row from before the documents were saved: no cover letter, no claims check, needsGeneration true. Prepare application stops waiting on that answer (tools/career-job-actions.js poll) and showed step 1 again after a preparation that had worked. The engine saves the documents and the row first and the completed receipt last, so a receipt read first always has its documents. GET /jobs already read in this order. Guard: tests/career-ready-with-documents.test.mjs.
 * 43 | maintainer@emeraldcoastsystemsgroup.com | 1.72.0: GET /resume?id=<job>&kind=parse&format=docx serves the job's parse résumé (the Send step's Résumé for upload forms): the packet's own Resume_Parse.docx, else rendered from its application.json by docx_resume.py, Word only (400 otherwise), from the signed-in person's own packet.
 * 44 | maintainer@emeraldcoastsystemsgroup.com | Generate again (lane CAREER-REGEN, 2026-11-21: "200 applications by Monday", and his open applications were made before this week's fixes): POST /jobs/:id/generate's work is generateFor(), and startGeneration() runs exactly it for one job of the caller's and answers {status, body}, so Generate again (lib/career-regenerate-routes.js, mounted here) starts each queued job's documents through the same draft writer and engine start as the job page's Generate, never a path of its own. careerRunInFlight() says whether a Career run of the caller's holds their store (the kernel's in-flight runs on the native kernel, else the runner's own user-store lease), so the queue never starts a second. The route's answers are unchanged. Guard: tests/career-regenerate-route.test.mjs.
 * 39 | maintainer@emeraldcoastsystemsgroup.com | 1.68.6 (Roger, 2026-11-16: "the popup says that there is no information about the job", Torch Technologies on My jobs): POST /jobs/:id/details (lib/career-job-details.js) reads a job's missing description through the kernel's egress at the address the engine's readers use and keeps it as the person's copy; GET /jobs/:id?details=read reads it for that one view when the job has none, for the sheet while Career is preparing the person's applications and cannot keep it (a read keeps nothing), and says why in details_read when it cannot. A plain GET /jobs/:id reads nothing, as before. Guard: tests/career-job-details.test.mjs.
 * 38 | maintainer@emeraldcoastsystemsgroup.com | 1.68.1 (Roger, 2026-11-16: "it fully generated my resume without asking me about adding in my optional addendum"): POST /jobs/:id/generate hands experienceChosen (true only when Prepare application or bulk Prepare sends it, after the person saw the Other experience boxes) to the draft writer, which keeps the choice on the job's tailoring and as the person's last choice. Nothing else in the route changed. Guard: tests/career-prepare-other-experience-route.test.mjs.
 * 37 | maintainer@emeraldcoastsystemsgroup.com | 1.67.4 (Roger, 2026-11-16: "the job location doesnt transfer to the my jobs page and i cant look at jobs near me"): GET /jobs answers `home` (the person's saved Matching area as the page shows it: known, label, radiusMiles, line, settingsUrl) and refuses a distance filter or sort it cannot honour with 400 and the closed code (home_location_required, invalid_within, places_unavailable) plus `home`; GET /jobs/:id carries the same place fields as every card (location, workplaceType, lat, lon, distanceMiles). An unreadable Matching area gives a job detail without distance, never a failed read.
 * 36 | maintainer@emeraldcoastsystemsgroup.com | 1.67.0: Attach owner-scoped companySentCount and tracked-application age fields (asOfDate, daysSinceSent, daysSinceApplied, ageDays, olderThan30Days) on GET /jobs and GET /jobs/:id.
 * 35 | maintainer@emeraldcoastsystemsgroup.com | 1.66.1 (Lane VER15 on the test server, 2026-11-15: the Concierge, asked to draft a job the nightly pass had not marked, said "The draft stopped … the job details are unavailable" and never where to paste them): GET /jobs/:id carries details_needed, the words "… paste it in Prepare application, step 1 · Tailor." (lib/career-pasted-details.js notice), when the job has no description and the nightly pass marked it or its last preparation stopped for missing details (job_details_unavailable or job_context_unavailable). career_job is what the Concierge and Jarvis read after career_draft, so their reply carries the words; the application page decides the same. The generate route, its refusal and when the engine tries the employer page are unchanged. Guard: tests/career-paste-details-unmarked.test.mjs.
 * 34 | maintainer@emeraldcoastsystemsgroup.com | 1.66.0 (Roger, 2026-11-15: "make the user get the position details and paste them before generating the resume"): POST /jobs/:id/generate takes jobDescription, the description the person pasted from the posting (200 to 20,000 characters, lib/career-pasted-details.js), and hands it to the engine as CH_JOB_DESCRIPTION; it is never logged. A job the nightly pass marked "details needed" that still has no description is refused before the engine starts (409 job_details_needed) with words that say to paste it in Prepare application, step 1 · Tailor; the page, the Concierge and Jarvis's career_draft all start preparation here.
 * 33 | maintainer@emeraldcoastsystemsgroup.com | Persist removal as one relationship tombstone and derive saved membership from that status without rewriting board receipts.
 * 32 | maintainer@emeraldcoastsystemsgroup.com | Apply default-off owner preparation choices in the real save writer and accept exact-document review without marking submission.
 * 28 | maintainer@emeraldcoastsystemsgroup.com | Forward optional 7d/30d/90d period window query (?days=) to readAnalytics on GET /analytics.
 * 27 | maintainer@emeraldcoastsystemsgroup.com | Correct only an explicit mistaken manual submission mark through the original-owner write lease, retaining audit history and refusing actual submission evidence.
 * 26 | maintainer@emeraldcoastsystemsgroup.com | Read and revise owner-private additional experience, validate exact per-application selections, and pass explicit saved priorities to board pagination.
 * 25 | maintainer@emeraldcoastsystemsgroup.com | Persist reversible original-owner Not interested feedback through the existing status permission and apply it before feed pagination.
 * 23 | maintainer@emeraldcoastsystemsgroup.com | Return original-owner assessment date/model evidence on job polling and mark retired derived ranks null.
 * 24 | maintainer@emeraldcoastsystemsgroup.com | Normalize the read-only job's remote display with the same workplace evidence used by board and public filters.
 * 22 | maintainer@emeraldcoastsystemsgroup.com | Serve full exact private employer context with job details against the read-only corpus.
 * 21 | maintainer@emeraldcoastsystemsgroup.com | Reconcile exact native submission evidence under the existing original-person mailbox schedule before checking employer updates.
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | Extracted caller-scoped board reads, analytics, status updates, packet serving, and generation routes.
 * 2 | maintainer@emeraldcoastsystemsgroup.com   | Resolve PDF and HTML packet files through symlink-safe lexical and realpath containment checks.
 * 3 | maintainer@emeraldcoastsystemsgroup.com   | Mark interactive applied changes as manual assertions and expose application provenance without implying worker verification.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Upgrade unverified history to a manual assertion while retaining stronger worker or confirmation evidence on repeated applied marks.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Record every board-side applied assertion as a durable Apply V2 manual_mark before changing the SQLite projection.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | DELETE /jobs/:id/packet (1.26.0): discard the caller's own generated packet through the engine's `packet-remove` in the leased child that owns the store (the packet folder under the caller's applications directory and the caller's own per-posting row, returned to unworked). 404 when the caller has no packet for the posting, 409 once the posting is applied or later (its packet is the application record). Until now a packet could be regenerated but never discarded.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Expose native summary counters from actual applied and interview status buckets.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | The Insights BY STATE label for a posting with no state showed a twice-encoded em dash (its UTF-8 bytes saved again as Latin-1 text). The SQL now names the em dash as an ASCII escape, so the label is "(remote/—)" whatever the file encoding. Guard: tests/career-insights-state-label.test.mjs.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | GET /analytics reads through career-insights.ts (covering indexes, one pass of the caller's scores); live 2026-10-12 the five corpus-row aggregates stalled past the kernel's 10 s frame deadline on a cold page cache (503, Insights all zeros). A corpus without the Insights index answers 503 with a plain reason at once instead of scanning.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Add an owner-scoped preview + count-checked permanent purge for generated packets older than seven days. The engine removes only that user's generated packet directories and match/application rows, leaving other statuses and the shared corpus intact.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Read the caller's saved matching area for the board without changing independent job browsing.
 * 20 | maintainer@emeraldcoastsystemsgroup.com | Add original-owner saved stars, selected-job preparation and explicit queue/status views, with conservative submission-email receipts.
 * 22 | maintainer@emeraldcoastsystemsgroup.com | Return the same derived score metrics on job polling as the board feed so a regenerated packet refreshes its visible fit without reloading the board.
 * 29 | maintainer@emeraldcoastsystemsgroup.com | Persist original-owner manual interview times, offers and closed outcomes through the status route, with validated explicit time zones and a retained manual receipt.
 * 30 | maintainer@emeraldcoastsystemsgroup.com | Report exact actionable match counts with the same owner scope as the match page, separately from saved and application history; unreadable scope remains unknown.
 * 31 | maintainer@emeraldcoastsystemsgroup.com | Register full original-owner application progress before dynamic posting routes and extract existing update handlers to keep the registrar bounded without changing their behavior.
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
exports.startGeneration = startGeneration;
exports.careerRunInFlight = careerRunInFlight;
exports.registerCareerBoardRoutes = registerCareerBoardRoutes;
exports.registerCareerResumeAlias = registerCareerResumeAlias;
const logger_1 = require("@/shared/logger");
const career_match_prefs_1 = require("./career-match-prefs");
const apply_run_ledger_1 = require("@/app/apply-run-ledger");
const career_board_feed_1 = require("./career-board-feed");
const career_search_scope_1 = require("./career-search-scope");
const career_resume_preview_1 = require("./career-resume-preview");
const career_engine_dispatch_1 = require("./career-engine-dispatch");
const career_engine_response_1 = require("./career-engine-response");
const career_targets_1 = require("./career-targets");
const career_user_store_1 = require("./career-user-store");
const career_insights_1 = require("./career-insights");
const crypto_1 = require("crypto");
const career_engine_runner_1 = require("./career-engine-runner");
const boardState = require('../lib/career-board-state');
const applicationDraft = require('../lib/career-application-draft');
const workflowRoutes = require('../lib/career-workflow-routes');
const regenerateRoutes = require('../lib/career-regenerate-routes');
const applicationWorkflow = require('../lib/career-application-workflow');
const manualSubmission = require('../lib/career-manual-submission');
const feedback = require('../lib/career-job-feedback');
const experienceBank = require('../lib/career-experience-bank');
const career_surface_routes_1 = require("./career-surface-routes");
const career_progress_1 = require("./career-progress");
const pay = require('../lib/career-pay');
const fit = require('../lib/career-fit');
const emailUpdates = require('../lib/career-email-updates');
const pastedDetails = require('../lib/career-pasted-details');
const companySent = require('../lib/career-company-sent');
const place = require('../lib/career-job-place');
const jobDetails = require('../lib/career-job-details');
const docxExport = require('../lib/career-docx-export');
const jobAge = require('../lib/career-job-age');
const regen = require('../lib/career-regenerate');
const coverLetter = require('../lib/career-cover-letter');
const didntGoThrough = require('../lib/career-didnt-go-through');
const submitArchive = require('../lib/career-submit-archive');
const historyArchive = require('../lib/career-history-archive');
const statusBatch = require('../lib/career-status-batch');
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const logger = (0, logger_1.createChildLogger)({ module: 'career-board-routes' });
const ALLOWED_STATUS = new Set([
    'new', 'applied', 'dismissed', 'promoted', 'generated', 'interview', 'offer', 'deferred', 'rejected',
]);
/** @description Apply the standing remote default only when the caller did not choose a workplace filter; explicit matches refuse unreadable preferences. @param ctx Package context. @param userSub Original owner. @param input Query fields. @returns Caller query with its effective workplace preference. */
async function matchedBoardQuery(ctx, userSub, input) {
    const query = { ...input };
    if (!query.status && query.remote === undefined && await (0, career_match_prefs_1.readRemoteOnly)(ctx.pool, userSub, { strict: query.matches === '1' }))
        query.remote = '1';
    return query;
}
async function getJobs(ctx, req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const db = (0, career_user_store_1.openUserDb)(userSub);
    if (!db) {
        res.json({ jobs: [], empty: true, asOfDate: companySent.asOfDateString(), home: place.homeView(homeOrNone(userSub)) });
        return;
    }
    const started = Date.now();
    let scope = null;
    try {
        const query = await matchedBoardQuery(ctx, userSub, req.query);
        const userDir = (0, career_user_store_1.userPaths)(userSub).userDir;
        const state = boardState.readBoardState(userDir);
        const archIds = boardState.archivedIds(state, userDir);
        const callerExcluded = statusBatch.parseExcludeIds(req.query.exclude);
        const archSet = new Set([...callerExcluded, ...archIds]);
        const failedMap = (query.status === 'saved' || query.status === 'queue')
            ? (didntGoThrough.failedItemsByPosting ? didntGoThrough.failedItemsByPosting(userDir, db) : new Map([...didntGoThrough.failedPostingIds(userDir, db)].map((id) => [id, {}])))
            : new Map();
        const failedIds = new Set(failedMap.keys());
        const activeFailedIds = [...failedIds].filter((id) => !archSet.has(id));
        const excludedSet = query.status === 'saved' ? new Set([...callerExcluded, ...archIds, ...failedIds]) : archSet;
        const stateQueueIds = Object.entries(state.jobs).filter(([id, value]) => !archSet.has(Number(id)) && (value.archived !== true && (value.favorite || value.workflowEnteredAt || value.applicationDraft))).map(([id]) => Number(id));
        const currentQueue = [...new Set([...stateQueueIds, ...activeFailedIds])];
        scope = (0, career_search_scope_1.readJobSearchScope)(userDir);
        const result = (0, career_board_feed_1.fetchBoardPage)(db, query, scope, query.status === 'saved' ? boardState.savedStageIds(state, db, excludedSet) : query.status === 'queue' && query.current === '1' ? currentQueue : undefined, feedback.read(userDir), boardState.favoriteIds(state, db), boardState.pinnedIds(state).filter((id) => !excludedSet.has(id)), [...excludedSet], query.status === 'queue' ? activeFailedIds : []);
        const emails = emailUpdates.read(userDir), nowMs = Date.now(), sentCounts = companySent.companySentCounts(db, nowMs), folders = regen.packetFolders(userDir), genMap = regen.generationStatusMap(userDir);
        result.jobs = result.jobs.map(job => {
            const id = Number(job.id), receipt = state.jobs[id] || null;
            const decorated = companySent.decorateJobSentAndAge(workflowRoutes.decorate(db, userDir, emailUpdates.decorate(emails, boardState.decorateJob(state, job))), sentCounts, nowMs);
            const withPrep = regen.decorateGenerationStatus(companySent.decoratePreparedDate(decorated, { userDir, folders, receipt, nowMs }), receipt, genMap);
            if (query.status !== 'queue')
                return withPrep;
            const failedInfo = failedMap.get(id);
            return { ...withPrep, failedApply: Boolean(failedInfo), failedCaptcha: Boolean(failedInfo?.captchaBlocked), failedReason: failedInfo?.what || null, failedNext: failedInfo?.next || null, failedAt: failedInfo?.endedAt || null };
        });
        logger.info({
            userSub,
            sort: req.query.sort || 'ai',
            per: result.per,
            page: result.page,
            rows: result.jobs.length,
            poolSize: result.poolSize,
            ms: Date.now() - started,
        }, 'career board feed served');
        res.json({ ...result, asOfDate: companySent.asOfDateString(nowMs), exclusions: feedback.read((0, career_user_store_1.userPaths)(userSub).userDir), home: place.homeView(scope) });
    }
    catch (err) {
        if (err instanceof pay.PayRangeError) {
            const failure = err;
            res.status(400).json({ error: failure.code, message: failure.message });
            return;
        }
        if (err instanceof place.PlaceFilterError) {
            const failure = err;
            res.status(400).json({ error: failure.code, code: failure.code, message: failure.message, home: place.homeView(scope) });
            return;
        }
        logger.error({ err, userSub, ms: Date.now() - started }, 'career jobs read failed');
        res.status(500).json({ error: 'read failed' });
    }
    finally {
        try {
            db.close();
        }
        catch (err) {
            logger.warn({ err }, 'career jobs database close failed');
        }
    }
}
function hasCorpus(db) {
    try {
        return !!db.prepare("SELECT 1 FROM corpus.sqlite_master WHERE type='table' AND name='postings_corpus'").get();
    }
    catch {
        return false;
    }
}
/** @description Read the owner's existing status buckets without counting unapplied postings older than 60 days. @param db Owner database. @returns Bucket totals and labels. */
function statusBuckets(db) {
    const withCorpus = hasCorpus(db);
    const activeOrApplied = `(s.status IN ('applied','interview','offer','rejected') OR (s.applied_at IS NOT NULL AND s.applied_at<>'') OR ${jobAge.sqlWithinActiveAge('p')})`;
    const raw = withCorpus
        ? [
            ...db.prepare(`SELECT s.status, COUNT(*) AS n
             FROM user_signals s
             JOIN corpus.postings_corpus p ON p.id=s.posting_id
            WHERE s.status IN ('promoted','generated','deferred','applied','interview','offer','rejected','dismissed')
              AND ${activeOrApplied}
            GROUP BY s.status`).all(),
            ...db.prepare("SELECT status, COUNT(*) AS n FROM user_signals WHERE status IS NULL OR status = 'new' GROUP BY status").all(),
        ]
        : db.prepare('SELECT status, COUNT(*) AS n FROM user_signals GROUP BY status').all();
    const buckets = new Map();
    let total = 0;
    for (const row of raw) {
        const key = row.status || '(scored)';
        buckets.set(key, (buckets.get(key) || 0) + row.n);
        total += row.n;
    }
    const byStatus = [...buckets].map(([status, n]) => ({ status, n })).sort((a, b) => b.n - a.n);
    return { buckets, total, byStatus, withCorpus };
}
/** @description Keep known pipeline counts when matching preferences or area cannot be read, without inventing a zero. @param ctx Package context. @param userSub Original owner. @param db Owner database. @param state Owner saved state. @returns Exact count or unknown. */
async function matchCount(ctx, userSub, db, state) {
    try {
        const remote = await (0, career_match_prefs_1.readRemoteOnly)(ctx.pool, userSub, { strict: true }) ? '1' : '';
        return (0, career_board_feed_1.countNewMatches)(db, { remote }, (0, career_search_scope_1.readJobSearchScope)((0, career_user_store_1.userPaths)(userSub).userDir), boardState.favoriteIds(state, db), feedback.read((0, career_user_store_1.userPaths)(userSub).userDir));
    }
    catch (error) {
        logger.warn({ error, userSub }, 'career match count unavailable');
        return null;
    }
}
/** @description Read actual saved/pipeline activity and the separate actionable-match set for this owner. @param ctx Package context. @param req Caller request. @param res Response. @returns Completion. */
async function getJobStats(ctx, req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const db = (0, career_user_store_1.openUserDb)(userSub);
    const includeMatches = req.query?.includeMatches !== '0';
    if (!db) {
        res.json({ byStatus: [], total: 0, applied: 0, interviewing: 0, saved: 0, queued: 0, tracked: 0, matches: includeMatches ? 0 : null, empty: true });
        return;
    }
    try {
        const { buckets, total, byStatus, withCorpus } = statusBuckets(db), applied = buckets.get('applied') || 0, interviewing = buckets.get('interview') || 0;
        const userDir = (0, career_user_store_1.userPaths)(userSub).userDir, state = boardState.readBoardState(userDir), failedIds = didntGoThrough.failedPostingIds(userDir, db), archSet = new Set(boardState.archivedIds(state, userDir));
        const stateQueueIds = Object.entries(state.jobs).filter(([id, value]) => !archSet.has(Number(id)) && value.archived !== true && (value.favorite || value.workflowEnteredAt || value.applicationDraft)).map(([id]) => Number(id));
        const activeFailedIds = [...failedIds].filter((id) => !archSet.has(id));
        const ids = [...new Set([...stateQueueIds, ...activeFailedIds])];
        const withResPath = (() => { try {
            return db.prepare('PRAGMA table_info(user_signals)').all().some((c) => c.name === 'resume_path');
        }
        catch {
            return false;
        } })();
        const prepPred = withResPath
            ? "s.status IN ('promoted','generated','deferred') AND (s.status = 'generated' OR COALESCE(s.resume_path,'') <> '')"
            : "s.status = 'generated'";
        const failedClause = activeFailedIds.length
            ? ` OR (s.posting_id IN (${activeFailedIds.map(() => '?').join(',')}) AND COALESCE(s.status,'') NOT IN ('applied','interview','offer','rejected','dismissed'))`
            : '';
        const queuedSql = withCorpus
            ? `SELECT COUNT(*) AS n FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id WHERE s.posting_id IN (${ids.map(() => '?').join(',')}) AND ((${prepPred} AND ${jobAge.sqlWithinActiveAge('p')})${failedClause})`
            : `SELECT COUNT(*) AS n FROM user_signals s WHERE s.posting_id IN (${ids.map(() => '?').join(',')}) AND ((${prepPred})${failedClause})`;
        const queued = ids.length ? Number(db.prepare(queuedSql).get(...ids, ...activeFailedIds).n) : 0;
        const favIds = boardState.savedStageIds(state, db, new Set([...archSet, ...failedIds]));
        const savedSql = withCorpus
            ? `SELECT COUNT(*) AS n FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id WHERE s.posting_id IN (${favIds.map(() => '?').join(',')}) AND ${jobAge.sqlWithinActiveAge('p')}`
            : `SELECT COUNT(*) AS n FROM user_signals WHERE posting_id IN (${favIds.map(() => '?').join(',')})`;
        const savedCount = favIds.length ? Number(db.prepare(savedSql).get(...favIds).n) : 0;
        const matches = includeMatches ? await matchCount(ctx, userSub, db, state) : null;
        const totalPrepSql = withCorpus
            ? `SELECT COUNT(*) AS n FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id WHERE ${prepPred} AND ${jobAge.sqlWithinActiveAge('p')}`
            : `SELECT COUNT(*) AS n FROM user_signals s WHERE ${prepPred}`;
        const totalPrep = Number(db.prepare(totalPrepSql).get()?.n || 0);
        const histStats = historyArchive.readHistoryStats(userDir);
        res.json({ byStatus, total, applied, interviewing, queued, matches, tracked: applied + interviewing + (buckets.get('offer') || 0) + (buckets.get('rejected') || 0),
            earlierPreparation: Math.max(0, totalPrep - queued), saved: savedCount, history: histStats });
    }
    catch (err) {
        logger.error({ err, userSub }, 'career jobs stats failed');
        res.status(500).json({ error: 'stats failed' });
    }
    finally {
        try {
            db.close();
        }
        catch (err) {
            logger.warn({ err }, 'career stats database close failed');
        }
    }
}
function getAnalytics(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const db = (0, career_user_store_1.openUserDb)(userSub);
    if (!db) {
        res.json({ empty: true });
        return;
    }
    const rawDays = Number(req.query.days);
    const windowDays = [7, 30, 90].includes(rawDays) ? rawDays : undefined;
    try {
        res.json((0, career_insights_1.readAnalytics)(db, windowDays));
    }
    catch (err) {
        if (err instanceof career_insights_1.InsightsNotReady) {
            logger.warn({ userSub, reason: err.code }, 'career analytics refused: insights index missing');
            res.status(503).json({ error: err.message, reason: err.code });
            return;
        }
        logger.error({ err, userSub }, 'career analytics failed');
        res.status(500).json({ error: 'analytics failed' });
    }
    finally {
        try {
            db.close();
        }
        catch (err) {
            logger.warn({ err }, 'analytics database close failed');
        }
    }
}
function readSignalFile(userSub, postingId, kind) {
    const db = (0, career_user_store_1.openUserDb)(userSub);
    if (!db)
        return undefined;
    try {
        if (hasCorpus(db)) {
            try {
                const row = db.prepare(`SELECT s.${kind} AS p, c.name AS company, p.ats_job_id, p.url
             FROM user_signals s
             LEFT JOIN corpus.postings_corpus p ON p.id=s.posting_id
             LEFT JOIN corpus.companies c ON c.id=p.company_id
            WHERE s.posting_id=?`).get(postingId);
                return { filePath: row?.p || null, company: row?.company || '', ats_job_id: row?.ats_job_id || '', url: row?.url || '', postingId };
            }
            catch { /* minimal corpus schema fallback below */ }
        }
        const row = db.prepare(`SELECT ${kind} AS p FROM user_signals WHERE posting_id=?`)
            .get(postingId);
        return { filePath: row?.p || null, company: '', ats_job_id: '', url: '', postingId };
    }
    finally {
        try {
            db.close();
        }
        catch (err) {
            logger.warn({ err }, 'resume database close failed');
        }
    }
}
function resolvePacketPath(filePath, userDir, preview = false) {
    try {
        return preview
            ? (0, career_resume_preview_1.resolvePreviewPath)(filePath, userDir)
            : (0, career_resume_preview_1.resolveContainedRegularFile)(filePath, userDir);
    }
    catch (err) {
        logger.error({ err }, 'resume artifact containment check failed');
        return null;
    }
}
function serveHtmlPreview(res, filePath, userDir) {
    const htmlPath = resolvePacketPath(filePath, userDir, true);
    if (!htmlPath) {
        res.status(404).json({ error: 'no html preview' });
        return;
    }
    try {
        res.type('html').send((0, career_resume_preview_1.buildPreviewHtml)(htmlPath));
    }
    catch (err) {
        logger.error({ err }, 'resume html preview failed');
        res.status(404).json({ error: 'no html preview' });
    }
}
async function serveFormattedPacket(req, res, resolved, userDir, kind, fallbackMeta) {
    const format = docxExport.normalizeFormat(req.query.format, false);
    const rawFamily = typeof req.query.family === 'string' && req.query.family.trim() ? req.query.family.trim() : '';
    const family = rawFamily ? docxExport.normalizeFamily(rawFamily) : null;
    if (!format) {
        res.status(400).json({ error: 'Choose pdf, docx, or rtf format.' });
        return;
    }
    if (rawFamily && !family) {
        res.status(400).json({ error: 'Choose Standard, Professional, Leadership, or Technical.' });
        return;
    }
    const packetDir = path.dirname(resolved), meta = docxExport.packetMeta(packetDir, fallbackMeta);
    if (!family || family === meta.family) {
        const sibling = format === 'pdf' ? resolved : docxExport.siblingArtifactPath(resolved, format);
        const contained = sibling ? resolvePacketPath(sibling, userDir) : null;
        if (contained) {
            res.setHeader('Content-Type', docxExport.MIME_BY_FORMAT[format]);
            if (format !== 'pdf' || typeof req.query.format === 'string') {
                const suffix = kind === 'cover_path' ? 'Cover_Letter' : `Resume_${meta.family || 'Executive'}`;
                const fname = docxExport.packetFilename(meta, suffix, format);
                res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
            }
            res.sendFile(contained, (err) => { if (err) {
                logger.error({ err }, 'resume serve failed');
                res.status(404).end();
            } });
            return;
        }
    }
    const appJson = resolvePacketPath(path.join(packetDir, 'application.json'), userDir);
    if (!appJson) {
        res.status(404).json({ error: 'packet source not found' });
        return;
    }
    try {
        const out = await docxExport.renderPacketArtifact({
            packetJsonPath: appJson, kind: kind === 'cover_path' ? 'cover' : 'resume', format, family: family || meta.family || '', fallbackMeta,
        });
        res.setHeader('Content-Type', out.mime);
        res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
        res.send(out.bytes);
    }
    catch (err) {
        logger.error({ err }, 'formatted resume export failed');
        res.status(502).json({ error: 'Could not render the requested format.' });
    }
}
/** The job's parse résumé: the packet's own Resume_Parse.{docx,rtf}, else rendered from its application.json. */
async function serveParseResume(req, res, resolved, userDir, fallbackMeta) {
    const format = docxExport.normalizeFormat(req.query.format || 'docx', false);
    if (format !== 'docx' && format !== 'rtf') {
        res.status(400).json({ error: 'The résumé for upload forms is available in Word (.docx) or RTF (.rtf).' });
        return;
    }
    const packetDir = path.dirname(resolved), meta = docxExport.packetMeta(packetDir, fallbackMeta);
    const fname = docxExport.packetFilename(meta, 'Resume_For_Upload', format);
    const sendHeaders = () => {
        res.setHeader('Content-Type', docxExport.MIME_BY_FORMAT[format]);
        res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    };
    const diskFile = format === 'rtf' ? 'Resume_Parse.rtf' : docxExport.PARSE_FILE;
    const own = resolvePacketPath(path.join(packetDir, diskFile), userDir);
    if (own) {
        sendHeaders();
        res.sendFile(own, (err) => { if (err) {
            logger.error({ err }, 'parse resume serve failed');
            res.status(404).end();
        } });
        return;
    }
    const appJson = resolvePacketPath(path.join(packetDir, 'application.json'), userDir);
    if (!appJson) {
        res.status(404).json({ error: 'packet source not found' });
        return;
    }
    try {
        if (format === 'rtf') {
            const parseRtf = require('../lib/career-resume-rtf');
            const record = JSON.parse(fs.readFileSync(appJson, 'utf8'));
            const dbFile = (0, career_resume_preview_1.resolveContainedRegularFile)(path.join(userDir, 'career_db.json'), userDir);
            const careerDb = dbFile ? JSON.parse(fs.readFileSync(dbFile, 'utf8')) : {};
            const bytes = parseRtf.fromPacket(record, careerDb);
            sendHeaders();
            res.send(bytes);
            return;
        }
        const out = await docxExport.renderPacketArtifact({ packetJsonPath: appJson, kind: 'parse', format: 'docx', fallbackMeta });
        sendHeaders();
        res.send(out.bytes);
    }
    catch (err) {
        logger.error({ err }, 'parse resume export failed');
        res.status(502).json({ error: 'Could not render the résumé for upload forms.' });
    }
}
async function serveBlankTemplate(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const rawFamily = typeof req.query.family === 'string' && req.query.family.trim() ? req.query.family.trim() : 'Professional';
    const family = docxExport.normalizeFamily(rawFamily);
    const format = docxExport.normalizeFormat(req.query.format || 'docx', true);
    if (!family) {
        res.status(400).json({ error: 'Choose Standard, Professional, Leadership, or Technical.' });
        return;
    }
    if (!format || format === 'pdf') {
        res.status(400).json({ error: 'Choose docx, dotx, or rtf template format.' });
        return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    try {
        const out = await docxExport.renderBlankTemplate({ family, format });
        res.setHeader('Content-Type', out.mime);
        res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
        res.send(out.bytes);
    }
    catch (err) {
        logger.error({ err, family, format }, 'blank template export failed');
        res.status(502).json({ error: 'Could not render the requested template.' });
    }
}
async function serveResumeFile(req, res, postingId) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    if (!Number.isFinite(postingId)) {
        res.status(400).json({ error: 'id required' });
        return;
    }
    const kind = req.query.kind === 'cover' ? 'cover_path' : 'resume_path';
    const sig = readSignalFile(userSub, postingId, kind);
    if (sig === undefined) {
        res.status(404).json({ error: 'no data' });
        return;
    }
    const { filePath, ...fallbackMeta } = sig;
    const { userDir } = (0, career_user_store_1.userPaths)(userSub);
    res.setHeader('Cache-Control', 'private, no-store');
    const resolved = filePath ? resolvePacketPath(filePath, userDir) : null;
    const pdfDispositionName = () => {
        const meta = resolved ? docxExport.packetMeta(path.dirname(resolved), fallbackMeta) : { company: fallbackMeta.company, reqTag: docxExport.extractReqTag(fallbackMeta.ats_job_id, fallbackMeta.url, postingId), name: '' };
        return docxExport.packetFilename(meta, kind === 'cover_path' ? 'Cover_Letter' : 'Resume', 'pdf');
    };
    if (req.query.submitted === '1' && req.query.kind !== 'addendum') {
        if (req.query.format && String(req.query.format).toLowerCase() !== 'pdf') {
            res.status(400).json({ error: 'Only the retained submitted PDF is available.' });
            return;
        }
        try {
            const queued = require('../lib/career-submission-queue'), native = require('../lib/career-submission-native'), saved = Object.values(queued.read(userDir).items).filter((value) => value.postingId === postingId && value.status === 'submitted').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
            if (saved) {
                const input = native.snapshot(userDir, saved.id), name = kind === 'cover_path' ? 'CoverLetter.pdf' : 'Resume_ATS.pdf', bytes = Buffer.from(input.task.documents[name], 'base64');
                const expected = kind === 'cover_path' ? saved.coverSha256 : saved.resumeSha256;
                if (queued.digest(bytes) !== expected) {
                    res.status(409).json({ error: 'Submitted document evidence changed.' });
                    return;
                }
                if (req.query.as !== 'html') {
                    res.setHeader('Content-Disposition', `${req.query.format ? 'attachment' : 'inline'}; filename="${pdfDispositionName()}"`);
                    res.type('pdf').send(bytes);
                    return;
                }
                if (!resolved || queued.digest(require('fs').readFileSync(resolved)) !== expected) {
                    res.status(404).json({ error: 'The exact submitted HTML is unavailable. Download the retained PDF.' });
                    return;
                }
            }
        }
        catch (error) {
            logger.error({ err: error }, 'submitted document read failed');
            res.status(409).json({ error: 'Submitted document evidence unavailable.' });
            return;
        }
    }
    if (!resolved) {
        res.status(404).json({ error: 'not found' });
        return;
    }
    if (req.query.kind === 'addendum') {
        await docxExport.serveAddendum({ req, res, resolved, userDir, fallbackMeta, previewCss: career_resume_preview_1.PREVIEW_SCREEN_CSS, resolveContained: career_resume_preview_1.resolveContainedRegularFile });
        return;
    }
    if (req.query.kind === 'parse') {
        await serveParseResume(req, res, resolved, userDir, fallbackMeta);
        return;
    }
    if (kind === 'cover_path' && coverLetter.serveUpdatedCoverIfNeeded({ req, res, userSub, postingId, resolved, userDir, openUserDb: career_user_store_1.openUserDb, boardState, docxExport, previewCss: career_resume_preview_1.PREVIEW_SCREEN_CSS })) {
        return;
    }
    if (req.query.as === 'html') {
        serveHtmlPreview(res, resolved, userDir);
        return;
    }
    if (req.query.format || req.query.family) {
        await serveFormattedPacket(req, res, resolved, userDir, kind, fallbackMeta);
        return;
    }
    res.setHeader('Content-Disposition', `${req.query.submitted === '1' ? 'attachment' : 'inline'}; filename="${pdfDispositionName()}"`);
    res.sendFile(resolved, (err) => {
        if (err) {
            logger.error({ err }, 'resume serve failed');
            res.status(404).end();
        }
    });
}
/** Validate a supplied interview instant without guessing the browser's time zone. */
function interviewInstant(value, status) {
    if (value === undefined)
        return undefined;
    if (status !== 'interview' || typeof value !== 'string'
        || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value))
        return null;
    const [year, month, day] = value.slice(0, 10).split('-').map(Number), at = Date.parse(value);
    if (!Number.isFinite(at) || Number(value.slice(11, 13)) > 23
        || new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) !== value.slice(0, 10))
        return null;
    return new Date(at).toISOString();
}
/** Keep the existing durable manual submission admission ahead of the SQLite projection. */
async function recordApplied(ctx, db, userSub, postingId) {
    db.prepare('INSERT OR IGNORE INTO user_signals(posting_id) VALUES(?)').run(postingId);
    await (0, apply_run_ledger_1.recordManualApplyRun)(ctx.pool, { ownerSub: userSub, postingId, ticketId: `career-board-manual:${postingId}`, sourceRoute: 'career-board-status' });
    return true;
}
/** Publish the SQL status and original-owner board receipt together in the request's generation. */
function persistStatus(db, userDir, postingId, status, favorite, interviewAt, pinned) {
    db.prepare('BEGIN IMMEDIATE').run();
    db.prepare('INSERT OR IGNORE INTO user_signals(posting_id) VALUES(?)').run(postingId);
    const appliedAt = status === 'applied' ? "COALESCE(applied_at, datetime('now'))" : 'applied_at';
    const provenance = status === 'applied'
        ? `, application_source=CASE WHEN application_source IN ('verified-submission','worker-reported','manual-mark') THEN application_source ELSE 'manual-mark' END` : '';
    if (status)
        db.prepare(`UPDATE user_signals SET status=@status, applied_at=${appliedAt},
    promoted_at=${status === 'promoted' ? "COALESCE(promoted_at,datetime('now'))" : 'promoted_at'}${provenance}
    ${interviewAt !== undefined ? ', interview_at=@interviewAt' : ''} WHERE posting_id=@id`)
            .run({ status, id: postingId, ...(interviewAt !== undefined ? { interviewAt } : {}) });
    const patch = {}, current = boardState.readBoardState(userDir).jobs[postingId] || {};
    if (typeof favorite === 'boolean')
        patch.favorite = favorite;
    if (typeof pinned === 'boolean') {
        patch.pinned = pinned;
        patch.pinnedAt = pinned ? (typeof current.pinnedAt === 'string' && current.pinnedAt ? current.pinnedAt : new Date().toISOString()) : null;
    }
    if (status === 'promoted') {
        patch.favorite = true;
        if (!current.workflow) {
            patch.phase = 'queued';
            patch.error = null;
            patch.completedAt = null;
        }
        patch.workflowEnteredAt = current.workflowEnteredAt || new Date().toISOString();
    }
    if (patch.favorite === true)
        patch.savedAt = current.savedAt || new Date().toISOString();
    if (status === 'dismissed')
        patch.favorite = false;
    if (['interview', 'offer', 'rejected'].includes(status))
        patch.manualTracking = { status, recordedAt: new Date().toISOString(),
            ...(status === 'interview' ? { interviewAt: interviewAt ?? current.manualTracking?.interviewAt ?? null } : {}) };
    const saved = boardState.updateBoardState(userDir, postingId, patch);
    db.prepare('COMMIT').run();
    return { ok: true, status, favorite: saved.favorite === true, pinned: saved.pinned === true, pinnedAt: saved.pinned === true ? (saved.pinnedAt || null) : null };
}
/** Parse one existing status mutation before opening a writable owner store. */
function statusInput(req) {
    const postingId = Number(req.params.id), status = typeof req.body?.status === 'string' ? req.body.status : '';
    const favorite = req.body?.favorite, pinned = req.body?.pinned, draftInput = req.body?.draft, draftMutation = draftInput !== undefined;
    const reviewInput = req.body?.applicationReview, reviewMutation = reviewInput !== undefined;
    const correction = req.body?.correction, undoManual = correction === 'undo-manual-submission';
    const interviewAt = interviewInstant(req.body?.interview_at, status);
    if (interviewAt === null)
        throw Error('Choose a valid interview date and time with its time zone.');
    if (!Number.isSafeInteger(postingId) || postingId <= 0 || (status && !ALLOWED_STATUS.has(status))
        || (favorite !== undefined && typeof favorite !== 'boolean') || (pinned !== undefined && typeof pinned !== 'boolean') || (correction !== undefined && !undoManual)
        || (undoManual && (status || favorite !== undefined || pinned !== undefined || req.body?.feedback || draftMutation))
        || (reviewMutation && (status || favorite !== undefined || pinned !== undefined || req.body?.feedback || correction !== undefined || draftMutation))
        || (draftMutation && (status || favorite !== undefined || pinned !== undefined || req.body?.feedback || correction !== undefined))
        || (!status && typeof favorite !== 'boolean' && typeof pinned !== 'boolean' && !req.body?.feedback && !undoManual && !draftMutation && !reviewMutation))
        throw Error('bad request');
    return { postingId, status, favorite, pinned, interviewAt, draftInput, draftMutation, undoManual, reviewInput, reviewMutation };
}
/** Apply the same draft, correction, feedback and application admission rules to the admitted owner. */
async function applyStatus(ctx, req, res, db, userSub, input) {
    const { postingId, favorite, pinned, interviewAt, draftInput, draftMutation, undoManual } = input;
    let { status } = input;
    const posting = db.prepare('SELECT p.id,p.title,p.location,c.name AS company FROM corpus.postings_corpus p JOIN corpus.companies c ON c.id=p.company_id WHERE p.id=?').get(postingId);
    if (posting && req.body?.feedback) {
        const exclusions = feedback.update((0, career_user_store_1.userPaths)(userSub).userDir, req.body.feedback, posting);
        res.json({ ok: true, exclusions });
        return;
    }
    if (!posting) {
        res.status(404).json({ error: 'posting not found' });
        return;
    }
    if (undoManual) {
        res.json(manualSubmission.undoManualSubmission(db, (0, career_user_store_1.userPaths)(userSub).userDir, postingId, req.body.reason));
        return;
    }
    const signal = db.prepare('SELECT s.status,s.resume_path,s.cover_path,p.url,p.active FROM corpus.postings_corpus p LEFT JOIN user_signals s ON s.posting_id=p.id WHERE p.id=?').get(postingId);
    if (input.reviewMutation) {
        res.json(applicationWorkflow.review((0, career_user_store_1.userPaths)(userSub).userDir, postingId, { ...signal, has_resume: !!signal?.resume_path, has_cover: !!signal?.cover_path }, input.reviewInput));
        return;
    }
    if (draftMutation) {
        const record = { ...signal, status: signal?.status, has_resume: !!signal?.resume_path, has_cover: !!signal?.cover_path };
        const op = draftInput?.restore === true ? 'restore' : draftInput?.acceptCurrent === true ? 'acceptCurrent' : 'save';
        res.json({ ok: true, application: applicationDraft[op]((0, career_user_store_1.userPaths)(userSub).userDir, postingId, record, draftInput) });
        return;
    }
    if (!status && favorite === true && signal?.status === 'dismissed')
        status = 'new';
    if (status && ['applied', 'interview', 'offer', 'rejected'].includes(signal?.status || '') && ['new', 'promoted', 'generated', 'deferred'].includes(status)) {
        res.status(409).json({ error: 'A submitted application cannot return to document preparation.' });
        return;
    }
    if (status === 'applied' && !await recordApplied(ctx, db, userSub, postingId)) {
        res.status(404).json({ error: 'job signal not found' });
        return;
    }
    if (status === 'applied')
        coverLetter.refreshCoverBeforeApplied({ db, userDir: (0, career_user_store_1.userPaths)(userSub).userDir, postingId, boardState, resolveContainedRegularFile: career_resume_preview_1.resolveContainedRegularFile });
    if (status === 'dismissed') {
        const changed = db.prepare("UPDATE user_signals SET status='dismissed' WHERE posting_id=?").run(postingId);
        if (!changed.changes)
            db.prepare("INSERT INTO user_signals(posting_id,status)VALUES(?,'dismissed')").run(postingId);
        if (typeof pinned === 'boolean') {
            const uDir = (0, career_user_store_1.userPaths)(userSub).userDir, cur = boardState.readBoardState(uDir).jobs[postingId] || {};
            const saved = boardState.updateBoardState(uDir, postingId, { pinned, pinnedAt: pinned ? (cur.pinnedAt || new Date().toISOString()) : null });
            res.json({ ok: true, status: 'dismissed', favorite: false, pinned: saved.pinned === true, pinnedAt: saved.pinned === true ? (saved.pinnedAt || null) : null });
            return;
        }
        res.json({ ok: true, status: 'dismissed', favorite: false });
        return;
    }
    const userDir = (0, career_user_store_1.userPaths)(userSub).userDir;
    const result = persistStatus(db, userDir, postingId, status, favorite, interviewAt, pinned);
    const submission = status === 'applied' ? await submitArchive.recordManualSubmission({ ctx, tenant: (0, career_user_store_1.careerTenant)(), userSub, userDir, postingId, posting, signal, boardState, resolveContainedRegularFile: career_resume_preview_1.resolveContainedRegularFile }) : null;
    const preparation = (favorite === true || status === 'promoted') ? await workflowRoutes.prepareSaved(ctx, userSub, [postingId], career_engine_dispatch_1.runCareerCliAsync) : null;
    res.json({ ...result, ...(submission ? submission : {}), ...(preparation ? { preparation } : {}) });
}
async function updateJobStatusBatch(ctx, req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    let updates;
    try {
        updates = statusBatch.normalizeBatchInput(req.body);
    }
    catch (err) {
        res.status(400).json({ error: err.message });
        return;
    }
    const db = (0, career_user_store_1.openUserDb)(userSub, false);
    if (!db) {
        res.status(404).json({ error: 'no data' });
        return;
    }
    try {
        const userDir = (0, career_user_store_1.userPaths)(userSub).userDir;
        const out = await statusBatch.applyStatusBatch({
            ctx, db, userSub, userDir, updates, tenant: (0, career_user_store_1.careerTenant)(), recordManualApplyRun: apply_run_ledger_1.recordManualApplyRun,
            boardState, coverLetter, submitArchive, workflowRoutes, runCareerCliAsync: career_engine_dispatch_1.runCareerCliAsync, resolveContainedRegularFile: career_resume_preview_1.resolveContainedRegularFile,
        });
        res.json(out);
    }
    catch (err) {
        if ([400, 409, 503].includes(err.status || 0)) {
            res.status(err.status).json({ error: err.message });
            return;
        }
        logger.error({ err, userSub, count: updates.length }, 'career batch status update failed');
        res.status(500).json({ error: 'update failed' });
    }
    finally {
        try {
            db.close();
        }
        catch (err) {
            logger.warn({ err }, 'batch status database close failed');
        }
    }
}
async function updateJobStatus(ctx, req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    let input;
    try {
        input = statusInput(req);
    }
    catch (err) {
        res.status(400).json({ error: err.message });
        return;
    }
    const db = (0, career_user_store_1.openUserDb)(userSub, false), postingId = input.postingId;
    if (!db) {
        res.status(404).json({ error: 'no data' });
        return;
    }
    try {
        await applyStatus(ctx, req, res, db, userSub, input);
    }
    catch (err) {
        try {
            db.prepare('ROLLBACK').run();
        }
        catch (_) { /* No transaction remains after commit. */ }
        if ([400, 409, 503].includes(err.status || 0)) {
            res.status(err.status).json({ error: err.message });
            return;
        }
        logger.error({ err, userSub, postingId }, 'career status update failed');
        res.status(500).json({ error: 'update failed' });
    }
    finally {
        try {
            db.close();
        }
        catch (err) {
            logger.warn({ err }, 'status database close failed');
        }
    }
}
function parseJsonList(value) {
    try {
        return value ? JSON.parse(String(value)) : [];
    }
    catch (err) {
        logger.warn({ err }, 'career job JSON field is malformed');
        return [];
    }
}
/** @description The person's home where a read must not fail for want of it (a job's detail, a person with no store yet): their saved Matching area, or none when it is absent or cannot be read. @param userSub Original owner. @returns The Matching area or null. */
function homeOrNone(userSub) {
    try {
        return (0, career_search_scope_1.readJobSearchScope)((0, career_user_store_1.userPaths)(userSub).userDir);
    }
    catch (err) {
        logger.error({ err, userSub }, 'career saved home unreadable; job detail shown without distance');
        return null;
    }
}
async function getJob(ctx, req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const postingId = Number(req.params.id);
    if (!Number.isFinite(postingId)) {
        res.status(400).json({ error: 'bad id' });
        return;
    }
    const db = (0, career_user_store_1.openUserDb)(userSub);
    if (!db) {
        res.status(404).json({ error: 'no data' });
        return;
    }
    try {
        // The preparation receipt, read once and BEFORE the row: the engine saves the documents and the row first and the
        // completed receipt last, so an answer that says complete always carries the documents it is complete with.
        const saved = boardState.readBoardState((0, career_user_store_1.userPaths)(userSub).userDir);
        const row = db.prepare(`SELECT p.*, CASE WHEN ${(0, career_search_scope_1.fullyRemoteSql)()} THEN 1 ELSE 0 END AS remote,
              c.name AS company, c.industry, c.homepage, c.careers_url,
              COALESCE(c.referral,0) AS referral, s.fit_score, s.ai_fit_score,
              s.ai_fit_rationale, s.ai_fit_matched, s.ai_fit_gaps, s.ai_scored_at, s.ai_model, s.ai_input_fingerprint, s.status,
              s.applied_at, s.promoted_at, s.generated_at, s.interview_at, s.notes, s.resume_path, s.cover_path,
              s.confirmation_path, s.application_source, s.application_task_id,
              ${career_board_feed_1.LAND_PROB} AS land_prob, ${career_board_feed_1.HIGH_WIN} AS high_win,
              CASE WHEN s.resume_path IS NOT NULL AND s.resume_path<>'' THEN 1 ELSE 0 END AS has_resume,
              CASE WHEN s.cover_path IS NOT NULL AND s.cover_path<>'' THEN 1 ELSE 0 END AS has_cover
         FROM corpus.postings_corpus p JOIN corpus.companies c ON c.id=p.company_id
         LEFT JOIN user_signals s ON s.posting_id=p.id WHERE p.id=?`).get(postingId);
        if (!row) {
            res.status(404).json({ error: 'not found' });
            return;
        }
        Object.assign(row, require('../lib/career-job-context').applyJobContext((0, career_user_store_1.userPaths)(userSub).userDir, row));
        row.matched = parseJsonList(row.ai_fit_matched);
        row.gaps = parseJsonList(row.ai_fit_gaps);
        res.setHeader('Cache-Control', 'private, no-store');
        const userDir = (0, career_user_store_1.userPaths)(userSub).userDir;
        const application = applicationDraft.view(userDir, postingId, row, saved);
        const nowMs = Date.now(), sentCounts = companySent.companySentCounts(db, nowMs);
        const archivedByAge = jobAge.isArchivedByAge(row, nowMs);
        const prepInfo = companySent.decoratePreparedDate(row, { userDir, folders: regen.packetFolders(userDir), receipt: saved.jobs[postingId] || null, nowMs });
        const hasAddendum = docxExport.hasProjectAddendum(userDir, row.resume_path, career_resume_preview_1.resolveContainedRegularFile);
        delete row.resume_path;
        delete row.cover_path;
        const placed = place.decorate(fit.decorateFit(pay.decoratePay(row)), homeOrNone(userSub));
        const job = regen.decorateGenerationStatus(companySent.decorateJobSentAndAge({ ...emailUpdates.decorate(emailUpdates.read(userDir), boardState.decorateJob(saved, placed)), application, has_addendum: hasAddendum, archived_by_age: archivedByAge, resume_generated_at: prepInfo.resume_generated_at, prepared_at: prepInfo.prepared_at, cover_date: prepInfo.cover_date, cover_stale_day: prepInfo.cover_stale_day }, sentCounts, nowMs), saved.jobs[postingId] || null, regen.generationStatusMap(userDir));
        // ?details=read (the posting sheet, while Career cannot keep a copy): a job with no description is read for this view only.
        const viewRead = req.query.details === 'read' && !/\S/.test(String(job.description ?? '')) ? await jobDetails.readForView(ctx, db, postingId) : null;
        const shown = viewRead?.description ? { ...job, description: viewRead.description, description_context: viewRead.description_context } : job;
        // The words to say when the job cannot be prepared until the person pastes its description.
        const detailsNeeded = pastedDetails.notice(shown);
        res.json({ job: detailsNeeded ? { ...shown, details_needed: detailsNeeded } : shown,
            ...(viewRead && !viewRead.description ? { details_read: { reason: viewRead.reason, why: jobDetails.REASONS[viewRead.reason] } } : {}),
            asOfDate: companySent.asOfDateString(nowMs),
            processing: !!(await (0, career_engine_runner_1.nativeRunInProgress)()) });
    }
    catch (err) {
        logger.error({ err, userSub, postingId }, 'career job detail failed');
        res.status(500).json({ error: 'read failed' });
    }
    finally {
        try {
            db.close();
        }
        catch (err) {
            logger.warn({ err }, 'job database close failed');
        }
    }
}
async function generatePacket(ctx, req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const postingId = Number(req.params.id);
    if (!Number.isSafeInteger(postingId) || postingId <= 0) {
        res.status(400).json({ error: 'bad id' });
        return;
    }
    await generateFor(ctx, userSub, postingId, { body: req.body }, res);
}
/** POST /jobs/:id/generate for one job of an authenticated caller: the draft writer, then the engine's prepare-job. */
async function generateFor(ctx, userSub, postingId, req, res) {
    const userDir = (0, career_user_store_1.userPaths)(userSub).userDir;
    const useSaved = req.body?.useSavedTailoring === true;
    const includeOshal = req.body?.oshal === true || req.body?.oshal === 'true';
    let experienceIds;
    let bank;
    let savedDraft = null;
    try {
        const current = experienceBank.read(userDir);
        if (useSaved) {
            savedDraft = applicationDraft.view(userDir, postingId, {})?.draft || {};
            const activeIds = (current.entries || []).filter((e) => !e.archived).map((e) => e.id);
            experienceIds = savedDraft?.experienceChosen === true && Array.isArray(savedDraft.experienceIds)
                ? savedDraft.experienceIds.filter((id) => activeIds.includes(id))
                : current.last && Array.isArray(current.last.experienceIds)
                    ? current.last.experienceIds.filter((id) => activeIds.includes(id))
                    : activeIds;
            bank = experienceBank.selection(userDir, experienceIds, current.revision);
        }
        else {
            experienceIds = req.body?.experienceIds ?? (includeOshal ? [experienceBank.LEGACY] : []);
            bank = experienceBank.selection(userDir, experienceIds, req.body?.experienceRevision || (includeOshal ? current.revision : undefined));
        }
    }
    catch (error) {
        res.status(error.status || 503).json({ error: error.message });
        return;
    }
    const guidance = typeof req.body?.guidance === 'string'
        ? req.body.guidance.trim()
        : useSaved ? String(savedDraft?.guidance || '').trim() : '';
    if (guidance.length > 2000) {
        res.status(400).json({ error: 'Keep application guidance within 2,000 characters.' });
        return;
    }
    const requestId = typeof req.body?.requestId === 'string' && /^[a-zA-Z0-9-]{8,80}$/.test(req.body.requestId) ? req.body.requestId : (0, crypto_1.randomUUID)();
    const documents = req.body?.documents !== false;
    // The person's own text from the posting: untrusted, private, never logged.
    const pasted = pastedDetails.read(req.body?.jobDescription);
    if (pasted.error) {
        res.status(400).json({ error: pasted.error, code: 'pasted_details_invalid' });
        return;
    }
    try {
        const db = (0, career_user_store_1.openUserDb)(userSub);
        if (!db) {
            res.status(404).json({ error: 'Upload a résumé first.' });
            return;
        }
        let job, needed = false;
        try {
            job = db.prepare(`SELECT s.status,s.applied_at,s.resume_path,s.cover_path,p.posted_date,p.posted_at,p.first_seen_at,
        CASE WHEN s.resume_path IS NOT NULL AND s.resume_path<>'' THEN 1 ELSE 0 END AS has_resume,
        CASE WHEN s.cover_path IS NOT NULL AND s.cover_path<>'' THEN 1 ELSE 0 END AS has_cover
        FROM corpus.postings_corpus p LEFT JOIN user_signals s ON s.posting_id=p.id WHERE p.id=?`).get(postingId) || {};
            needed = !pasted.text && pastedDetails.needed(db, userDir, postingId);
        }
        finally {
            db.close();
        }
        if (jobAge.isArchivedByAge(job)) {
            res.status(410).json({ error: jobAge.ARCHIVED_BY_AGE_MESSAGE, code: jobAge.ARCHIVED_BY_AGE_CODE });
            return;
        }
        if (needed) {
            res.status(409).json({ error: pastedDetails.NEEDED, code: 'job_details_needed' });
            return;
        }
        const chosenFlag = useSaved ? (savedDraft?.experienceChosen === true) : (req.body?.experienceChosen === true);
        const revArg = req.body?.draftRevision ?? (useSaved ? savedDraft?.revision : undefined);
        applicationDraft.begin(userDir, postingId, job, { revision: revArg, guidance, experienceIds, experienceRevision: bank.revision, experienceChosen: chosenFlag }, requestId, documents);
    }
    catch (error) {
        res.status(error.status || 503).json({ error: error.message });
        return;
    }
    const started = await (0, career_engine_dispatch_1.runCareerCliAsync)(ctx.pool, userSub, ['prepare-job'], {
        CH_JOB: String(postingId),
        CH_OSHAL: '',
        CH_EXPERIENCE_IDS: JSON.stringify(experienceIds),
        CH_EXPERIENCE_REVISION: bank.revision,
        CH_GUIDANCE: guidance,
        CH_DOCUMENTS: req.body?.documents === false ? '0' : '1',
        CH_REQUEST_ID: requestId,
        ...(pasted.text ? { CH_JOB_DESCRIPTION: pasted.text } : {}),
    });
    if (!started.started && documents && req.body?.asyncQueue === true && ['in-progress', 'global-cap'].includes(String(started.limitReason || ''))) {
        try {
            if (pasted.text) {
                try {
                    jobDetails.keepPasted(userSub, userDir, postingId, pasted.text);
                }
                catch (err) {
                    logger.warn({ err, postingId }, 'pasted job context pre-save skipped');
                }
            }
            boardState.updateBoardState(userDir, postingId, { generationDraft: null, favorite: true, phase: 'queued', error: null, completedAt: null });
            const queued = await regenerateRoutes.queueJobs(userSub, userDir, { jobs: [postingId], confirmed: true });
            if (queued?.added > 0 || queued?.refused?.some((r) => r.code === 'already_queued')) {
                res.status(202).json({ ok: true, status: 'queued', queued: true, requestId, queue: queued.queue });
                return;
            }
        }
        catch (err) {
            logger.warn({ err, postingId }, 'async regenerate fallback failed');
        }
    }
    if (!started.started && documents)
        applicationDraft.refused((0, career_user_store_1.userPaths)(userSub).userDir, postingId, requestId);
    if ((0, career_engine_response_1.rejectEngineStart)(res, started, 'tailor'))
        return;
    res.status(202).json({ ok: true, status: req.body?.documents === false ? 'scoring' : 'generating', requestId });
}
/**
 * @description The job page's Generate for one job of the caller's, answered as a status and body instead of over HTTP:
 * exactly POST /jobs/:id/generate's draft writer and engine start (generateFor). Generate again starts each queued job
 * through it, so a regenerated packet gets the job's own tailoring and today's engine, with no generation path of its own.
 * @param ctx Kernel context for the engine start. @param userSub The authenticated caller. @param postingId The job.
 * @param body What the job page's Generate sends (documents, requestId, guidance, experience choice, draftRevision).
 * @returns The status and body POST /jobs/:id/generate would answer (202 when the documents are being written).
 */
async function startGeneration(ctx, userSub, postingId, body) {
    const out = { status: 200, body: {} };
    const res = { status(code) { out.status = code; return res; }, json(value) { out.body = value; return res; } };
    await generateFor(ctx, userSub, postingId, { body }, res);
    return out;
}
/**
 * @description Whether a Career run of the caller's holds their store now: on the native kernel its in-flight runs, else
 * the runner's own user-store lease (taken and given straight back). An unreadable status counts as a run, so nothing starts.
 * @param userSub The authenticated caller. @returns True while a run holds the store.
 */
async function careerRunInFlight(userSub) {
    let status;
    try {
        status = await (0, career_engine_runner_1.nativeEngineRunStatus)();
    }
    catch (err) {
        logger.error({ err }, 'career run status unavailable');
        return true;
    }
    if (status)
        return status.runs.length > 0;
    const lease = (0, career_engine_runner_1.tryAcquireRun)(userSub, 'user-store');
    if (lease.status !== 'ok')
        return true;
    (0, career_engine_runner_1.releaseRun)(lease);
    return false;
}
/** HTTP status for each refusal code the engine's packets.remove returns. */
const PACKET_REFUSAL_STATUS = { 'not-found': 404, conflict: 409 };
/**
 * @description DELETE /jobs/:id/packet — discard the caller's own generated packet for one
 * posting. The engine child runs under the caller's store lease and reaches only the caller's
 * applications folder and per-posting row; a posting applied or later keeps its packet.
 * @param ctx - Kernel context used for brokered engine dispatch.
 * @param req - Express request.
 * @param res - Express response.
 * @returns Nothing.
 */
async function removePacket(ctx, req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const postingId = Number(req.params.id);
    if (!Number.isSafeInteger(postingId) || postingId <= 0) {
        res.status(400).json({ error: 'bad id' });
        return;
    }
    const result = await (0, career_engine_dispatch_1.runCareerCliAwait)(ctx.pool, userSub, ['packet-remove'], { CH_JOB: String(postingId) });
    if (result.limitReason) {
        (0, career_engine_response_1.rejectEngineStart)(res, { started: false, limitReason: result.limitReason }, 'packet removal');
        return;
    }
    const json = result.ok ? (0, career_targets_1.parseEngineJson)(result.out) : null;
    if (!json) {
        logger.error({ userSub, postingId, err: (result.err || '').slice(-200) }, 'career packet removal failed');
        res.status(502).json({ error: 'the packet could not be removed' });
        return;
    }
    if (json.ok !== true) {
        res.status(PACKET_REFUSAL_STATUS[String(json.code)] || 400).json({ error: String(json.error || 'refused') });
        return;
    }
    logger.info({ userSub, postingId }, 'career packet removed');
    res.json(json);
}
/** Preview this user's generated queue rows whose packet timestamp is at least seven days old. */
async function previewGeneratedPurge(ctx, req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const cutoffAt = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const result = await (0, career_engine_dispatch_1.runCareerCliAwait)(ctx.pool, userSub, ['packet-purge-preview'], {
        CH_PURGE_CUTOFF: cutoffAt,
    });
    if (result.limitReason) {
        (0, career_engine_response_1.rejectEngineStart)(res, { started: false, limitReason: result.limitReason }, 'purge preview');
        return;
    }
    const json = (0, career_targets_1.parseEngineJson)(result.out);
    if (!result.ok || !json) {
        logger.error({ userSub, err: (result.err || '').slice(-200) }, 'career purge preview failed');
        res.status(502).json({ error: 'the Ready queue could not be previewed' });
        return;
    }
    if (json.ok !== true) {
        res.status(400).json({ error: String(json.error || 'preview refused'), code: json.code });
        return;
    }
    res.json(json);
}
/** Permanently purge exactly the previewed old generated rows after an explicit count phrase. */
async function purgeGenerated(ctx, req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const cutoffAt = typeof req.body?.cutoffAt === 'string' ? req.body.cutoffAt : '';
    const expectedCount = Number(req.body?.expectedCount);
    const confirmation = typeof req.body?.confirmation === 'string' ? req.body.confirmation : '';
    const cutoffTime = Date.parse(cutoffAt);
    if (!Number.isFinite(cutoffTime) || cutoffTime > Date.now() - 7 * 24 * 60 * 60 * 1000) {
        res.status(400).json({ error: 'cutoff must be a valid timestamp at least seven days old' });
        return;
    }
    if (!Number.isSafeInteger(expectedCount) || expectedCount < 0
        || confirmation !== `PURGE ${expectedCount}`) {
        res.status(400).json({ error: 'the exact preview count must be confirmed' });
        return;
    }
    const result = await (0, career_engine_dispatch_1.runCareerCliAwait)(ctx.pool, userSub, ['packet-purge'], {
        CH_PURGE_CUTOFF: cutoffAt,
        CH_PURGE_EXPECTED_COUNT: String(expectedCount),
    });
    if (result.limitReason) {
        (0, career_engine_response_1.rejectEngineStart)(res, { started: false, limitReason: result.limitReason }, 'packet purge');
        return;
    }
    const json = (0, career_targets_1.parseEngineJson)(result.out);
    if (!json) {
        logger.error({ userSub, err: (result.err || '').slice(-200) }, 'career packet purge failed');
        res.status(502).json({ error: 'the Ready queue could not be purged' });
        return;
    }
    if (json.ok !== true) {
        const status = json.code === 'count-changed' ? 409 : 400;
        res.status(status).json({ error: String(json.error || 'purge refused'), code: json.code,
            ...(Number.isSafeInteger(json.readyRows) ? { readyRows: json.readyRows } : {}) });
        return;
    }
    logger.info({ userSub, purgedRows: json.purgedReadyRows,
        packetDirectories: json.removedPacketDirectories }, 'career old generated queue purged');
    res.json(json);
}
function setReferral(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const companyId = Number(req.params.id);
    const level = Math.max(0, Math.min(3, Number(req.body?.level) || 0));
    if (!Number.isFinite(companyId)) {
        res.status(400).json({ error: 'bad id' });
        return;
    }
    const db = (0, career_user_store_1.openUserDb)(userSub, false);
    if (!db) {
        res.status(404).json({ error: 'no data' });
        return;
    }
    try {
        const info = db.prepare('UPDATE corpus.companies SET referral=? WHERE id=?')
            .run(level, companyId);
        res.json({ ok: info.changes > 0, level });
    }
    catch (err) {
        logger.error({ err, userSub, companyId }, 'career referral update failed');
        res.status(500).json({ error: 'update failed' });
    }
    finally {
        try {
            db.close();
        }
        catch (err) {
            logger.warn({ err }, 'referral database close failed');
        }
    }
}
/** Read the existing original-owner email update projection without starting a check. */
function getJobUpdates(req, res) {
    const sub = (0, career_user_store_1.callerSub)(req);
    if (!sub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    let db = null;
    try {
        const userDir = (0, career_user_store_1.userPaths)(sub).userDir, state = emailUpdates.read(userDir);
        if (state.events.some((event) => event.needsReview)) {
            db = (0, career_user_store_1.openUserDb)(sub, false);
            emailUpdates.reconcileConfirmations(userDir, db, state);
        }
        res.json(emailUpdates.publicState(state, db));
    }
    catch (_) {
        res.status(500).json({ error: 'Application email state unavailable' });
    }
    finally {
        if (db)
            db.close();
    }
}
function resolveJobUpdate(req, res) {
    const sub = (0, career_user_store_1.callerSub)(req);
    if (!sub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const db = (0, career_user_store_1.openUserDb)(sub, false);
    if (!db) {
        res.status(404).json({ error: 'Your application list is unavailable.' });
        return;
    }
    try {
        const result = emailUpdates.resolve((0, career_user_store_1.userPaths)(sub).userDir, db, req.body?.messageId, req.body?.postingId);
        res.status(result.status).json(result.mail || { error: result.error });
    }
    catch (_) {
        res.status(500).json({ error: 'Could not file the application reply.' });
    }
    finally {
        db.close();
    }
}
/** Preserve the explicit email check and reconciliation under the existing admitted owner's store. */
async function checkJobUpdates(ctx, req, res) {
    const deadline = performance.now() + 45000;
    const sub = (0, career_user_store_1.callerSub)(req);
    if (!sub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const db = (0, career_user_store_1.openUserDb)(sub, false);
    if (!db) {
        res.status(404).json({ error: 'Upload a resume before monitoring application email.' });
        return;
    }
    try {
        const userDir = (0, career_user_store_1.userPaths)(sub).userDir;
        historyArchive.sweepNinetyDayArchive(userDir, db);
        const submissionReconciliation = await require('../lib/career-submission-routes').reconcileCareerSubmissions(ctx, sub);
        res.json({ ...await emailUpdates.check(userDir, db, undefined, undefined, { deadline }), submissionReconciliation });
    }
    catch (_) {
        res.status(500).json({ error: 'Application email check failed' });
    }
    finally {
        db.close();
    }
}
function getHistory(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    const db = (0, career_user_store_1.openUserDb)(userSub);
    try {
        const userDir = (0, career_user_store_1.userPaths)(userSub).userDir;
        res.json(historyArchive.listHistoryView(userDir, db));
    }
    catch (err) {
        logger.error({ err, userSub }, 'career history read failed');
        res.status(500).json({ error: 'history unavailable' });
    }
    finally {
        if (db) {
            try {
                db.close();
            }
            catch { /* ignore */ }
        }
    }
}
function archiveJobsRoute(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const rawIds = Array.isArray(req.body?.postingIds) ? req.body.postingIds : req.body?.postingId != null ? [req.body.postingId] : [];
    const ids = rawIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 2000);
    if (!ids.length) {
        res.status(400).json({ error: 'postingIds required' });
        return;
    }
    const forcedOutcome = req.body?.outcome === 'failed' ? 'failed' : '';
    const db = (0, career_user_store_1.openUserDb)(userSub, false);
    try {
        const userDir = (0, career_user_store_1.userPaths)(userSub).userDir;
        const out = historyArchive.archivePostings(userDir, db, ids, { reason: 'manual', forcedOutcome });
        res.json({ ok: true, ...out });
    }
    catch (err) {
        logger.error({ err, userSub, ids }, 'career archive failed');
        res.status(500).json({ error: 'archive failed' });
    }
    finally {
        if (db) {
            try {
                db.close();
            }
            catch { /* ignore */ }
        }
    }
}
function sweepHistoryRoute(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const db = (0, career_user_store_1.openUserDb)(userSub, false);
    try {
        const userDir = (0, career_user_store_1.userPaths)(userSub).userDir;
        const out = historyArchive.sweepNinetyDayArchive(userDir, db, { force: true });
        res.json({ ok: true, ...out });
    }
    catch (err) {
        logger.error({ err, userSub }, 'career 90-day archive sweep failed');
        res.status(500).json({ error: 'archive sweep failed' });
    }
    finally {
        if (db) {
            try {
                db.close();
            }
            catch { /* ignore */ }
        }
    }
}
/**
 * @description Registers native job-board reads and caller-owned board mutations.
 * @param router - Authenticated Career Hunter router.
 * @param ctx - Kernel context used for asynchronous packet generation.
 * @returns Nothing.
 */
function registerCareerBoardRoutes(router, ctx) {
    (0, career_progress_1.registerCareerProgressRoutes)(router);
    workflowRoutes.register(router, ctx, career_engine_dispatch_1.runCareerCliAsync);
    regenerateRoutes.register(router, { generate: (sub, id, body) => startGeneration(ctx, sub, id, body), runInFlight: careerRunInFlight });
    router.get('/experience-library', (0, career_surface_routes_1.createCareerToolFileHandler)('career-experience-bank.html'));
    router.get('/experience-bank', (req, res) => { const sub = (0, career_user_store_1.callerSub)(req); if (!sub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    } try {
        const bank = experienceBank.read((0, career_user_store_1.userPaths)(sub).userDir);
        res.json(req.query.summary === '1' ? { ...bank, entries: bank.entries.map(({ facts, ...entry }) => entry) } : bank);
    }
    catch (error) {
        res.status(error.status || 503).json({ error: error.message });
    } });
    router.post('/experience-bank', (req, res) => { const sub = (0, career_user_store_1.callerSub)(req); if (!sub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    } try {
        res.json({ ok: true, ...experienceBank.update((0, career_user_store_1.userPaths)(sub).userDir, req.body) });
    }
    catch (error) {
        res.status(error.status || 503).json({ error: error.message });
    } });
    router.get('/history-ui', (0, career_surface_routes_1.createCareerToolFileHandler)('career-history.html'));
    router.get('/history', getHistory);
    router.post('/history/archive', archiveJobsRoute);
    router.post('/history/sweep', sweepHistoryRoute);
    router.get('/jobs', (req, res) => { void getJobs(ctx, req, res); });
    router.get('/jobs/stats', (req, res) => { void getJobStats(ctx, req, res); });
    router.get('/jobs/purge-generated', (req, res) => { void previewGeneratedPurge(ctx, req, res); });
    router.delete('/jobs/purge-generated', (req, res) => { void purgeGenerated(ctx, req, res); });
    router.get('/analytics', getAnalytics);
    router.get('/resume/template', (req, res) => { void serveBlankTemplate(req, res); });
    router.get('/resume', (req, res) => { void serveResumeFile(req, res, Number(req.query.id)); });
    router.post('/jobs/status-batch', (req, res) => { void updateJobStatusBatch(ctx, req, res); });
    router.post('/jobs/:id/status', (req, res) => updateJobStatus(ctx, req, res));
    router.get('/jobs/updates', getJobUpdates);
    router.post('/jobs/updates/check', (req, res) => checkJobUpdates(ctx, req, res));
    router.post('/jobs/updates/resolve', resolveJobUpdate);
    router.get('/jobs/:id', (req, res) => { void getJob(ctx, req, res); });
    jobDetails.register(router, ctx);
    router.post('/jobs/:id/generate', (req, res) => generatePacket(ctx, req, res));
    router.delete('/jobs/:id/packet', (req, res) => { void removePacket(ctx, req, res); });
    router.post('/company/:id/referral', setReferral);
}
/**
 * @description Registers the path-shaped resume alias after static Resume Studio routes.
 * @param router - Authenticated Career Hunter router.
 * @returns Nothing.
 */
function registerCareerResumeAlias(router) {
    router.get('/resume/:id', (req, res) => { void serveResumeFile(req, res, Number(req.params.id)); });
}
