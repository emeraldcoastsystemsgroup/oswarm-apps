"use strict";
/**
 * CHANGE LOG
 * 21 | maintainer@emeraldcoastsystemsgroup.com | 1.81.5: sort owner-pinned postings to the top of browse results via `boardState.sortPinnedFirst()`.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Apply original-owner Not interested preferences to open search before pagination.
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Serve the corpus-only browse feed so a signed-in account without an indexed resume can still search the openings.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Return closed location and index-readiness refusals without logging coordinates; initialize the geographic index only for radius requests.
 * 20 | maintainer@emeraldcoastsystemsgroup.com | Add original-owner saved stars, selected-job preparation and explicit queue/status views, with conservative submission-email receipts.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.resetBrowseIndexState = resetBrowseIndexState;
exports.ensureBrowseIndex = ensureBrowseIndex;
exports.registerCareerBrowseRoutes = registerCareerBrowseRoutes;
const logger_1 = require("@/shared/logger");
const career_browse_feed_1 = require("./career-browse-feed");
const career_geo_1 = require("./career-geo");
const career_user_store_1 = require("./career-user-store");
const boardState = require('../lib/career-board-state');
const pay = require('../lib/career-pay');
const logger = (0, logger_1.createChildLogger)({ module: 'career-browse-routes' });
/**
 * The covering index the keyword search plans against. `(active, title)` is what lets
 * `SELECT id ... WHERE active=1 AND title LIKE ?` scan title keys instead of 2GB of rows.
 * It also ships in the engine's CORPUS_SCHEMA, so a corpus built or refreshed by the Python
 * engine already has it; this exists for stores ingested before it was added.
 */
const BROWSE_INDEXES = [
    {
        name: career_browse_feed_1.CAREER_GEO_INDEX,
        sql: 'CREATE INDEX IF NOT EXISTS corpus.idx_corpus_geo ON postings_corpus(active, lat, lon, city)',
    },
    {
        name: 'idx_corpus_browse',
        sql: 'CREATE INDEX IF NOT EXISTS corpus.idx_corpus_browse ON postings_corpus(active, title)',
    },
    {
        // The DEFAULT view's ordering. Without it, newest-first is served by idx_corpus_active
        // and then sorted -- a temp B-tree over the whole active set to return one page,
        // measured at 26s on the live corpus.
        name: 'idx_corpus_active_seen',
        sql: 'CREATE INDEX IF NOT EXISTS corpus.idx_corpus_active_seen '
            + 'ON postings_corpus(active, first_seen_at DESC)',
    },
    {
        // "Highest salary" over the whole corpus. Expression index; it must match the sort
        // key BROWSE_SORT_MAP emits or the planner falls back to sorting the active set.
        name: 'idx_corpus_pay',
        sql: 'CREATE INDEX IF NOT EXISTS corpus.idx_corpus_pay '
            + 'ON postings_corpus(active, COALESCE(salary_max,salary_min,0) DESC)',
    },
    {
        // The same, for callers that narrow to the tracked lane (lane=target).
        name: 'idx_corpus_lane_seen',
        sql: 'CREATE INDEX IF NOT EXISTS corpus.idx_corpus_lane_seen '
            + 'ON postings_corpus(active, target_role, first_seen_at DESC)',
    },
];
/**
 * The full-text index, built separately from the plain indexes above because it is the
 * expensive one: 62s over 1.59M postings. Created and populated at most once per process,
 * and only when it is missing -- a request that arrives mid-build simply searches through
 * the LIKE fallback until it lands.
 */
const FULLTEXT_SQL = [
    "CREATE VIRTUAL TABLE IF NOT EXISTS corpus.postings_fts USING fts5("
        + "title, description, content='postings_corpus', content_rowid='id', tokenize='unicode61')",
    // The triggers FIRST, then the backfill: an external-content FTS table does not follow
    // its content table, so without them everything ingested after the build is invisible to
    // search. Creating them before the rebuild means a posting arriving mid-build is indexed
    // by the trigger rather than missed between the two statements.
    "CREATE TRIGGER IF NOT EXISTS corpus.postings_fts_insert AFTER INSERT ON postings_corpus"
        + " BEGIN INSERT INTO postings_fts(rowid, title, description)"
        + " VALUES (new.id, new.title, new.description); END",
    "CREATE TRIGGER IF NOT EXISTS corpus.postings_fts_delete AFTER DELETE ON postings_corpus"
        + " BEGIN INSERT INTO postings_fts(postings_fts, rowid, title, description)"
        + " VALUES ('delete', old.id, old.title, old.description); END",
    "CREATE TRIGGER IF NOT EXISTS corpus.postings_fts_update AFTER UPDATE ON postings_corpus"
        + " BEGIN INSERT INTO postings_fts(postings_fts, rowid, title, description)"
        + " VALUES ('delete', old.id, old.title, old.description);"
        + " INSERT INTO postings_fts(rowid, title, description)"
        + " VALUES (new.id, new.title, new.description); END",
    "INSERT INTO corpus.postings_fts(postings_fts) VALUES('rebuild')",
];
/** Process-local: 'ready' once seen or built, 'unavailable' once a build attempt has failed. */
let browseIndexState = 'unknown';
/**
 * @description Resets the cached index state. Test-only seam so a guard can drive both the
 *   already-present and the must-be-built paths in one process.
 * @returns Nothing.
 */
function resetBrowseIndexState() {
    browseIndexState = 'unknown';
}
/**
 * @description Makes sure the keyword search has its covering index, at most once per process and
 *   only when a keyword search is actually requested.
 *
 *   The presence check runs on the caller's read-only handle, so the common path never opens the
 *   shared corpus for writing. Only a corpus that predates the index takes the write path, and a
 *   failure there is logged and remembered rather than raised: the search still returns correct
 *   rows without the index, just by scanning, and a busy nightly ingest must not turn a browse into
 *   a 500.
 * @param db - The caller's read-only corpus handle.
 * @returns True when the index is present and the search can plan against it.
 */
function ensureBrowseIndex(db, geographic = false) {
    if (!geographic && browseIndexState !== 'unknown')
        return browseIndexState === 'ready';
    let missing = [];
    try {
        const present = new Set(db.prepare("SELECT name FROM corpus.sqlite_master WHERE type='index'").all().map((row) => row.name));
        missing = BROWSE_INDEXES.filter((index) => (geographic || index.name !== career_browse_feed_1.CAREER_GEO_INDEX) && !present.has(index.name));
        if (!missing.length) {
            browseIndexState = 'ready';
            return true;
        }
    }
    catch (err) {
        logger.warn({ err }, 'career browse index probe failed');
        browseIndexState = 'unavailable';
        return false;
    }
    const started = Date.now();
    const writable = (0, career_user_store_1.openCorpusDb)(false);
    if (!writable) {
        browseIndexState = 'unavailable';
        return false;
    }
    try {
        for (const index of missing)
            writable.exec(index.sql);
        // The FTS table is checked separately: its absence is normal on a corpus built before
        // it existed, and building it is a minute of work rather than a few seconds.
        const fts = writable.prepare("SELECT 1 AS ok FROM corpus.sqlite_master WHERE type='table' AND name='postings_fts'").get();
        if (!fts?.ok) {
            const ftsStarted = Date.now();
            for (const statement of FULLTEXT_SQL)
                writable.exec(statement);
            logger.info({ ms: Date.now() - ftsStarted }, 'career full-text index built');
        }
        browseIndexState = 'ready';
        logger.info({ ms: Date.now() - started, built: missing.map((index) => index.name) }, 'career browse indexes created');
        return true;
    }
    catch (err) {
        // Correctness does not depend on these -- only latency does. Say so once and move on.
        logger.warn({ err, ms: Date.now() - started }, 'career browse indexes unavailable; searches will scan');
        browseIndexState = 'unavailable';
        return false;
    }
    finally {
        try {
            writable.close();
        }
        catch (err) {
            logger.warn({ err }, 'career browse index handle close failed');
        }
    }
}
/**
 * @description Serves one page of the corpus-only browse feed.
 * @param req - Authenticated request carrying the browse filters.
 * @param res - Response receiving the page, or `{ empty: true }` before any ingest has run.
 * @returns Nothing.
 */
function getBrowse(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const query = req.query;
    let location;
    try {
        location = (0, career_geo_1.resolveCareerLocation)(query);
    }
    catch (err) {
        if (err instanceof career_geo_1.CareerLocationError) {
            res.status(400).json({ error: err.code, code: err.code, message: err.message });
            return;
        }
        throw err;
    }
    const db = (0, career_user_store_1.openCorpusDb)();
    if (!db) {
        res.json({ jobs: [], browse: true, empty: true, location });
        return;
    }
    const started = Date.now();
    try {
        ensureBrowseIndex(db, !!location);
        const exclusions = require('../lib/career-job-feedback').read((0, career_user_store_1.userPaths)(userSub).userDir);
        const result = { ...(0, career_browse_feed_1.fetchBrowsePage)(db, query, exclusions), exclusions };
        const saved = boardState.readBoardState((0, career_user_store_1.userPaths)(userSub).userDir);
        result.jobs = boardState.sortPinnedFirst(result.jobs.map(job => boardState.decorateJob(saved, job)));
        logger.info({
            userSub,
            searched: !!result.pooled,
            sort: query.sort || 'recent',
            per: result.per,
            page: result.page,
            rows: result.jobs.length,
            ms: Date.now() - started,
        }, 'career browse feed served');
        res.json(result);
    }
    catch (err) {
        if (err instanceof career_geo_1.CareerLocationError || err instanceof career_browse_feed_1.CareerGeoIndexUnavailable || err instanceof pay.PayRangeError) {
            logger.warn({ userSub, code: err.code, ms: Date.now() - started }, 'career browse request refused');
            res.status(err.status).json({ error: err.code, code: err.code, message: err.message });
            return;
        }
        logger.error({ userSub, code: 'career_browse_read_failed', ms: Date.now() - started }, 'career browse read failed');
        res.status(500).json({ error: 'read failed' });
    }
    finally {
        try {
            db.close();
        }
        catch (err) {
            logger.warn({ err }, 'career browse database close failed');
        }
    }
}
/**
 * @description Registers the authenticated corpus-only browse feed.
 * @param router - Authenticated Career Hunter router.
 * @returns Nothing.
 */
function registerCareerBrowseRoutes(router) {
    router.get('/browse', getBrowse);
}
