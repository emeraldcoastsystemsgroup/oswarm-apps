"use strict";
/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.31, CAR-6 part 1 (the owner, 2026-12-01: an intro written for each recruiter, a control that copies it and the profile link to open): GET /recruiter-outreach says what the note is written from (the travel told to recruiters, the résumé link, the "open to" sentence of the person's criteria) and where the résumé link's check stands; POST /recruiter-outreach saves the two note settings; POST /recruiter-outreach/check reads the résumé link through the kernel's public page reader when the installation offers one (ctx.web.read), or keeps the person's word that the link shows their current résumé; POST /recruiters/:id/intro writes the entry's note from the person's own record and criteria (refused until the link's check holds) or keeps the person's own wording (plain ASCII, at most 300 characters). Nothing is sent and no LinkedIn page is opened by Career.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.32, CAR-6 part 2: POST /recruiter-find runs the recruiter finder now (Find recruiters now), or for the weekly schedule only when the person turned on Find recruiters for me every week ({scheduled:true} answers at once otherwise). It searches through the kernel's web search (ctx.web.search) from the person's own record and area, adds at most 20 people who are not in the list yet, each with the intro note when the résumé link's check holds, and keeps what the run did; an installation whose kernel does not offer the search says so. POST /recruiter-outreach also keeps the weekly switch, and GET /recruiter-outreach says whether it is on, what the last run did and whether this installation can search.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Review 1309: a LinkedIn résumé address requires the person's
 * word even when the installation offers a reader; the route never fetches that page.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Preserve newer settings during Finder and link checks. Respect weekly opt-out before saving results.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerCareerRecruiterOutreachRoutes = registerCareerRecruiterOutreachRoutes;
/**
 * The intro note a person sends a recruiter, and what it is written from.
 * @module career-recruiter-outreach-routes
 */
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const logger_1 = require("@/shared/logger");
const career_user_store_1 = require("./career-user-store");
const career_search_scope_1 = require("./career-search-scope");
const career_recruiter_routes_1 = require("./career-recruiter-routes");
const intro = require('../lib/career-recruiter-intro');
const outreach = require('../lib/career-recruiter-outreach');
const store = require('../lib/career-recruiter-store');
const answers = require('../lib/career-apply-answers');
const finder = require('../lib/career-recruiter-find');
const logger = (0, logger_1.createChildLogger)({ module: 'career-recruiter-outreach-routes' });
/** The record's size ceiling (profile.py's 4 MiB). */
const MAX_RECORD = 4 * 1024 * 1024;
/** @description The person's career_db.json, or null when none is saved; a link or an oversized file is refused. */
function recordOf(dir) {
    const file = path_1.default.join(dir, 'career_db.json');
    let stat;
    try {
        stat = fs_1.default.lstatSync(file);
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return null;
        throw error;
    }
    if (!stat.isFile() || stat.size > MAX_RECORD)
        throw Object.assign(new Error('Your Career record could not be read.'), { status: 503 });
    return JSON.parse(fs_1.default.readFileSync(file, 'utf8'));
}
/**
 * @description Everything the note is written from, read from the caller's own folder: the record, the Saved answers,
 * the Matching area and the note settings.
 * @param dir - The caller's own folder.
 * @param now - Milliseconds.
 * @returns The facts, the settings and the check's state.
 */
function sourcesOf(dir, now) {
    const settings = outreach.read(fs_1.default, dir), saved = answers.read(dir), careerDb = recordOf(dir);
    let area = null;
    try {
        area = (0, career_search_scope_1.readJobSearchScope)(dir);
    }
    catch (err) {
        logger.warn({ err }, 'matching area unreadable for the intro note');
    }
    const travel = settings.travel || (intro.TRAVEL.includes(saved.standing?.travel) ? saved.standing.travel : '');
    const facts = intro.factsOf({ careerDb, saved: saved.answers, area, travel, resumeLink: settings.resumeLink, now });
    return { settings, facts, travel, check: outreach.checkState(settings.check, facts.link, facts.latest, now) };
}
/** GET /recruiter-outreach: what the note is written from and where the résumé link's check stands. */
function readOutreach(ctx) {
    return (req, res) => {
        const userSub = (0, career_user_store_1.callerSub)(req);
        if (!userSub) {
            res.status(401).json({ error: 'unauthorized' });
            return;
        }
        try {
            const { settings, facts, travel, check } = sourcesOf((0, career_user_store_1.userPaths)(userSub).userDir, Date.now());
            res.json({ travel, travelSaved: settings.travel, resumeLink: facts.link, resumeLinkSaved: settings.resumeLink, openTo: facts.openTo,
                check, careerReads: typeof ctx?.web?.read === 'function', travelChoices: intro.TRAVEL,
                careerSearches: typeof ctx?.web?.search === 'function', findWeekly: settings.findWeekly === true, lastFind: settings.lastFind || null });
        }
        catch (err) {
            logger.error({ err, userSub }, 'career recruiter note settings read failed');
            res.status(err?.status || 500).json({ error: 'Your note settings could not be read.' });
        }
    };
}
/** POST /recruiter-outreach {travel?, resumeLink?}: save the travel told to recruiters and the résumé link; empty clears one. */
function saveOutreach(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const body = req.body || {}, dir = (0, career_user_store_1.userPaths)(userSub).userDir;
    if ('travel' in body && body.travel !== '' && !intro.TRAVEL.includes(body.travel)) {
        res.status(400).json({ error: 'Choose the travel you tell recruiters from the list.' });
        return;
    }
    const link = typeof body.resumeLink === 'string' ? body.resumeLink.trim() : undefined;
    if (link && !intro.resumeLinkOf(null, link)) {
        res.status(400).json({ error: 'Give the full web address of your résumé, starting https://, in plain letters.' });
        return;
    }
    try {
        const settings = outreach.read(fs_1.default, dir);
        if ('travel' in body)
            settings.travel = body.travel;
        if (link !== undefined)
            settings.resumeLink = link;
        if (typeof body.findWeekly === 'boolean')
            settings.findWeekly = body.findWeekly;
        outreach.write(fs_1.default, dir, settings);
        res.json({ ok: true });
    }
    catch (err) {
        logger.error({ err, userSub }, 'career recruiter note settings save failed');
        res.status(500).json({ error: 'Your note settings could not be saved.' });
    }
}
/** POST /recruiter-outreach/check {confirm?}: Career reads the résumé link, or keeps the person's word that it is current. */
function checkLink(ctx) {
    return async (req, res) => {
        const userSub = (0, career_user_store_1.callerSub)(req);
        if (!userSub) {
            res.status(401).json({ error: 'unauthorized' });
            return;
        }
        const dir = (0, career_user_store_1.userPaths)(userSub).userDir, now = Date.now();
        try {
            const { settings, facts } = sourcesOf(dir, now);
            if (!facts.link) {
                res.status(409).json({ error: 'Add the web address of your résumé first.' });
                return;
            }
            const reader = ctx?.web?.read;
            const linkedIn = outreach.isLinkedIn(facts.link);
            if (req.body?.confirm !== true && (typeof reader !== 'function' || linkedIn)) {
                const reason = linkedIn ? 'Career does not read LinkedIn pages.' : 'This installation does not let Career open web pages.';
                res.status(409).json({ error: `${reason} Open your résumé link; if it shows your current résumé, press "It shows my current résumé".`, manual: true });
                return;
            }
            const outcome = req.body?.confirm === true ? { ok: true, reason: 'You said this link shows your current résumé.' }
                : await outreach.verify(reader, facts.link, facts.latest);
            const checked = outreach.checkOf(req.body?.confirm === true ? 'you' : 'career', outcome, facts.link, facts.latest, now);
            const completed = Date.now(), current = sourcesOf(dir, completed);
            if (checked.stamp !== outreach.stampOf(current.facts.link, current.facts.latest)) {
                res.status(409).json({ error: 'Your résumé link or latest role changed during the check. Check the current link again.' });
                return;
            }
            if (JSON.stringify(current.settings.check) === JSON.stringify(settings.check)) {
                current.settings.check = checked;
                outreach.write(fs_1.default, dir, current.settings);
            }
            res.json({ ok: true, check: outreach.checkState(current.settings.check, current.facts.link, current.facts.latest, completed) });
        }
        catch (err) {
            logger.error({ err, userSub }, 'career resume link check failed');
            res.status(500).json({ error: 'The check could not be saved. Try again.' });
        }
    };
}
/** POST /recruiters/:id/intro {text?}: write the entry's note from the record and criteria, or keep the person's own wording. */
function writeIntro(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id)) {
        res.status(400).json({ error: 'bad id' });
        return;
    }
    const dir = (0, career_user_store_1.userPaths)(userSub).userDir;
    let db = null;
    try {
        const { facts, check } = sourcesOf(dir, Date.now());
        db = (0, career_recruiter_routes_1.openRecruiterDb)(userSub, true);
        if (!db) {
            res.status(404).json({ error: 'That recruiter is not in your list.' });
            return;
        }
        store.ensureColumns(db);
        const row = db.prepare('SELECT id, contact_name FROM recruiter_firms WHERE id=?').get(id);
        if (!row) {
            res.status(404).json({ error: 'That recruiter is not in your list.' });
            return;
        }
        const own = typeof req.body?.text === 'string';
        if (!own && check.state !== 'ok') {
            res.status(409).json({ error: check.reason, check });
            return;
        }
        const out = own ? intro.ownNote(req.body.text) : intro.writeNote(facts, row);
        if (!out.ok) {
            res.status(out.code === 'too_long' ? 400 : 409).json({ error: out.reason, code: out.code });
            return;
        }
        store.keepOrigin(db, id);
        db.prepare("UPDATE recruiter_firms SET intro_note=?, intro_at=datetime('now'), updated_at=datetime('now') WHERE id=?").run(out.note, id);
        res.json({ ok: true, note: out.note, length: out.note.length, changed: out.changed === true });
    }
    catch (err) {
        logger.error({ err, userSub, id }, 'career recruiter intro note failed');
        res.status(err?.status || 500).json({ error: 'The note could not be saved. Try again.' });
    }
    finally {
        if (db) {
            (0, career_recruiter_routes_1.leavePortable)(db);
            db.close();
        }
    }
}
/** @description What the finder may use besides the record: the employers of the person's kept jobs near them and the agencies near them. */
function placesOf(userSub, area) {
    let own = null, corpus = null;
    try {
        const areaSql = area ? (0, career_search_scope_1.jobSearchScopeSql)(area, 'p') : null;
        own = (0, career_user_store_1.openUserDb)(userSub, true);
        const employers = own ? store.ownEmployers(own, areaSql, 2) : [];
        corpus = (0, career_user_store_1.openCorpusDb)(true);
        const agencies = corpus ? store.agencies(corpus, areaSql, Date.now()).filter((agency) => agency.inArea > 0)
            .map((agency) => agency.firm) : [];
        return { employers, agencies };
    }
    catch (err) {
        logger.warn({ err, userSub }, 'recruiter finder ran without the job list');
        return { employers: [], agencies: [] };
    }
    finally {
        try {
            own?.close();
            corpus?.close();
        }
        catch { /* read handles hold nothing */ }
    }
}
/** POST /recruiter-find {scheduled?}: find recruiters now, or for the weekly schedule when the person turned it on. */
function findRecruiters(ctx) {
    return async (req, res) => {
        const userSub = (0, career_user_store_1.callerSub)(req);
        if (!userSub) {
            res.status(401).json({ error: 'unauthorized' });
            return;
        }
        const dir = (0, career_user_store_1.userPaths)(userSub).userDir, started = Date.now();
        let db = null;
        try {
            const scheduled = req.body?.scheduled === true;
            if (scheduled && !outreach.read(fs_1.default, dir).findWeekly) {
                res.json({ ok: true, skipped: 'off' });
                return;
            }
            const web = ctx?.web;
            if (typeof web?.search !== 'function') {
                res.status(409).json({ error: 'This installation does not let Career search the web yet, so it cannot find recruiters for you. Import a list or add them by hand.', unavailable: true });
                return;
            }
            let area = null;
            try {
                area = (0, career_search_scope_1.readJobSearchScope)(dir);
            }
            catch {
                area = null;
            }
            const searches = finder.searchesOf({ careerDb: recordOf(dir), area, ...placesOf(userSub, area) });
            if (!searches.length) {
                res.status(409).json({ error: 'Your Career record has no title or skill to search with yet. Add your work history on My résumé.' });
                return;
            }
            db = (0, career_recruiter_routes_1.openRecruiterDb)(userSub, true);
            store.ensureColumns(db);
            const existing = db.prepare('SELECT firm, contact_name, contact_email, contact_link FROM recruiter_firms').all();
            const run = await finder.find({ search: web.search, read: typeof web.read === 'function' ? web.read : null }, searches, existing, started, Date.now);
            const { settings, facts, check } = sourcesOf(dir, Date.now());
            if (scheduled && !settings.findWeekly) {
                res.json({ ok: true, skipped: 'off' });
                return;
            }
            for (const who of run.found) {
                const note = check.state === 'ok' ? intro.writeNote(facts, who) : null;
                if (note?.ok)
                    who.intro_note = note.note;
            }
            const today = new Date(started).toISOString().slice(0, 10);
            const ids = store.addFound(db, run.found, today);
            const lastFind = { at: new Date(started).toISOString(), searched: run.searched, failed: run.failed, added: ids.length, scheduled };
            const previousStart = Date.parse(settings.lastFind?.at || '');
            if (!Number.isFinite(previousStart) || previousStart <= started) {
                settings.lastFind = lastFind;
                outreach.write(fs_1.default, dir, settings);
            }
            res.json({ ok: true, ...lastFind, ids, notes: check.state === 'ok' });
        }
        catch (err) {
            logger.error({ err, userSub }, 'career recruiter finder failed');
            res.status(err?.status || 500).json({ error: 'Finding recruiters stopped before it finished. Check your list, then try again.' });
        }
        finally {
            if (db) {
                (0, career_recruiter_routes_1.leavePortable)(db);
                db.close();
            }
        }
    };
}
/**
 * @description Registers the intro note routes on the authenticated Career router.
 * @param router - The Career router.
 * @param ctx - The kernel's application context (its public page reader, when offered).
 * @returns Nothing.
 */
function registerCareerRecruiterOutreachRoutes(router, ctx) {
    const kernel = (ctx || {});
    router.get('/recruiter-outreach', readOutreach(kernel));
    router.post('/recruiter-outreach', saveOutreach);
    router.post('/recruiter-outreach/check', checkLink(kernel));
    router.post('/recruiters/:id/intro', writeIntro);
    router.post('/recruiter-find', findRecruiters(kernel));
}
//# sourceMappingURL=career-recruiter-outreach-routes.js.map