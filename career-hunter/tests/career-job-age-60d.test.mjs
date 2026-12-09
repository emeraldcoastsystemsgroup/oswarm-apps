/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | Verify the 60-day job archive rule end-to-end across career-job-age.js, board/browse/insights/recruiter/native readers, generate/approve/start/goOn/batch/apply-for-me refusals, Python closures.archive_stale_postings + match.py, and posted_age_label / prepared_at decoration.
 * 2   | maintainer@emeraldcoastsystemsgroup.com | 1.81.3: verify resume_generated_at is preserved and cover_stale_day stays false on earlier-day packets.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRouter, loadCompiledModules } from './helpers/career-route-harness.mjs';
import { applyHarness, writeLetter } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const jobAge = require('../lib/career-job-age.js');
const companySent = require('../lib/career-company-sent.js');
const forMe = require('../lib/career-apply-for-me.js');
const recruiterStore = require('../lib/career-recruiter-store.js');
const browseFeed = require('../routes/career-browse-feed.js');
const boardFeed = require('../routes/career-board-feed.js');
const insights = require('../routes/career-insights.js');

class SqliteAdapter {
  constructor(filename, options = {}) {
    this.db = new DatabaseSync(filename, { readOnly: Boolean(options.readonly), enableForeignKeyConstraints: true });
  }
  exec(sql) { this.db.exec(sql); return this; }
  prepare(sql) {
    const stmt = this.db.prepare(sql);
    stmt.setAllowBareNamedParameters(true);
    return { get: (...a) => stmt.get(...a), all: (...a) => stmt.all(...a), run: (...a) => stmt.run(...a) };
  }
  pragma(sql) { return this.prepare(`PRAGMA ${sql}`).all(); }
  close() { this.db.close(); }
}

const DAY_MS = 86_400_000;
const daysAgoDate = (n, nowMs = Date.now()) => new Date(nowMs - n * DAY_MS).toISOString().slice(0, 10);
const daysAgoIso = (n, nowMs = Date.now()) => new Date(nowMs - n * DAY_MS).toISOString();

const engineDbSource = readFileSync(new URL('../engine/jobhunter/db.py', import.meta.url), 'utf8');
const extractSchema = (name) => engineDbSource.match(new RegExp(`\\n${name}\\s*=\\s*"""([\\s\\S]*?)"""`))[1];
const extractInsightsIndex = () => {
  const block = engineDbSource.match(/\nINSIGHTS_INDEX_SQL = \(([\s\S]*?)\n\)/)[1];
  return [...block.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join('');
};

const root = mkdtempSync(join(tmpdir(), 'career-age60-'));
const prevStore = process.env.JOBHUNTER_STORE_ROOT;
const prevMount = process.env.OSHAL_CAREER_OWNER_MOUNT;
process.env.JOBHUNTER_STORE_ROOT = root;
process.env.OSHAL_CAREER_OWNER_MOUNT = '1';

const router = createRouter();
const { modules } = loadCompiledModules({
  board: 'routes/career-board-routes.js',
  nativeRead: 'lib/native-career-read.js',
  store: 'routes/career-user-store.js',
}, {
  'better-sqlite3': SqliteAdapter,
  'express': { Router: () => router },
  './career-authorization': { registerCareerAuthorization() {} },
  './career-autofill-routes': { loadAutofillProfile: async () => ({}) },
  './career-engine-dispatch': {
    runCareerCliAsync: async () => ({ started: true }),
    runCareerCliAwait: async () => ({ ok: true, out: '{}' }),
  },
  './career-engine-runner': {
    nativeEngineRunStatus: async () => null,
    nativeRunInProgress: async () => false,
    tryAcquireRun: () => ({ status: 'ok' }),
    releaseRun: () => {},
  },
});

const pool = {
  async query(sql) {
    if (/remote_only/i.test(sql)) return { rows: [{ remote_only: false }] };
    return { rows: [] };
  },
};
modules.board.registerCareerBoardRoutes(router, { pool });

function callRoute(method, urlPath, body = {}, sub = 'owner-age') {
  const parsed = new URL(urlPath, 'http://fixture.test');
  const found = router.find(method, parsed.pathname);
  assert.ok(found, `${method} ${urlPath}`);
  return new Promise((resolve, reject) => {
    const out = { status: 200 };
    const res = {
      status(n) { out.status = n; return res; },
      setHeader() {},
      json(json) { resolve({ ...out, json }); return res; },
    };
    Promise.resolve(found.handler({
      method, oidc: { user: { sub } }, params: found.params,
      body, query: Object.fromEntries(parsed.searchParams), headers: {},
    }, res)).catch(reject);
  });
}

function seedFixtureStore() {
  const paths = modules.store.userPaths('owner-age');
  mkdirSync(dirname(paths.corpusDb), { recursive: true });
  mkdirSync(paths.userDir, { recursive: true });

  const nowMs = Date.now();
  const d0 = daysAgoDate(0, nowMs);
  const d12 = daysAgoDate(12, nowMs);
  const d60 = daysAgoDate(60, nowMs);
  const d61 = daysAgoDate(61, nowMs);
  const d90 = daysAgoDate(90, nowMs);

  const corpus = new SqliteAdapter(paths.corpusDb);
  corpus.exec(extractSchema('CORPUS_SCHEMA').replaceAll('corpus.', ''));
  corpus.exec(extractInsightsIndex().replaceAll('corpus.', ''));
  corpus.exec(`INSERT INTO companies(id, name) VALUES
    (1, 'Northwind Fabricators'), (2, 'Pinecrest Logistics'), (3, 'Cedarline Staffing')`);
  corpus.exec(`INSERT INTO postings_corpus
    (id, company_id, ats_job_id, title, url, description, location, state, city, active, target_role, posted_date, first_seen_at) VALUES
    (201, 1, 'nw-201', 'Systems Lead Day 60', 'https://nw.example/201', 'Role description 201', 'Austin, TX', 'TX', 'Austin', 1, 1, '${d60}', '${daysAgoIso(60, nowMs)}'),
    (202, 1, 'nw-202', 'Systems Lead Day 61 Posted', 'https://nw.example/202', 'Role description 202', 'Austin, TX', 'TX', 'Austin', 1, 1, '${d61}', '${daysAgoIso(5, nowMs)}'),
    (203, 2, 'pl-203', 'Undated Day 61 FirstSeen', 'https://pl.example/203', 'Role description 203', 'Dallas, TX', 'TX', 'Dallas', 1, 1, NULL, '${daysAgoIso(61, nowMs)}'),
    (204, 2, 'pl-204', 'Applied Role Day 90', 'https://pl.example/204', 'Role description 204', 'Dallas, TX', 'TX', 'Dallas', 1, 1, '${d90}', '${daysAgoIso(90, nowMs)}'),
    (205, 3, 'cs-205', 'Fresh Role Day 12', 'https://cs.example/205', 'Role description 205', 'Tampa, FL', 'FL', 'Tampa', 1, 1, '${d12}', '${daysAgoIso(12, nowMs)}'),
    (206, 3, 'cs-206', 'Undated Day 60 FirstSeen', 'https://cs.example/206', 'Role description 206', 'Tampa, FL', 'FL', 'Tampa', 1, 1, NULL, '${daysAgoIso(60, nowMs)}'),
    (207, 1, 'nw-207', 'Queued Role Day 61', 'https://nw.example/207', 'Role description 207', 'Austin, TX', 'TX', 'Austin', 1, 1, '${d61}', '${daysAgoIso(61, nowMs)}'),
    (208, 1, 'nw-208', 'Today Role Day 0', 'https://nw.example/208', 'Role description 208', 'Austin, TX', 'TX', 'Austin', 1, 1, '${d0}', '${daysAgoIso(0, nowMs)}')`);
  corpus.close();

  const folder205 = join(paths.userDir, 'applications', 'Cedarline_Staffing__205');
  mkdirSync(folder205, { recursive: true });
  writeFileSync(join(folder205, 'application.json'), JSON.stringify({
    posting_id: 205, company: 'Cedarline Staffing', title: 'Fresh Role Day 12',
    generated: { resume: {}, cover: { greeting: 'Hi,', paragraphs: ['Body'], closing: 'Best,' } },
    profile_snapshot: { profile: { name: 'Pat Sample' } },
  }));
  writeLetter(folder205, nowMs - 2 * DAY_MS);

  writeFileSync(join(paths.userDir, 'career_db.json'), JSON.stringify({
    profile: { name: 'Pat Sample', email: 'pat@example.test' },
    roles: [{ title: 'Lead Engineer', org: 'Sample Works', start: '2021-01', end: null, deliverables: ['Built platform'] }],
  }));
  writeFileSync(join(paths.userDir, 'job-board-state.json'), JSON.stringify({
    version: 1,
    jobs: {
      201: { favorite: true, savedAt: daysAgoIso(2, nowMs) },
      202: { favorite: true, savedAt: daysAgoIso(2, nowMs) },
      203: { favorite: true, savedAt: daysAgoIso(2, nowMs) },
      205: { favorite: true, savedAt: daysAgoIso(1, nowMs), phase: 'ready', completedAt: daysAgoIso(2, nowMs) },
      207: { favorite: true, workflowEnteredAt: daysAgoIso(1, nowMs) },
    },
  }));

  const db = new SqliteAdapter(paths.userDb);
  db.exec(extractSchema('USER_SCHEMA'));
  require('../lib/career-signal-migrations').migrate(db);
  const ins = db.prepare(`INSERT INTO user_signals
    (posting_id, fit_score, ai_fit_score, status, applied_at, generated_at, resume_path, cover_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  ins.run(201, 80, 88, 'new', null, null, null, null);
  ins.run(202, 85, 92, 'new', null, null, null, null);
  ins.run(203, 81, 86, 'new', null, null, null, null);
  ins.run(204, 79, 84, 'applied', daysAgoIso(85, nowMs), daysAgoIso(86, nowMs), null, null);
  ins.run(205, 82, 90, 'generated', null, daysAgoIso(2, nowMs), join(folder205, 'Resume_ATS.pdf'), join(folder205, 'CoverLetter.pdf'));
  ins.run(206, 77, 83, 'new', null, null, null, null);
  ins.run(207, 80, 91, 'generated', null, daysAgoIso(1, nowMs), null, null);
  ins.run(208, 76, 82, 'new', null, null, null, null);
  db.close();
}

seedFixtureStore();

after(() => {
  if (prevStore === undefined) delete process.env.JOBHUNTER_STORE_ROOT; else process.env.JOBHUNTER_STORE_ROOT = prevStore;
  if (prevMount === undefined) delete process.env.OSHAL_CAREER_OWNER_MOUNT; else process.env.OSHAL_CAREER_OWNER_MOUNT = prevMount;
  rmSync(root, { recursive: true, force: true });
});

test('unit: career-job-age enforces exact 60-day boundary, first_seen_at fallback, applied preservation, and age labels', () => {
  const nowMs = Date.UTC(2026, 11, 5, 12, 0, 0); // 2026-12-05
  assert.equal(jobAge.MAX_ACTIVE_AGE_DAYS, 60);
  assert.equal(jobAge.postedAgeDays({ posted_date: '2026-12-05' }, nowMs), 0);
  assert.equal(jobAge.postedAgeLabel({ posted_date: '2026-12-05' }, nowMs), 'posted today');
  assert.equal(jobAge.postedAgeLabel({ posted_date: '2026-12-04' }, nowMs), 'posted 1 day ago');
  assert.equal(jobAge.postedAgeLabel({ posted_date: '2026-11-23' }, nowMs), 'posted 12 days ago');
  assert.equal(jobAge.postedAgeLabel({ posted_date: null, first_seen_at: '2026-11-23T08:00:00Z' }, nowMs), 'posted 12 days ago');
  assert.equal(jobAge.postedAgeLabel({ posted_date: null, first_seen_at: null }, nowMs), '');

  assert.equal(jobAge.isArchivedByAge({ posted_date: '2026-10-06', status: 'new' }, nowMs), false, 'day 60 stays active');
  assert.equal(jobAge.isArchivedByAge({ posted_date: '2026-10-05', status: 'new' }, nowMs), true, 'day 61 is archived');
  assert.equal(jobAge.isArchivedByAge({ posted_date: null, first_seen_at: '2026-10-05T18:00:00Z', status: 'new' }, nowMs), true, 'day 61 via first_seen_at fallback is archived');
  assert.equal(jobAge.isArchivedByAge({ posted_date: null, first_seen_at: '2026-10-06T00:00:00Z', status: 'new' }, nowMs), false, 'day 60 via first_seen_at stays active');
  assert.equal(jobAge.isArchivedByAge({ posted_date: '2026-09-01', status: 'applied' }, nowMs), false, '90-day applied job is never archived');
  assert.equal(jobAge.isArchivedByAge({ posted_date: '2026-09-01', status: 'dismissed', applied_at: '2026-09-05T00:00:00Z' }, nowMs), false, 'applied_at preserves applied history');
});

test('routes & feeds: 60d stays visible, 61d excluded from matches/saved/queue/search/stats/insights/native/recruiter, 90d applied stays visible', async () => {
  const newMatches = (await callRoute('GET', '/jobs?matches=1&per=50')).json;
  const matchIds = newMatches.jobs.map((j) => j.id);
  assert.ok(matchIds.includes(206) && matchIds.includes(208), 'day 60 undated and day 0 appear in New matches');
  assert.ok(!matchIds.includes(202) && !matchIds.includes(203) && !matchIds.includes(207), 'day 61 jobs excluded from New matches');

  const saved = (await callRoute('GET', '/jobs?status=saved&per=50')).json;
  const savedIds = saved.jobs.map((j) => j.id);
  assert.ok(savedIds.includes(201) && !savedIds.includes(205), 'day 60 unbuilt job stays in Saved while generated job 205 moved to Prepared');
  assert.ok(!savedIds.includes(202) && !savedIds.includes(203) && !savedIds.includes(207), 'day 61 jobs excluded from Saved');

  const day60 = saved.jobs.find((j) => j.id === 201);
  assert.equal(day60.prepared_at, null);
  assert.equal(day60.cover_stale_day, false);

  const queue = (await callRoute('GET', '/jobs?status=queue&current=1&per=50')).json;
  assert.deepEqual(queue.jobs.map((j) => j.id), [205], 'day 61 queued job 207 excluded from Prepared');
  const day12 = queue.jobs.find((j) => j.id === 205);
  assert.equal(day12.posted_age_days, 12);
  assert.equal(day12.posted_age_label, 'posted 12 days ago');
  assert.ok(day12.prepared_at, 'prepared_at attached from generated_at/receipt');
  assert.ok(day12.resume_generated_at, 'resume_generated_at preserved alongside prepared_at');
  assert.equal(day12.cover_stale_day, false, 'earlier-day cover letter never flags packet stale');

  const tracked = (await callRoute('GET', '/jobs?status=tracked&per=50')).json;
  assert.deepEqual(tracked.jobs.map((j) => j.id), [204], '90-day applied job stays visible in Applications');

  const stats = (await callRoute('GET', '/jobs/stats')).json;
  assert.equal(stats.saved, 1, 'only non-archived unbuilt saved job counted (201)');
  assert.equal(stats.queued, 1, 'only non-archived prepared job counted (205)');
  assert.equal(stats.tracked, 1, '90-day applied job stays counted in tracked');
  assert.equal(stats.matches, 2, 'countNewMatches excludes >60d jobs');

  const detailOld = (await callRoute('GET', '/jobs/202')).json;
  assert.equal(detailOld.job.archived_by_age, true);
  const detailApplied = (await callRoute('GET', '/jobs/204')).json;
  assert.equal(detailApplied.job.archived_by_age, false);

  const genOld = await callRoute('POST', '/jobs/202/generate', { documents: true });
  assert.equal(genOld.status, 410);
  assert.equal(genOld.json.code, jobAge.ARCHIVED_BY_AGE_CODE);
  const genOldUndated = await callRoute('POST', '/jobs/203/generate', { documents: true });
  assert.equal(genOldUndated.status, 410);
  const genActive = await callRoute('POST', '/jobs/201/generate', { documents: true });
  assert.equal(genActive.status, 202, 'day 60 job can still generate');

  const paths = modules.store.userPaths('owner-age');
  const db = new SqliteAdapter(paths.userDb);
  db.exec(`ATTACH DATABASE '${paths.corpusDb.replace(/'/g, "''")}' AS corpus`);
  try {
    const browsed = browseFeed.fetchBrowsePage(db, { per: '50' });
    const browseIds = browsed.jobs.map((j) => j.id);
    assert.ok(browseIds.includes(201) && browseIds.includes(205) && browseIds.includes(206) && browseIds.includes(208));
    assert.ok(!browseIds.includes(202) && !browseIds.includes(203) && !browseIds.includes(204) && !browseIds.includes(207));
    assert.equal(browsed.jobs.find((j) => j.id === 208).posted_age_label, 'posted today');

    const recentBrowse = browseFeed.fetchBrowsePage(db, { days: '60', per: '50' });
    assert.ok(recentBrowse.jobs.some((j) => j.id === 206), 'days filter falls back to first_seen_at via COALESCE');

    const analytics = insights.readAnalytics(db);
    assert.ok(analytics.headline.inlane >= 3, 'active lane counted');
    const agencyCards = recruiterStore.agencies(db, null, Date.now());
    assert.equal(agencyCards.find((a) => a.firm === 'Cedarline Staffing')?.roles, 2);
  } finally { db.close(); }

  const principal = { subject: 'owner-age', issuer: 'fixture', id: 'p-1', tenant: 'default', state: 'active' };
  const snap = modules.nativeRead.readCareerSnapshot(principal, root);
  assert.ok(!snap.topMatches.some((m) => [202, 203, 207].includes(m.postingId)));
  assert.ok(snap.recentApplied.some((a) => a.postingId === 204), 'native snapshot retains 90-day applied history');
});

test('apply-for-me, approve, start, goOn, and apply-batch refuse >60-day unapplied jobs while allowing day 60', async () => {
  const nowMs = Date.now();
  const choice = forMe.choose({
    jobs: [
      { id: 1, company: 'Northwind Co', title: 'Engineer', status: 'new', active: 1, ai_fit_score: 90, posted_date: daysAgoDate(60, nowMs), url: 'https://jobs.lever.co/nw/1', workplaceType: 'remote' },
      { id: 2, company: 'Pinecrest Co', title: 'Architect', status: 'new', active: 1, ai_fit_score: 95, posted_date: daysAgoDate(61, nowMs), url: 'https://jobs.lever.co/pc/2', workplaceType: 'remote' },
      { id: 3, company: 'Cedarline Co', title: 'Lead', status: 'new', active: 1, ai_fit_score: 92, posted_date: null, first_seen_at: daysAgoIso(61, nowMs), url: 'https://jobs.lever.co/cl/3', workplaceType: 'remote' },
    ],
    setting: forMe.read({}),
    rules: { home: { near: 'Austin, TX', radiusMiles: 50, includeRemote: true }, remoteOnly: false, country: { code: 'US', name: 'the United States' } },
    now: nowMs,
  });
  assert.deepEqual(choice.picked.map((j) => j.id), [1]);
  assert.deepEqual(choice.left.map((l) => [l.postingId, l.code]), [[2, 'archived'], [3, 'archived']]);

  const h = await applyHarness();
  try {
    const p = h.person('pat-age');
    const paths = require('../routes/career-user-store.js').userPaths(p.sub);
    const corpus = new SqliteAdapter(paths.corpusDb);
    corpus.prepare('UPDATE postings_corpus SET posted_date=?, first_seen_at=? WHERE id=7').run(daysAgoDate(60, nowMs), daysAgoIso(60, nowMs));
    corpus.close();
    const review60 = await h.call('GET', '/apply-review/7', null, p.sub);
    assert.equal(review60.code, 200);

    // Age job 7 to 61 days and prove approve & apply-batch refuse it with 410.
    const corpus2 = new SqliteAdapter(paths.corpusDb);
    corpus2.prepare('UPDATE postings_corpus SET posted_date=? WHERE id=7').run(daysAgoDate(61, nowMs));
    corpus2.close();
    const approveOld = await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: review60.body.packetDigest, approved: true }, p.sub);
    assert.equal(approveOld.code, 410);
    assert.equal(approveOld.body.code, jobAge.ARCHIVED_BY_AGE_CODE);

    const batchOld = await h.call('POST', '/apply-batch', { jobs: [{ postingId: 7, packetDigest: review60.body.packetDigest }], approved: true }, p.sub);
    assert.equal(batchOld.code, 200);
    assert.equal(batchOld.body.refused[0].code, jobAge.ARCHIVED_BY_AGE_CODE);

    // Approve while day 60, then age to day 61 before start -> start refuses with 410.
    const corpus3 = new SqliteAdapter(paths.corpusDb);
    corpus3.prepare('UPDATE postings_corpus SET posted_date=? WHERE id=7').run(daysAgoDate(60, nowMs));
    corpus3.close();
    const approved = await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: review60.body.packetDigest, approved: true }, p.sub);
    assert.equal(approved.code, 200);
    const runId = approved.body.run.id;
    await h.call('POST', `/apply-runs/${runId}/bind`, {}, p.sub);
    const corpus4 = new SqliteAdapter(paths.corpusDb);
    corpus4.prepare('UPDATE postings_corpus SET posted_date=? WHERE id=7').run(daysAgoDate(61, nowMs));
    corpus4.close();
    const startOld = await h.call('POST', `/apply-runs/${runId}/start`, {}, p.sub);
    assert.equal(startOld.code, 410);
    assert.equal(startOld.body.code, jobAge.ARCHIVED_BY_AGE_CODE);
    const goOnOld = await h.call('POST', `/apply-runs/${runId}/go-on`, {}, p.sub);
    assert.equal(goOnOld.code, 410);
    assert.equal(goOnOld.body.code, jobAge.ARCHIVED_BY_AGE_CODE);
  } finally { await h.stop(); }
});

test('python engine: match.py skips >60d postings and closures.archive_stale_postings deactivates >60d while leaving applied signals intact', () => {
  const py = `
import datetime, json, os, sqlite3, tempfile
from pathlib import Path
with tempfile.TemporaryDirectory() as td:
    career = Path(td) / "career_db.json"
    career.write_text(json.dumps({"skills": {"cloud": {"items": ["kubernetes", "python"]}}}), encoding="utf-8")
    corpus = Path(td) / "corpus.db"
    user_db = Path(td) / "user-age.db"
    os.environ.update({
        "JOBHUNTER_STORE": "sqlite", "JOBHUNTER_MULTIUSER": "1", "JOBHUNTER_DATA": td,
        "JOBHUNTER_CORPUS_DB": str(corpus), "JOBHUNTER_USER_DB": str(user_db),
        "JOBHUNTER_CAREER_DB": str(career), "OSHAL_USER_SUB": "age-owner",
    })
    from jobhunter import closures, db, match
    db.init_db()
    now = datetime.datetime.now(datetime.timezone.utc)
    day = lambda n: (now - datetime.timedelta(days=n)).date().isoformat()
    iso = lambda n: (now - datetime.timedelta(days=n)).isoformat(timespec="seconds")
    with db.connect() as conn:
        cid = db.upsert_company(conn, "Northwind Works", source_list="test")
        rows = [
            ("day60", day(60), iso(60)),
            ("day61_posted", day(61), iso(2)),
            ("day61_seen", None, iso(61)),
            ("applied90", day(90), iso(90)),
        ]
        for key, pd, fs in rows:
            conn.execute(
                f"INSERT INTO {db.corpus_table()} (company_id, ats_job_id, title, description, url, posted_date, first_seen_at, last_seen_at, active) VALUES (?,?,?,?,?,?,?,?,1)",
                (cid, key, "Cloud Architect", "python kubernetes cloud", f"https://example.test/{key}", pd, fs, fs),
            )
        app_id = conn.execute(f"SELECT id FROM {db.corpus_table()} WHERE ats_job_id='applied90'").fetchone()["id"]
        db.user_set(conn, app_id, status="applied", applied_at=iso(85))
        conn.commit()
    matched_n = match.rescore_recent(14)
    with db.connect() as conn:
        fits = {r["ats_job_id"]: r["fit_score"] for r in conn.execute("SELECT ats_job_id, fit_score FROM postings").fetchall()}
        archived = closures.archive_stale_postings(conn, 60)
        conn.commit()
        actives = {r["ats_job_id"]: r["active"] for r in conn.execute(f"SELECT ats_job_id, active FROM {db.corpus_table()}").fetchall()}
        applied_row = conn.execute("SELECT status, applied_at FROM user_signals WHERE posting_id=?", (app_id,)).fetchone()
    print("RESULT=" + json.dumps({
        "matched_n": matched_n, "fits": fits, "archived": archived, "actives": actives,
        "applied_status": applied_row["status"], "applied_at": applied_row["applied_at"],
    }))
`;
  const res = spawnSync('python3', ['-c', py], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, PYTHONPATH: new URL('../engine', import.meta.url).pathname },
    encoding: 'utf8',
    timeout: 60_000,
  });
  assert.equal(res.status, 0, `stdout:\n${res.stdout}\nstderr:\n${res.stderr}`);
  const line = res.stdout.split(/\r?\n/).find((l) => l.startsWith('RESULT='));
  assert.ok(line, res.stdout);
  const report = JSON.parse(line.slice('RESULT='.length));
  assert.ok(report.fits.day60 > 0, 'day 60 job is matched');
  assert.equal(report.fits.day61_posted, null, 'day 61 posted_date job is never matched');
  assert.equal(report.fits.day61_seen, null, 'day 61 first_seen_at job is never matched');
  assert.equal(report.archived, 3, 'day 61 posted, day 61 seen, and day 90 corpus rows deactivated');
  assert.equal(report.actives.day60, 1, 'day 60 stays active');
  assert.equal(report.actives.day61_posted, 0);
  assert.equal(report.actives.day61_seen, 0);
  assert.equal(report.applied_status, 'applied', 'applied user_signals history untouched');
  assert.ok(report.applied_at, 'applied_at untouched');
});
