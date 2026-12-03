/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | Extracted caller-scoped recruiter tracker CRUD routes from the route composition root.
 * 2 | maintainer@emeraldcoastsystemsgroup.com   | The tracker opens the caller's own database alone (recruiters never read the shared corpus), and the first write creates it with the engine's own per-user schema (engine/jobhunter/db.py USER_SCHEMA). Add recruiter answered 404 {error:'no data'} for anyone who had not ingested a resume, because openUserDb returns null until the corpus AND the per-user database exist. Guard: tests/career-recruiter-first-write.test.mjs.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.80.27, plan 2026-12-01 sections 4.1 M6 and 4.2 (a) and (c): GET /recruiter-leads lists the recruiter messages the mail check filed (LinkedIn message mails and people's own mail about a role), POST /recruiter-leads/:id adds one to the list or sets it aside (Not a lead); POST /recruiter-import-linkedin takes the messages file of the person's LinkedIn data export once and keeps the conversations that read as recruiters as past contacts. Nothing is sent, nothing on LinkedIn is opened.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.80.24, build 4 of the Career assessment of 2026-12-01 (first slice): GET /recruiter-agencies lists the staffing agencies in the shared job list with their roles in the person's area and the posting each was found through; POST /recruiter-import takes a pasted or uploaded list once, duplicates merged by firm and e-mail; an entry carries where it came from (one kept before reads as its month's list, "June list"), what it places and the person's own jobs at that firm; marking one Contacted sets a follow-up 7 days on unless a date is given. Nothing is sent.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | 1.80.33, CAR-6 part 3: GET /recruiters gives each entry its messages: the mail and LinkedIn messages and notices the mail check kept that are from its own e-mail address or name it in full, newest first, each with a two-line summary and where to open it (lib/career-recruiter-messages.js). Reads only.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | 1.80.31, CAR-6 part 1: openRecruiterDb is exported for the intro note routes (career-recruiter-outreach-routes), which write the note on the caller's own entry.
 * 3 | maintainer@emeraldcoastsystemsgroup.com   | UX audit 2026-11-06 (grade F): after a status change every list answered 500 "unable to open database file" (production journal 05:24:25Z-05:24:47Z, principal admin) and the screen showed 0 of 18 firms. The tracker was the one Career reader that opened a person's store plainly read-only: a store whose header still says WAL (the engine writes in WAL and only switches back at exit) cannot create its -shm on the kernel's read pin. Reads now open it the way openUserDb does (immutable when the owner mount holds no pending WAL), and a tracker write leaves the file in rollback-journal mode so the generation it publishes opens anywhere. Guard: tests/career-recruiter-read-after-write.test.mjs.
 */

/**
 * Caller-owned recruiter tracker routes.
 * @module career-recruiter-routes
 */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import Database from 'better-sqlite3';
import { type Request, type Response, type Router } from 'express';
import { createChildLogger } from '@/shared/logger';
import { callerSub, openCorpusDb, openUserDb, userPaths } from './career-user-store';
import { jobSearchScopeSql, readJobSearchScope } from './career-search-scope';

const sources = require('../lib/career-recruiter-sources');
const store = require('../lib/career-recruiter-store');
const inbound = require('../lib/career-inbound-mail');
const exported = require('../lib/career-linkedin-messages');
const linked = require('../lib/career-recruiter-messages');
const logger = createChildLogger({ module: 'career-recruiter-routes' });
const RECRUITER_FIELDS = new Set([
  'firm', 'bucket', 'website', 'contact_name', 'contact_role', 'contact_link', 'channel',
  'status', 'date_contacted', 'followup_date', 'next_action', 'notes',
  'kind', 'places', 'area', 'source_url', 'source_date', 'contact_email', 'contact_phone',
]);
/** What a new entry may say about where it came from: added by hand, or tracked from the job list. */
const ADD_SOURCES = new Set(['manual', 'job-list']);

/** The engine module that owns the per-user store schema. */
const ENGINE_DB_MODULE = path.resolve(__dirname, '..', 'engine', 'jobhunter', 'db.py');

/**
 * @description The engine's own per-user schema text, so a store created here is the store the
 * engine creates (every statement is CREATE ... IF NOT EXISTS, so a later ingest completes nothing
 * twice). Read from the engine module rather than restated, so the two can never drift.
 * @param file - The engine module to read.
 * @returns The USER_SCHEMA script.
 */
export function engineUserSchema(file: string = ENGINE_DB_MODULE): string {
  const match = /\nUSER_SCHEMA = """([\s\S]*?)"""/.exec(fs.readFileSync(file, 'utf8'));
  if (!match || !/CREATE TABLE IF NOT EXISTS recruiter_firms/.test(match[1])) {
    throw new Error('the engine per-user schema is unavailable');
  }
  return match[1];
}

/**
 * @description Open the caller's own store database for the recruiter tracker. Recruiters live only
 * there and never read the shared corpus, so the corpus is not attached and need not exist. A write
 * creates the database with the engine's schema the first time; a read of a missing one is null.
 * @param userSub - The caller.
 * @param write - Whether this request writes.
 * @returns An open handle, or null for a read before anything was saved.
 */
export function openRecruiterDb(userSub: string, write: boolean): any {
  const { userDb, userDir } = userPaths(userSub);
  if (fs.existsSync(userDb)) return write ? new Database(userDb) : new Database(readSource(userDb), { readonly: true });
  if (!write) return null;
  fs.mkdirSync(userDir, { recursive: true });
  const created = new Database(userDb);
  try { created.exec(engineUserSchema()); } catch (err) { created.close(); fs.rmSync(userDb, { force: true }); throw err; }
  logger.info({ userSub }, 'career user store created by its first recruiter write');
  return created;
}

/**
 * @description Where a read opens the store. The kernel pins a published generation for a read; a
 * file still marked WAL with nothing pending cannot create its -shm there ("unable to open database
 * file"), so it opens immutable, exactly as openUserDb does. A pending WAL is never bypassed.
 * @param userDb - The caller's store file.
 * @returns A filename or file: URI for a read-only open.
 */
export function readSource(userDb: string): string {
  const wal = `${userDb}-wal`;
  const pending = fs.existsSync(wal) && fs.lstatSync(wal).size > 0;
  if (process.env.OSHAL_CAREER_OWNER_MOUNT !== '1' || pending) return userDb;
  return `${pathToFileURL(userDb).href}?immutable=1`;
}

/**
 * @description Leave a store this request wrote in rollback-journal mode, as the engine leaves it at
 * exit, so the generation the kernel publishes from it opens for any reader. A refusal is harmless:
 * the next writer finds the file as it was, and reads still open it immutable.
 * @param db - The open write handle.
 * @returns Nothing.
 */
export function leavePortable(db: any): void {
  try {
    const mode = db.prepare('PRAGMA journal_mode').get();
    if (String(mode?.journal_mode || '').toLowerCase() === 'wal') db.exec('PRAGMA journal_mode = DELETE');
  } catch (err) {
    logger.warn({ err }, 'recruiter store journal mode kept');
  }
}

function listRecruiters(req: Request, res: Response): void {
  const userSub = callerSub(req);
  if (!userSub) { res.status(401).json({ error: 'unauthorized' }); return; }
  const db = openRecruiterDb(userSub, false);
  if (!db) { res.json({ recruiters: [], buckets: [], byStatus: [], empty: true }); return; }
  try {
    const where: string[] = [];
    const args: unknown[] = [];
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const bucket = typeof req.query.bucket === 'string' ? req.query.bucket.trim() : '';
    if (status) { where.push('status = ?'); args.push(status); }
    if (bucket) { where.push('bucket = ?'); args.push(bucket); }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const recruiters = db.prepare(
      `SELECT * FROM recruiter_firms ${whereSql} ORDER BY sort_order, firm`,
    ).all(...args);
    const buckets = (db.prepare(
      "SELECT DISTINCT bucket FROM recruiter_firms WHERE bucket IS NOT NULL AND bucket<>'' ORDER BY bucket",
    ).all() as { bucket: string }[]).map((row) => row.bucket);
    const byStatus = db.prepare(
      "SELECT COALESCE(NULLIF(status,''),'(none)') AS status, COUNT(*) AS n " +
      "FROM recruiter_firms GROUP BY COALESCE(NULLIF(status,''),'(none)') ORDER BY n DESC",
    ).all();
    const jobs = ownJobs(userSub), kept = keptMessages(userSub);
    for (const row of recruiters as Record<string, unknown>[]) {
      row.messages = linked.messagesFor(row, kept);
      row.source_label = sources.sourceLabel(row);
      row.jobs = jobs.get(sources.firmKey(row.firm)) || [];
    }
    res.json({ recruiters, buckets, byStatus });
  } catch (err) {
    logger.error({ err, userSub }, 'career recruiters list failed');
    res.status(500).json({ error: 'read failed' });
  } finally { try { db.close(); } catch (err) { logger.warn({ err }, 'recruiter database close failed'); } }
}

/** Every message the mail check kept for the caller, or none when they cannot be read now. */
function keptMessages(userSub: string): Array<Record<string, unknown>> {
  try {
    return inbound.readLeads(fs, path.join(userPaths(userSub).userDir, inbound.FILE)).leads;
  } catch (err) {
    logger.warn({ err, userSub }, 'recruiter messages unavailable');
    return [];
  }
}

/** The caller's own jobs by firm, or none when the store or the job list cannot be read now. */
function ownJobs(userSub: string): Map<string, unknown[]> {
  let db: any = null;
  try {
    db = openUserDb(userSub, true);
    return db ? store.ownJobsByFirm(db) : new Map();
  } catch (err) {
    logger.warn({ err, userSub }, 'recruiter job links unavailable');
    return new Map();
  } finally { try { db?.close(); } catch { /* a read handle that will not close holds nothing */ } }
}

function addRecruiter(req: Request, res: Response): void {
  const userSub = callerSub(req);
  if (!userSub) { res.status(401).json({ error: 'unauthorized' }); return; }
  const firm = String(req.body?.firm || '').trim();
  if (!firm) { res.status(400).json({ error: 'firm required' }); return; }
  let db: any;
  try { db = openRecruiterDb(userSub, true); } catch (err) {
    logger.error({ err, userSub }, 'career recruiter store could not be opened');
    res.status(500).json({ error: 'your Career store could not be opened' }); return;
  }
  try {
    store.ensureColumns(db);
    const text = (key: string) => String(req.body?.[key] || '').trim().slice(0, 2000);
    const source = ADD_SOURCES.has(text('source')) ? text('source') : 'manual';
    const info = db.prepare(
      `INSERT INTO recruiter_firms
         (firm, bucket, website, contact_name, contact_link, status, source, kind, places, area, source_url, source_date,
          contact_email, sort_order, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,
         (SELECT COALESCE(MAX(sort_order),0)+1 FROM recruiter_firms), datetime('now'))`,
    ).run(
      firm, text('bucket') || (text('kind') === 'agency' ? 'Agency' : 'Other'), text('website'), text('contact_name'),
      text('contact_link'), text('status') || 'To contact', source, text('kind') === 'agency' ? 'agency' : text('kind') === 'in-house' ? 'in-house' : null,
      text('places') || null, text('area') || null, text('source_url') || null, text('source_date') || null, text('contact_email') || null,
    );
    res.status(201).json({ ok: true, id: info.lastInsertRowid });
  } catch (err) {
    logger.error({ err, userSub }, 'career recruiter add failed');
    res.status(500).json({ error: 'add failed' });
  } finally { leavePortable(db); try { db.close(); } catch (err) { logger.warn({ err }, 'recruiter database close failed'); } }
}

function updateRecruiter(req: Request, res: Response): void {
  const userSub = callerSub(req);
  if (!userSub) { res.status(401).json({ error: 'unauthorized' }); return; }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) { res.status(400).json({ error: 'bad id' }); return; }
  const updates = Object.entries(req.body || {}).filter(([key]) => RECRUITER_FIELDS.has(key));
  if (!updates.length) { res.status(400).json({ error: 'no valid fields' }); return; }
  const { userDb } = userPaths(userSub);
  if (!fs.existsSync(userDb)) { res.status(404).json({ error: 'no recruiter saved yet' }); return; }
  const db = openRecruiterDb(userSub, true);
  try {
    store.ensureColumns(db);
    store.keepOrigin(db, id);
    followUpWhenContacted(updates);
    const setSql = `${updates.map(([key]) => `${key}=?`).join(', ')}, updated_at=datetime('now')`;
    const values = updates.map(([, value]) => (value == null ? null : String(value)));
    const info = db.prepare(`UPDATE recruiter_firms SET ${setSql} WHERE id=?`).run(...values, id);
    res.json({ ok: info.changes > 0 });
  } catch (err) {
    logger.error({ err, userSub, id }, 'career recruiter update failed');
    res.status(500).json({ error: 'update failed' });
  } finally { leavePortable(db); try { db.close(); } catch (err) { logger.warn({ err }, 'recruiter database close failed'); } }
}

/**
 * @description Marking a recruiter Contacted records today and sets the follow-up FOLLOW_UP_DAYS on, so Home reminds
 * the person; a date the request gives is kept.
 * @param updates - The request's field changes, extended in place.
 * @returns Nothing.
 */
export function followUpWhenContacted(updates: [string, unknown][]): void {
  const status = updates.find(([key]) => key === 'status');
  if (String(status?.[1] || '') !== 'Contacted') return;
  const today = new Date().toISOString().slice(0, 10);
  if (!updates.some(([key]) => key === 'date_contacted')) updates.push(['date_contacted', today]);
  if (!updates.some(([key]) => key === 'followup_date')) updates.push(['followup_date', sources.dayAfter(today, store.FOLLOW_UP_DAYS)]);
}

/** GET /recruiter-agencies: staffing agencies in the shared job list, in the caller's area, and whether each is kept. */
function listAgencies(req: Request, res: Response): void {
  const userSub = callerSub(req);
  if (!userSub) { res.status(401).json({ error: 'unauthorized' }); return; }
  let corpus: any = null;
  try {
    const { userDir } = userPaths(userSub);
    const scope = readJobSearchScope(userDir);
    corpus = openCorpusDb(true);
    if (!corpus) { res.json({ agencies: [], area: scope?.near || null, unavailable: 'The job list is not ready yet.' }); return; }
    const kept = keptFirms(userSub);
    const agencies = store.agencies(corpus, scope ? jobSearchScopeSql(scope, 'p') : null, Date.now())
      .map((agency: Record<string, unknown>) => ({ ...agency, trackedId: kept.get(sources.firmKey(agency.firm)) ?? null }));
    res.json({ agencies, area: scope ? `${scope.near}, ${scope.radiusMiles} miles${scope.includeRemote ? ', remote included' : ''}` : null,
      newThisWeek: agencies.filter((agency: Record<string, unknown>) => agency.isNew && !agency.trackedId).length });
  } catch (err) {
    logger.error({ err, userSub }, 'career recruiter agencies failed');
    res.status(500).json({ error: 'The agencies could not be read.' });
  } finally { try { corpus?.close(); } catch { /* nothing to release */ } }
}

/** The caller's kept firms by key, with the id of the entry. */
function keptFirms(userSub: string): Map<string, number> {
  const db = openRecruiterDb(userSub, false);
  if (!db) return new Map();
  try {
    return new Map((db.prepare('SELECT id, firm FROM recruiter_firms').all() as { id: number; firm: string }[])
      .map((row) => [sources.firmKey(row.firm), row.id]));
  } finally { db.close(); }
}

/** POST /recruiter-import: a pasted or uploaded list goes in once, duplicates merged by firm and e-mail. */
function importRecruiters(req: Request, res: Response): void {
  const userSub = callerSub(req);
  if (!userSub) { res.status(401).json({ error: 'unauthorized' }); return; }
  let parsed: any;
  try { parsed = sources.parseList(req.body?.text); } catch (err: any) {
    res.status(err?.status || 400).json({ error: err?.message || 'That list could not be read.' }); return;
  }
  const label = String(req.body?.label || '').trim().slice(0, 80) || `Imported ${new Date().toISOString().slice(0, 10)}`;
  let db: any;
  try { db = openRecruiterDb(userSub, true); } catch (err) {
    logger.error({ err, userSub }, 'career recruiter store could not be opened');
    res.status(500).json({ error: 'your Career store could not be opened' }); return;
  }
  try {
    res.json({ ok: true, label, ...store.importEntries(db, parsed, label, new Date().toISOString().slice(0, 10)) });
  } catch (err) {
    logger.error({ err, userSub }, 'career recruiter import failed');
    res.status(500).json({ error: 'import failed' });
  } finally { leavePortable(db); try { db.close(); } catch (err) { logger.warn({ err }, 'recruiter database close failed'); } }
}

/** GET /recruiter-leads: the recruiter messages the mail check filed for the caller, newest first. */
function listLeads(req: Request, res: Response): void {
  const userSub = callerSub(req);
  if (!userSub) { res.status(401).json({ error: 'unauthorized' }); return; }
  try {
    const leads = inbound.publicLeads(inbound.readLeads(fs, path.join(userPaths(userSub).userDir, inbound.FILE)));
    res.json({ leads, newCount: leads.filter((lead: { state: string }) => lead.state === 'new').length });
  } catch (err) {
    logger.error({ err, userSub }, 'career recruiter leads read failed');
    res.status(500).json({ error: 'The messages could not be read.' });
  }
}

/** POST /recruiter-leads/:id {action:'add'|'dismiss'}: keep a lead in the list, or set it aside. Sends nothing. */
function settleLead(req: Request, res: Response): void {
  const userSub = callerSub(req);
  if (!userSub) { res.status(401).json({ error: 'unauthorized' }); return; }
  const action = String(req.body?.action || '');
  if (!['add', 'dismiss'].includes(action)) { res.status(400).json({ error: 'Choose Add to my list or Not a lead.' }); return; }
  const file = path.join(userPaths(userSub).userDir, inbound.FILE), state = inbound.readLeads(fs, file);
  const lead = state.leads.find((row: { id: string }) => row.id === String(req.params.id));
  if (!lead) { res.status(404).json({ error: 'That message is not in your list.' }); return; }
  if (lead.state !== 'new') { res.json({ ok: true, state: lead.state }); return; }
  let db: any = null;
  try {
    if (action === 'add') {
      db = openRecruiterDb(userSub, true);
      store.ensureColumns(db);
      db.prepare(`INSERT INTO recruiter_firms (firm, contact_name, contact_email, contact_link, notes, status, source, source_label, source_url,
        source_date, sort_order, updated_at) VALUES (?,?,?,?,?, 'To contact', ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order),0)+1 FROM recruiter_firms), datetime('now'))`)
        .run(lead.firm || lead.name, lead.name, lead.email || null, lead.link || null, lead.subject || null,
          lead.source === 'linkedin' ? 'linkedin-message' : 'mail', lead.label, lead.link || null, String(lead.date).slice(0, 10));
    }
    lead.state = action === 'add' ? 'added' : 'dismissed';
    inbound.writeLeads(fs, file, state);
    res.json({ ok: true, state: lead.state });
  } catch (err) {
    logger.error({ err, userSub }, 'career recruiter lead could not be settled');
    res.status(500).json({ error: 'That message could not be saved.' });
  } finally { if (db) { leavePortable(db); db.close(); } }
}

/** POST /recruiter-import-linkedin: the messages file of the caller's LinkedIn data export, read once into Recruiters. */
function importLinkedInMessages(req: Request, res: Response): void {
  const userSub = callerSub(req);
  if (!userSub) { res.status(401).json({ error: 'unauthorized' }); return; }
  let found: any;
  try { found = exported.conversations(req.body?.text, Date.now()); } catch (err: any) {
    res.status(err?.status || 400).json({ error: err?.message || 'That file could not be read.' }); return;
  }
  let db: any;
  try { db = openRecruiterDb(userSub, true); } catch (err) {
    logger.error({ err, userSub }, 'career recruiter store could not be opened');
    res.status(500).json({ error: 'your Career store could not be opened' }); return;
  }
  try {
    const parsed = { entries: found.recruiters.map(exported.entry), duplicates: 0, unreadable: 0 };
    const result = store.importEntries(db, parsed, 'LinkedIn messages export', new Date().toISOString().slice(0, 10));
    res.json({ ok: true, conversations: found.conversations, recruiters: found.recruiters.length, added: result.added, merged: result.merged });
  } catch (err) {
    logger.error({ err, userSub }, 'career LinkedIn messages import failed');
    res.status(500).json({ error: 'import failed' });
  } finally { leavePortable(db); try { db.close(); } catch (err) { logger.warn({ err }, 'recruiter database close failed'); } }
}

function deleteRecruiter(req: Request, res: Response): void {
  const userSub = callerSub(req);
  if (!userSub) { res.status(401).json({ error: 'unauthorized' }); return; }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) { res.status(400).json({ error: 'bad id' }); return; }
  const { userDb } = userPaths(userSub);
  if (!fs.existsSync(userDb)) { res.status(404).json({ error: 'no recruiter saved yet' }); return; }
  const db = openRecruiterDb(userSub, true);
  try {
    const info = db.prepare('DELETE FROM recruiter_firms WHERE id=?').run(id);
    res.json({ ok: info.changes > 0 });
  } catch (err) {
    logger.error({ err, userSub, id }, 'career recruiter delete failed');
    res.status(500).json({ error: 'delete failed' });
  } finally { leavePortable(db); try { db.close(); } catch (err) { logger.warn({ err }, 'recruiter database close failed'); } }
}

/**
 * @description Registers caller-owned recruiter tracker CRUD routes.
 * @param router - Authenticated Career Hunter router.
 * @returns Nothing.
 */
export function registerCareerRecruiterRoutes(router: Router): void {
  router.get('/recruiters', listRecruiters);
  router.get('/recruiter-agencies', listAgencies);
  router.post('/recruiter-import', importRecruiters);
  router.get('/recruiter-leads', listLeads);
  router.post('/recruiter-leads/:id', settleLead);
  router.post('/recruiter-import-linkedin', importLinkedInMessages);
  router.post('/recruiters', addRecruiter);
  router.post('/recruiters/:id', updateRecruiter);
  router.delete('/recruiters/:id', deleteRecruiter);
}
