/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                    | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.81.5: regression suite verifying persistent Pin-to-top across career-board-state, SQLite fetchBoardPage stage transitions & pagination, didnt-go-through ordering, and Chromium UI interactions on My jobs (List, Table, Posting sheet), Didn't go through, and Find jobs.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { openScreen, playwright, DESKTOP } from './helpers/ux-page.mjs';
import { loadCompiledModules } from './helpers/career-route-harness.mjs';

const { modules: { boardState, boardFeed, didntLib } } = loadCompiledModules({
  boardState: 'lib/career-board-state.js',
  boardFeed: 'routes/career-board-feed.js',
  didntLib: 'lib/career-didnt-go-through.js',
});

const here = dirname(fileURLToPath(import.meta.url));
const enginePy = readFileSync(join(here, '..', 'engine', 'jobhunter', 'db.py'), 'utf8');
const dayAgo = (days) => new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

function openFeedDb(workDir) {
  const corpusMatch = enginePy.match(/CORPUS_SCHEMA\s*=\s*"""([\s\S]*?)"""/);
  const userMatch = enginePy.match(/USER_SCHEMA\s*=\s*"""([\s\S]*?)"""/);
  assert.ok(corpusMatch && userMatch, 'schemas found in db.py');
  const corpusPath = join(workDir, 'corpus.db');
  const userDb = new DatabaseSync(join(workDir, 'user.db'));
  userDb.exec(`ATTACH DATABASE '${corpusPath.replace(/'/g, "''")}' AS corpus`);
  userDb.exec(corpusMatch[1]);
  userDb.exec(userMatch[1]);
  userDb.exec('CREATE TEMP VIEW companies AS SELECT * FROM corpus.companies');
  userDb.exec('CREATE TEMP VIEW postings AS SELECT * FROM corpus.postings_corpus');
  return userDb;
}

function seedFeedJobs(db) {
  db.prepare('INSERT INTO corpus.companies (id, name, industry) VALUES (?, ?, ?)').run(1, 'Home Depot', 'Retail');
  db.prepare('INSERT INTO corpus.companies (id, name, industry) VALUES (?, ?, ?)').run(2, 'Other Corp', 'Tech');
  const insPost = db.prepare(
    `INSERT INTO corpus.postings_corpus
      (id, company_id, ats_job_id, title, description, location, remote, url, posted_date, first_seen_at, active, target_role, salary_min, salary_max, salary_currency, salary_period)
     VALUES (?, ?, ?, ?, '', 'Remote', 1, ?, ?, ?, 1, 1, ?, ?, 'USD', 'year')`,
  );
  insPost.run(101, 2, 'ats-101', 'Principal Architect', 'https://example.com/101', dayAgo(1), `${dayAgo(1)}T00:00:00Z`, 240000, 260000);
  insPost.run(102, 1, 'ats-102', 'Sr. Software Engineer - Agentic AI', 'https://example.com/102', dayAgo(5), `${dayAgo(5)}T00:00:00Z`, 180000, 210000);
  const insSig = db.prepare(
    `INSERT INTO user_signals (posting_id, fit_score, ai_fit_score, status, promoted_at, generated_at, applied_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  insSig.run(101, 90, 95, 'new', null, null, null);
  insSig.run(102, 75, 82, 'new', null, null, null);
}

test('board state & fetchBoardPage: pinned job leads across stage transitions until unpinned', () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-pin-db-'));
  try {
    const db = openFeedDb(dir);
    seedFeedJobs(db);
    boardState.updateBoardState(dir, 101, { favorite: true, savedAt: '2026-12-06T10:00:00Z' });
    boardState.updateBoardState(dir, 102, { favorite: true, pinned: true, pinnedAt: '2026-12-06T12:00:00Z' });
    let state = boardState.readBoardState(dir);
    assert.deepEqual(boardState.pinnedIds(state), [102]);

    const savedPage = boardFeed.fetchBoardPage(db, { status: 'saved' }, null, [101, 102], [], [101, 102], boardState.pinnedIds(state));
    assert.deepEqual(savedPage.jobs.map((r) => r.id), [102, 101], 'pinned job 102 leads higher-fit 101 in Saved');

    const stages = [
      ['queue', 'generated', { promoted_at: '2026-12-06T11:00:00Z', generated_at: '2026-12-06T11:05:00Z' }],
      ['applied', 'applied', { applied_at: '2026-12-06T13:00:00Z' }],
      ['interview', 'interview', { applied_at: '2026-12-06T13:00:00Z' }],
      ['dismissed', 'dismissed', {}],
    ];
    for (const [feedStatus, rowStatus, dates] of stages) {
      for (const [id, offset] of [[101, '15'], [102, '10']]) {
        db.prepare('UPDATE user_signals SET status=?, promoted_at=?, generated_at=?, applied_at=? WHERE posting_id=?')
          .run(rowStatus, dates.promoted_at || null, dates.generated_at ? `2026-12-06T11:${offset}:00Z` : null, dates.applied_at ? `2026-12-06T13:${offset}:00Z` : null, id);
      }
      const page = boardFeed.fetchBoardPage(db, { status: feedStatus }, null, null, [], [101, 102], boardState.pinnedIds(state));
      assert.deepEqual(page.jobs.map((r) => r.id), [102, 101], `pin follows job 102 to top of ${feedStatus}`);
      assert.equal(boardState.decorateJob(state, page.jobs[0]).pinned, true, `decorateJob keeps pinned=true even on ${rowStatus}`);
    }

    boardState.updateBoardState(dir, 102, { pinned: false, pinnedAt: null });
    state = boardState.readBoardState(dir);
    assert.deepEqual(boardState.pinnedIds(state), []);
    const unpinnedPage = boardFeed.fetchBoardPage(db, { status: 'dismissed' }, null, null, [], [101, 102], boardState.pinnedIds(state));
    assert.deepEqual(unpinnedPage.jobs.map((r) => r.id), [101, 102], 'once unpinned, normal sort order resumes');
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('didnt-go-through backend: pinned failed application leads newer unpinned failures', () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-pin-dgt-'));
  try {
    const db = openFeedDb(dir);
    seedFeedJobs(db);
    writeFileSync(join(dir, 'regenerate-queue.json'), JSON.stringify({
      version: 1,
      id: '11111111-1111-4111-8111-111111111111',
      state: 'done',
      createdAt: '2026-12-06T13:00:00Z',
      updatedAt: '2026-12-06T18:05:00Z',
      entries: [
        { postingId: 101, company: 'Other Corp', title: 'Principal Architect', state: 'failed', attempts: 1, requestIds: ['r1'], endedAt: '2026-12-06T18:00:00Z', error: 'Career could not make the documents.' },
        { postingId: 102, company: 'Home Depot', title: 'Sr. Software Engineer - Agentic AI', state: 'failed', attempts: 1, requestIds: ['r2'], endedAt: '2026-12-06T14:00:00Z', error: 'Career could not make the documents.' },
      ],
    }));
    boardState.updateBoardState(dir, 102, { pinned: true, pinnedAt: '2026-12-06T19:00:00Z' });
    const rowsOf = (ids) => new Map(
      db.prepare(`SELECT s.posting_id AS id, s.status, p.title, p.url, p.active, c.name AS company, 0 AS has_resume, 0 AS has_cover
        FROM user_signals s LEFT JOIN corpus.postings_corpus p ON p.id=s.posting_id LEFT JOIN corpus.companies c ON c.id=p.company_id
        WHERE s.posting_id IN (${ids.map(() => '?').join(',')})`).all(...ids).map((r) => [Number(r.id), r]),
    );
    const result = didntLib.listFor(dir, rowsOf, { wallMs: 600_000 });
    assert.deepEqual(result.items.map((item) => item.postingId), [102, 101]);
    assert.equal(result.items[0].pinned, true);
    assert.equal(result.items[1].pinned, false);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fixtureHandler(state) {
  return ({ method, url, body }) => {
    const p = url.pathname;
    if (p === '/api/auth/user') return { json: { authenticated: true, tenant: 't-1', principal_id: 'p-1' } };
    if (p === '/api/career-hunter/resume/state') return { json: { hasResume: true, roles: 4, indexing: false, scored: 10 } };
    if (p === '/api/career-hunter/jobs/stats') return { json: { saved: 2, byStatus: [] } };
    if (p === '/api/career-hunter/applications') return { json: { applications: [] } };
    if (p === '/api/career-hunter/jobs') return { json: { jobs: boardState.sortPinnedFirst(state.jobs), total: state.jobs.length, exhausted: true, exclusions: [] } };
    if (p === '/api/career-hunter/browse') return { json: { jobs: boardState.sortPinnedFirst(state.jobs), total: state.jobs.length, hasMore: false, exclusions: [] } };
    if (p === '/api/career-hunter/didnt-go-through') return { json: { count: state.didnt.length, items: boardState.sortPinnedFirst(state.didnt), unread: [] } };
    const statusMatch = p.match(/^\/api\/career-hunter\/jobs\/(\d+)\/status$/);
    if (statusMatch && method === 'POST') {
      const id = Number(statusMatch[1]);
      state.writes.push({ id, body });
      if (typeof body?.pinned === 'boolean') {
        const pinnedAt = body.pinned ? '2026-12-06T20:00:00Z' : null;
        state.jobs = state.jobs.map((j) => (j.id === id ? { ...j, pinned: body.pinned, pinnedAt } : j));
        state.didnt = state.didnt.map((j) => (j.postingId === id ? { ...j, pinned: body.pinned, pinnedAt } : j));
      }
      return { json: { ok: true, pinned: body?.pinned } };
    }
    return { json: {} };
  };
}

function makeUiState() {
  return {
    writes: [],
    jobs: [
      { id: 1, title: 'First Unpinned Role', company: 'Alpha Co', location: 'Remote', remote: 1, status: 'new', favorite: true, pinned: false, active: 1, ai_fit_score: 94, posted_date: dayAgo(1) },
      { id: 2, title: 'Home Depot Agentic AI', company: 'Home Depot', location: 'Remote', remote: 1, status: 'new', favorite: true, pinned: false, active: 1, ai_fit_score: 86, posted_date: dayAgo(3) },
    ],
    didnt: [
      { postingId: 1, title: 'First Unpinned Role', company: 'Alpha Co', from: 'run', action: 'open', endedAt: '2026-12-06T18:00:00Z', what: 'Stopped.', next: 'Open it.', pinned: false },
      { postingId: 2, title: 'Home Depot Agentic AI', company: 'Home Depot', from: 'documents', action: 'open', endedAt: '2026-12-06T15:00:00Z', what: 'Career could not make the documents.', next: 'Open the job.', pinned: false },
    ],
  };
}

test('Chromium UI: Pin to top works on My jobs List and Table views', async () => {
  const state = makeUiState();
  const listScreen = await openScreen(browser, 'career-job-lists.html', fixtureHandler(state), { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '');
  try {
    await listScreen.page.locator('.job-row[data-job-id="2"]').waitFor();
    await listScreen.page.locator('button[data-pin="2"]').click();
    await listScreen.page.waitForFunction(() => [...document.querySelectorAll('#list .job-row')].map((el) => el.dataset.jobId)[0] === '2');
    assert.deepEqual(state.writes.at(-1), { id: 2, body: { pinned: true } });
    assert.equal(await listScreen.page.locator('button[data-pin="2"]').getAttribute('aria-pressed'), 'true');

    await listScreen.page.getByRole('tab', { name: 'Table' }).click();
    await listScreen.page.locator('tr[data-id="2"]').waitFor();
    const tableOrder = await listScreen.page.locator('#jobsTable tbody tr[data-id]').evaluateAll((trs) => trs.map((tr) => tr.dataset.id));
    assert.deepEqual(tableOrder, ['2', '1'], 'pinned job leads Table view too');
    await listScreen.page.locator('button[data-table-pin="2"]').click();
    await listScreen.page.waitForFunction(() => [...document.querySelectorAll('#jobsTable tbody tr[data-id]')].map((tr) => tr.dataset.id)[0] === '1');
    assert.deepEqual(state.writes.at(-1), { id: 2, body: { pinned: false } });
  } finally {
    await listScreen.context.close();
  }
});

test('Chromium UI: Pin to top works on Didn’t go through and Find jobs', async () => {
  const state = makeUiState();
  const didntScreen = await openScreen(browser, 'career-job-lists.html', fixtureHandler(state), { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '?view=didnt-go-through');
  try {
    await didntScreen.page.locator('[data-dg-row="2"]').waitFor();
    await didntScreen.page.locator('button[data-dg-pin="2"]').click();
    await didntScreen.page.waitForFunction(() => [...document.querySelectorAll('[data-dg-row]')].map((el) => el.dataset.dgRow)[0] === '2');
    assert.equal((await didntScreen.page.locator('[data-dg-row="2"] .job-company').textContent()).trim(), 'Home Depot');
  } finally {
    await didntScreen.context.close();
  }

  state.jobs = state.jobs.map((j) => ({ ...j, pinned: false, pinnedAt: null }));
  const searchScreen = await openScreen(browser, 'career-search.html', fixtureHandler(state), { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '');
  try {
    await searchScreen.page.locator('button[data-pin-job="2"]').waitFor();
    await searchScreen.page.locator('button[data-pin-job="2"]').click();
    await searchScreen.page.waitForFunction(() => [...document.querySelectorAll('#list .job')].map((el) => el.id)[0] === 'job-2');
    assert.deepEqual(state.writes.at(-1), { id: 2, body: { pinned: true } });
  } finally {
    await searchScreen.context.close();
  }
});
