/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: verify exclusive Saved -> Prepared -> Failed -> Applications stage feeds, Mark as submitted application record upsert + packet archive snapshot + queue cleanup, and Workday DOCX autofill profile.
 * 2   | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: verify >60d Failed postings join Prepared via `failedQueueIds` + `failedItemsByPosting`, `!` / `⚠` / `✓` Status column sorts failed attempts first on Prepared, and Complete rows gray out in place and open view-only document review (`?documents=1`).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { openScreen, playwright, DESKTOP } from './helpers/ux-page.mjs';
import { loadCompiledModules } from './helpers/career-route-harness.mjs';

const require = createRequire(import.meta.url);
const Database = require('../../scripts/toolchain/node_modules/better-sqlite3');
function clearCareerRequireCache() {
  for (const key of Object.keys(require.cache)) {
    if (key.includes('/career-hunter/routes/') || key.includes('/career-hunter/lib/')) {
      delete require.cache[key];
    }
  }
}
const { modules } = loadCompiledModules({
  boardState: 'lib/career-board-state.js',
  boardFeed: 'routes/career-board-feed.js',
  didntGoThrough: 'lib/career-didnt-go-through.js',
  applyBatch: 'lib/career-apply-batch.js',
  docxExport: 'lib/career-docx-export.js',
  historyArchive: 'lib/career-history-archive.js',
  submitArchive: 'lib/career-submit-archive.js',
  sites: 'lib/career-apply-sites.js',
  preview: 'routes/career-resume-preview.js',
}, {
  'better-sqlite3': Database,
});
const { boardState, boardFeed, didntGoThrough, applyBatch, docxExport, historyArchive, submitArchive, sites } = modules;
const { resolveContainedRegularFile } = modules.preview;

function makeDb() {
  const db = new Database(':memory:');
  db.exec("ATTACH DATABASE ':memory:' AS corpus");
  db.exec(`
    CREATE TABLE corpus.companies (id INTEGER PRIMARY KEY, name TEXT, referral INTEGER DEFAULT 0, industry TEXT, source_lists TEXT);
    CREATE TABLE corpus.postings_corpus (
      id INTEGER PRIMARY KEY, company_id INTEGER, title TEXT, location TEXT, url TEXT,
      posted_date TEXT, first_seen_at TEXT, job_type TEXT, remote INTEGER, state TEXT,
      city TEXT, lat REAL, lon REAL, salary_min REAL, salary_max REAL, salary_currency TEXT,
      salary_period TEXT, salary_source TEXT, target_role INTEGER, active INTEGER, description TEXT
    );
    CREATE TABLE user_signals (
      posting_id INTEGER PRIMARY KEY, fit_score REAL, ai_fit_score REAL, ai_fit_rationale TEXT,
      ai_scored_at TEXT, ai_model TEXT, ai_input_fingerprint TEXT, status TEXT, applied_at TEXT,
      promoted_at TEXT, generated_at TEXT, notes TEXT, resume_path TEXT, cover_path TEXT,
      confirmation_path TEXT, application_source TEXT, application_task_id TEXT
    );
  `);
  db.prepare("INSERT INTO corpus.companies(id, name) VALUES(1, 'Home Depot')").run();
  const ins = db.prepare(`INSERT INTO corpus.postings_corpus
    (id, company_id, title, location, url, posted_date, first_seen_at, remote, target_role, active)
    VALUES (?, 1, ?, 'Remote', 'https://careers.homedepot.com/job/1', date('now'), datetime('now'), 1, 1, 1)`);
  ins.run(101, 'Saved Unbuilt Engineer');
  ins.run(102, 'Prepared Ready Engineer');
  ins.run(103, 'Failed Auto-Submit Engineer');
  ins.run(104, 'Submitted Engineer');
  db.prepare(`INSERT INTO corpus.postings_corpus
    (id, company_id, title, location, url, posted_date, first_seen_at, remote, target_role, active)
    VALUES (105, 1, 'Older Failed Workday Engineer', 'Remote', 'https://careers.homedepot.com/job/5', date('now', '-95 days'), datetime('now', '-95 days'), 1, 1, 0)`).run();
  const sig = db.prepare('INSERT INTO user_signals(posting_id, ai_fit_score, status, resume_path, cover_path) VALUES (?, ?, ?, ?, ?)');
  sig.run(101, 85, 'new', null, null);
  sig.run(102, 88, 'generated', '/pkt/102/Resume_ATS.pdf', '/pkt/102/CoverLetter.pdf');
  sig.run(103, 82, 'generated', '/pkt/103/Resume_ATS.pdf', '/pkt/103/CoverLetter.pdf');
  sig.run(104, 91, 'applied', '/pkt/104/Resume_ATS.pdf', '/pkt/104/CoverLetter.pdf');
  sig.run(105, 86, 'new', null, null);
  return db;
}

test('Saved stays strictly unbuilt while Failed postings (including >60d postings) remain on Failed and join Prepared until archived or submitted', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'career-excl-'));
  const db = makeDb();
  try {
    for (const id of [101, 102, 103, 104, 105]) {
      boardState.updateBoardState(dir, id, { favorite: true, savedAt: '2026-12-07T12:00:00Z' });
    }
    fs.writeFileSync(path.join(dir, 'apply-batch.json'), JSON.stringify({
      version: 1,
      id: '11111111-1111-4111-8111-111111111111',
      state: 'done',
      createdAt: '2026-12-07T12:00:00Z',
      updatedAt: '2026-12-07T12:10:00Z',
      entries: [
        {
          postingId: 103, runId: '22222222-2222-4222-8222-222222222103', company: 'Home Depot', title: 'Failed Auto-Submit Engineer',
          state: 'failed', active: false, approvedAt: '2026-12-07T12:01:00Z', endedAt: '2026-12-07T12:09:00Z',
          reason: 'Workday stopped at My Experience.',
        },
        {
          postingId: 105, runId: '22222222-2222-4222-8222-222222222105', company: 'Home Depot', title: 'Older Failed Workday Engineer',
          state: 'failed', active: false, approvedAt: '2026-12-07T12:02:00Z', endedAt: '2026-12-07T12:10:00Z',
          reason: 'Posting closed before submit.',
        },
      ],
    }));
    const state = boardState.readBoardState(dir);
    const archIds = boardState.archivedIds(state, dir);
    const failedMap = didntGoThrough.failedItemsByPosting(dir, db);
    const failedIds = new Set(failedMap.keys());
    assert.deepEqual([...failedIds].sort(), [103, 105], '103 and >60d 105 are both in Failed');
    assert.match(failedMap.get(103)?.what || '', /Workday stopped at My Experience/);

    const savedExcluded = new Set([...archIds, ...failedIds]);
    const savedIds = boardState.savedStageIds(state, db, savedExcluded);
    assert.deepEqual(savedIds, [101], 'Saved holds only unbuilt non-failed posting 101');

    const savedPage = boardFeed.fetchBoardPage(db, { status: 'saved', per: '50' }, null, savedIds, [], boardState.favoriteIds(state, db), [], [...savedExcluded]);
    assert.deepEqual(savedPage.jobs.map((j) => j.id), [101]);

    const prepPage = boardFeed.fetchBoardPage(db, { status: 'queue', per: '50' }, null, undefined, [], boardState.favoriteIds(state, db), [], archIds, [...failedIds]);
    assert.deepEqual(prepPage.jobs.map((j) => j.id).sort(), [102, 103, 105], 'Prepared holds 102 plus both failed postings (103 and >60d 105) while excluding unbuilt 101 and applied 104');

    const appPage = boardFeed.fetchBoardPage(db, { status: 'applied', per: '50' }, null, undefined, [], boardState.favoriteIds(state, db), []);
    assert.deepEqual(appPage.jobs.map((j) => j.id), [104]);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('recordManualSubmission creates career_hunter_applications row, archives packet digests, and retires open batch entries', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'career-sub-arch-'));
  try {
    const pktDir = path.join(dir, 'applications', 'Home-Depot__103');
    fs.mkdirSync(pktDir, { recursive: true });
    const resPath = path.join(pktDir, 'Resume_ATS.pdf');
    const parsePath = path.join(pktDir, 'Resume_Parse.docx');
    const covPath = path.join(pktDir, 'CoverLetter.pdf');
    fs.writeFileSync(resPath, '%PDF-resume-103');
    fs.writeFileSync(parsePath, 'PK-docx-103');
    fs.writeFileSync(covPath, '%PDF-cover-103');
    fs.writeFileSync(path.join(dir, 'apply-batch.json'), JSON.stringify({
      version: 1, state: 'running', updatedAt: '2026-12-07T12:00:00Z',
      current: { postingId: 103 },
      entries: [{ postingId: 103, state: 'needs-you', active: true }],
    }));

    const queries = [];
    const completedTickets = [];
    const ctx = {
      pool: {
        async query(sql, params) {
          queries.push({ sql, params });
          if (/^SELECT ticket_id/.test(sql.trim())) return { rows: [{ ticket_id: 't-103', status: 'approval_required' }] };
          return { rowCount: 1, rows: [] };
        },
      },
      ticketService: {
        async updateStatus(ticketId, status) {
          completedTickets.push({ ticketId, status });
        },
      },
    };

    const out = await submitArchive.recordManualSubmission({
      ctx,
      tenant: 'default',
      userSub: 'owner-1',
      userDir: dir,
      postingId: 103,
      posting: { id: 103, company: 'Home Depot', title: 'Sr. Software Engineer' },
      signal: { resume_path: resPath, cover_path: covPath },
      boardState,
      resolveContainedRegularFile,
    });

    assert.equal(out.applicationRecorded, true);
    assert.equal(out.archived, true);
    assert.equal(out.submittedArchive.files.length, 3);
    assert.ok(fs.existsSync(path.join(pktDir, submitArchive.ARCHIVE_FILE)));
    assert.equal(boardState.readBoardState(dir).jobs[103].submittedArchive.source, 'manual-mark');
    assert.ok(queries.some((q) => /INSERT INTO career_hunter_applications/.test(q.sql)));
    assert.deepEqual(completedTickets, [{ ticketId: 't-103', status: 'complete' }]);
    const batchAfter = JSON.parse(fs.readFileSync(path.join(dir, 'apply-batch.json'), 'utf8'));
    assert.equal(batchAfter.entries[0].state, 'submitted');
    assert.equal(batchAfter.current, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Workday profile uses DOCX for Autofill with Resume', () => {
  assert.equal(sites.siteRules('workday').autofillDocument, 'docx');
});

test('Failed waiting reasons deduplicate identical mouse-pause lines and heal stored .: duplicates', () => {
  const pausedLine = 'Paused because you used the mouse. It goes on by itself when you stop, or press Stop.';
  assert.equal(
    applyBatch.waitingWords({ line: pausedLine, reason: { text: pausedLine } }),
    pausedLine,
  );
  assert.equal(
    applyBatch.waitingWords({ line: 'Needs your answer', reason: { text: 'Do you hold a clearance?' } }),
    'Needs your answer: Do you hold a clearance?',
  );
  const storedStutter = `Stopped while it waited for you: ${pausedLine}: ${pausedLine} Nothing was submitted.`;
  assert.equal(
    applyBatch.cleanWaitingWords(storedStutter),
    `Stopped while it waited for you: ${pausedLine} Nothing was submitted.`,
  );
  const signInDistinct = 'Stopped while it waited for you: Waiting for you to sign in: Sign in to this employer’s site in the Chrome window Career opened.';
  assert.equal(applyBatch.cleanWaitingWords(signInDistinct), signInDistinct);
});

test('Resume and cover-letter download filenames lead with Company and Req number across Workday, Greenhouse, and UUID ATS IDs', () => {
  assert.equal(
    docxExport.extractReqTag('/job/REMOTE---US/Sr-Software-Engineer---Agentic-AI---MongoDB--Remote-_Req165384', '', 2891957),
    'Req165384',
  );
  assert.equal(
    docxExport.extractReqTag('7483920002', 'https://boards.greenhouse.io/acme/jobs/7483920002', 102),
    'Req-7483920002',
  );
  assert.equal(
    docxExport.extractReqTag('f47ac10b-58cc-4372-a567-0e02b2c3d479', '', 103),
    'Req-f47ac10b',
  );
  assert.equal(
    docxExport.packetFilename({ company: 'Home Depot', reqTag: 'Req165384', name: 'Avery Quinn' }, 'Resume_For_Upload', 'docx'),
    'Home_Depot_Req165384_Avery_Quinn_Resume_For_Upload.docx',
  );
  assert.equal(
    docxExport.packetFilename({ company: 'Home Depot', reqTag: 'Req158922', name: 'Avery Quinn' }, 'Resume_Professional', 'pdf'),
    'Home_Depot_Req158922_Avery_Quinn_Resume_Professional.pdf',
  );
});

test('Chromium UI: clicking Mark as submitted grays out the row in place on Failed and Table views', async () => {
  const browser = await playwright().chromium.launch({ headless: true });
  try {
    const writes = [];
    const generates = [];
    const archives = [];
    const handler = ({ method, url, body }) => {
      const p = url.pathname;
      if (p === '/api/auth/user') return { json: { authenticated: true, tenant: 't-1', principal_id: 'p-1' } };
      if (p === '/api/career-hunter/resume/state') return { json: { hasResume: true, roles: 3, indexing: false } };
      if (p === '/api/career-hunter/jobs/stats') return { json: { saved: 1, queued: 2, byStatus: [] } };
      if (p === '/api/career-hunter/applications') return { json: { applications: [] } };
      if (p === '/api/apply-operator/workers') {
        return { json: { available: true, selectionConfigured: true, selectedDeviceId: 'dev-1', selectedDeviceName: 'my-computer', workers: [{ id: 'dev-1', hostname: 'my-computer', kind: 'orbit', platform: 'win32', connected: true, available: true, canControl: true, features: ['browser-apply'], tools: ['browser.control'] }] } };
      }
      if (p === '/api/career-hunter/saved-answers') return { json: { revision: 1, answers: {}, pause: { on: false, since: null } } };
      if (p === '/api/career-hunter/regenerate') {
        return { json: { version: '1.82.0', olderCount: 105, olderIds: [102], queue: { state: 'done', counts: { done: 23, queued: 0, failed: 0, running: 0 }, entries: [{ postingId: 102, title: 'Sr. Software Engineer', company: 'Home Depot', state: 'done' }] } } };
      }
      if (p === '/api/career-hunter/apply-batch') {
        return { json: { queue: { state: 'done', counts: { submitted: 1, ready: 0, 'needs-you': 0, failed: 0 }, entries: [{ postingId: 102, title: 'Sr. Software Engineer', company: 'Home Depot', state: 'submitted' }] } } };
      }
      if (p === '/api/career-hunter/apply-quality') {
        return { json: { today: { submitted: 2, needsYou: 0, failed: 0 }, week: { submitted: 8, needsYou: 1, failed: 1 }, topReasons: [] } };
      }
      if (p === '/api/career-hunter/jobs') {
        return {
          json: {
            jobs: [
              { id: 102, title: 'Sr. Software Engineer', company: 'Home Depot', location: 'Remote', remote: 1, workplaceType: 'remote', status: 'generated', favorite: true, has_resume: 1, has_cover: 1, active: 1, ai_fit_score: 88, failedApply: false },
              { id: 103, title: 'Local Platform Architect', company: 'Emerald Defense', location: 'Fort Walton Beach, FL', remote: 0, workplaceType: 'hybrid', status: 'generated', favorite: true, has_resume: 1, has_cover: 1, active: 1, ai_fit_score: 91, failedApply: true, failedReason: 'You stopped it. Nothing was submitted.' },
            ],
            total: 2,
            exhausted: true,
            exclusions: [],
          },
        };
      }
      if (p === '/api/career-hunter/didnt-go-through') {
        return { json: { count: 1, items: [{ postingId: 103, req: 'Req165384', url: 'https://homedepot.wd5.myworkdayjobs.com/CareerDepot/job/REMOTE/Agentic-AI_Req165384', title: 'Agentic AI Engineer', company: 'Home Depot', site: 'Workday', host: 'homedepot.wd5.myworkdayjobs.com', from: 'run', action: 'approve-again', endedAt: '2026-12-07T20:00:00Z', what: 'You stopped it. Nothing was submitted.', next: 'Press Approve again.', pinned: true, job: { status: 'generated', has_resume: true, has_cover: true } }], unread: [] } };
      }
      if (p === '/api/career-hunter/history/archive' && method === 'POST') {
        archives.push(body);
        return { json: { ok: true, archived: (body?.postingIds || []).length } };
      }
      const gm = p.match(/^\/api\/career-hunter\/jobs\/(\d+)\/generate$/);
      if (gm && method === 'POST') {
        generates.push({ id: Number(gm[1]), body });
        return { status: 202, json: { ok: true, status: 'generating', requestId: body?.requestId || 'req-12345678' } };
      }
      const m = p.match(/^\/api\/career-hunter\/jobs\/(\d+)\/status$/);
      if (m && method === 'POST') {
        writes.push({ id: Number(m[1]), body });
        return { json: { ok: true, status: body?.status } };
      }
      return { json: {} };
    };

    const dg = await openScreen(browser, 'career-job-lists.html', handler, { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '?view=didnt-go-through');
    try {
      const card = dg.page.locator('[data-dg-row="103"]');
      await card.waitFor();
      const actionOrder = await card.locator('.row-actions > *').evaluateAll((els) => els.map((el) => (
        el.hasAttribute('data-dg-pin') ? 'pin'
          : el.hasAttribute('data-dg-act') ? 'approve'
            : el.hasAttribute('data-dg-open-job') ? 'open-job'
              : el.hasAttribute('data-dg-open-req') ? 'open-req'
                : el.hasAttribute('data-dg-applied') ? 'mark-submitted'
                  : el.hasAttribute('data-dg-archive') ? 'remove-archive' : 'other'
      )));
      assert.deepEqual(actionOrder, ['pin', 'approve', 'open-job', 'open-req', 'mark-submitted', 'remove-archive']);
      assert.equal(await card.locator('a[data-dg-open-req="103"]').getAttribute('target'), '_blank');
      assert.match(await card.locator('a[data-dg-open-req="103"]').getAttribute('href'), /homedepot\.wd5\.myworkdayjobs\.com/);
      const dlAttr = await card.locator('a[data-dg-dl="parse:docx"]').getAttribute('download');
      assert.match(dlAttr, /^Home Depot - Req165384 - Agentic AI Engineer - /);
      await card.locator('button[data-dg-applied="103"]').click();
      await dg.page.waitForFunction(() => document.querySelector('[data-dg-row="103"]')?.dataset.submitted === 'true');
      const opacity = await card.evaluate((el) => Number(getComputedStyle(el).opacity));
      assert.ok(opacity < 0.6, `Failed card grays out in place (opacity=${opacity})`);
      assert.equal((await card.locator('button[data-dg-applied="103"]').innerText()).trim(), 'Submitted');
      assert.equal(await card.locator('button[data-dg-applied="103"]').isDisabled(), true);
      assert.deepEqual(writes.at(-1), { id: 103, body: { status: 'applied' } });
    } finally {
      await dg.context.close();
    }

    const tbl = await openScreen(browser, 'career-job-lists.html', handler, { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '?view=queue');
    try {
      await tbl.page.getByRole('tab', { name: 'Table' }).click();
      const row = tbl.page.locator('tr[data-id="102"]');
      const failedRow = tbl.page.locator('tr[data-id="103"]');
      await row.waitFor();
      await failedRow.waitFor();
      const firstRowTop = (await tbl.page.locator('.jt-table tbody tr').first().boundingBox()).y;
      assert.ok(firstRowTop < 320, `Prepared table starts near top of viewport without wasted vertical space (y=${firstRowTop})`);
      assert.equal(await tbl.page.locator('#regenerate').isHidden(), true, 'idle finished regenerate panel hidden on My jobs');
      assert.equal(await tbl.page.locator('#applyBatch').isHidden(), true, 'idle finished fill-in queue hidden on My jobs');
      assert.equal(await tbl.page.locator('#applyReady').isHidden(), true, 'healthy connected computer panel hidden on My jobs');
      assert.equal(await tbl.page.locator('#applyQuality').count(), 0, 'metrics stay off My jobs');
      const initialIds = await tbl.page.locator('.jt-table tbody tr[data-id]').evaluateAll((trs) => trs.map((tr) => Number(tr.dataset.id)));
      assert.deepEqual(initialIds, [103, 102], 'Prepared defaults to Status sort so ! failed attempt row 103 leads row 102');
      assert.equal(await failedRow.locator('[data-failed-attempt="true"]').count(), 1, 'failed row in Prepared carries ! Issue status icon');
      assert.equal(await failedRow.locator('.jt-status-btn').getAttribute('data-status-kind'), 'issue');
      assert.match(await failedRow.locator('.jt-status-btn').getAttribute('title'), /Failed attempt: You stopped it/);
      assert.equal(await row.locator('.jt-status-btn').getAttribute('data-status-kind'), 'complete');
      assert.equal(await row.locator('.jt-status-btn').getAttribute('data-status-ready'), 'true');

      // Filter to Local (on-site / hybrid) -> shows only local row 103 even without geocoded distanceMiles.
      await tbl.page.locator('#jtWithin').selectOption('local');
      assert.equal(await tbl.page.locator('.jt-table tbody tr').count(), 1);
      assert.equal(await failedRow.isVisible(), true);
      await tbl.page.locator('#jtWithin').selectOption('');

      // Filter Hide failed -> hides 103, shows 102; Failed only -> shows 103.
      await tbl.page.locator('#jtAttempt').selectOption('ready');
      assert.equal(await tbl.page.locator('.jt-table tbody tr').count(), 1);
      assert.equal(await row.isVisible(), true);
      await tbl.page.locator('#jtAttempt').selectOption('failed');
      assert.equal(await tbl.page.locator('.jt-table tbody tr').count(), 1);
      assert.equal(await failedRow.isVisible(), true);
      await tbl.page.locator('#jtAttempt').selectOption('');

      // 1-click row Regenerate sends useSavedTailoring=true without any blocking dialog and swaps Open to the In-Progress spinner icon.
      await failedRow.locator('button[data-table-regen="103"]').click();
      await tbl.page.waitForFunction(() => document.querySelector('tr[data-id="103"]')?.innerText.includes('In progress') && Boolean(document.querySelector('tr[data-id="103"] button[data-in-progress="true"]')));
      assert.equal(generates.at(-1)?.id, 103);
      assert.equal(generates.at(-1)?.body?.useSavedTailoring, true);

      // 1-click Remove & archive grays out row 103 immediately.
      await failedRow.locator('button[data-table-archive="103"]').click();
      await tbl.page.waitForFunction(() => document.querySelector('tr[data-id="103"]')?.dataset.archived === 'true');
      assert.deepEqual(archives.at(-1)?.postingIds, [103]);

      await row.locator('button[data-table-submitted="102"]').click();
      await tbl.page.waitForFunction(() => document.querySelector('tr[data-id="102"]')?.dataset.submitted === 'true');
      const rowOpacity = await row.evaluate((el) => Number(getComputedStyle(el).opacity));
      assert.ok(rowOpacity < 0.6, `Table row grays out in place (opacity=${rowOpacity})`);
      assert.equal(await row.locator('button[data-table-submitted="102"]').isDisabled(), true);
      assert.equal(await row.locator('.jt-status-btn').getAttribute('data-status-submitted'), 'true', 'Status icon flips to solid ✓ Complete');
      assert.equal(await row.locator('button[data-table-open="102"]').getAttribute('data-done'), 'true', 'Open icon switches to view-only Applications mode');
      assert.deepEqual(writes.at(-1), { id: 102, body: { status: 'applied' } });
    } finally {
      await tbl.context.close();
    }

    // Verify view-only Applications document review (?view=status&application=102&documents=1) expands Submitted documents immediately without Edit/Regenerate buttons.
    const viewOnlyHandler = ({ url }) => {
      const p = url.pathname;
      if (p === '/api/auth/user') return { json: { authenticated: true, tenant: 't-1', principal_id: 'p-1' } };
      if (p === '/api/career-hunter/resume/state') return { json: { hasResume: true, roles: 3, indexing: false } };
      if (p === '/api/career-hunter/experience-bank') return { json: { revision: 1, entries: [], last: null } };
      if (p === '/api/career-hunter/apply-runs') return { json: { runs: [] } };
      if (p === '/api/career-hunter/jobs/102') {
        return { json: { job: { id: 102, ats_job_id: 'Req9988', title: 'Sr. Software Engineer', company: 'Home Depot', location: 'Remote', status: 'applied', applied_at: '2026-12-08T02:00:00Z', application_source: 'manual-mark', has_resume: true, has_cover: true, board: {} } } };
      }
      if (p === '/api/career-hunter/resume') return { status: 200, contentType: 'text/html', body: '<!doctype html><body><p>Submitted Preview</p></body>' };
      return { json: {} };
    };
    const roScreen = await openScreen(browser, 'career-application.html', viewOnlyHandler, { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '?view=status&application=102&documents=1');
    try {
      await roScreen.page.locator('#submittedDocuments').waitFor({ state: 'visible' });
      assert.equal(await roScreen.page.locator('#submittedDocuments').isHidden(), false, 'Submitted documents panel open immediately in view-only mode');
      assert.equal(await roScreen.page.getByRole('button', { name: 'Edit documents' }).count(), 0, 'view-only mode has no Edit documents button');
    } finally {
      await roScreen.context.close();
    }

    // Verify paused/failed job page lets the candidate navigate back to 1 · Tailor and 2 · Review documents to regenerate.
    const pausedJobHandler = ({ url }) => {
      const p = url.pathname;
      if (p === '/api/auth/user') return { json: { authenticated: true, tenant: 't-1', principal_id: 'p-1' } };
      if (p === '/api/career-hunter/resume/state') return { json: { hasResume: true, roles: 3, indexing: false } };
      if (p === '/api/career-hunter/experience-bank') return { json: { revision: 1, entries: [], last: null } };
      if (p === '/api/career-hunter/apply-runs') {
        return { json: { runs: [{ id: '33333333-3333-4333-8333-333333333333', postingId: 103, status: 'paused', reason: 'Paused at My Experience.', live: {} }] } };
      }
      if (p === '/api/apply/cards') return { json: { cards: [], kept: [] } };
      if (p === '/api/career-hunter/jobs/103') {
        return { json: { job: { id: 103, ats_job_id: 'Req165384', title: 'Agentic AI Engineer', company: 'Home Depot', location: 'Remote', url: 'https://homedepot.wd5.myworkdayjobs.com/CareerDepot/job/REMOTE/Agentic_Req165384', status: 'generated', has_resume: true, has_cover: true, board: {}, application: { needsGeneration: false, draft: { revision: 1, guidance: '', experienceIds: [], experienceChosen: true } } } } };
      }
      if (p === '/api/career-hunter/resume') return { status: 200, contentType: 'text/html', body: '<!doctype html><body><p>Preview</p></body>' };
      return { json: {} };
    };
    const appScreen = await openScreen(browser, 'career-application.html', pausedJobHandler, { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '?application=103');
    try {
      await appScreen.page.locator('#assistRun').waitFor();
      assert.equal((await appScreen.page.locator('.steps [aria-current="step"]').innerText()).trim(), '3 · Send');
      assert.equal(await appScreen.page.getByRole('button', { name: 'Regenerate résumé & cover letter' }).isVisible(), true);
      await appScreen.page.locator('.steps').getByRole('button', { name: '1 · Tailor' }).click();
      await appScreen.page.getByRole('heading', { name: 'What should this application emphasize?' }).waitFor();
      assert.equal((await appScreen.page.locator('.steps [aria-current="step"]').innerText()).trim(), '1 · Tailor');
      await appScreen.page.locator('.steps').getByRole('button', { name: '2 · Review documents' }).click();
      await appScreen.page.getByRole('heading', { name: 'Review the documents for this job' }).waitFor();
      assert.equal((await appScreen.page.locator('.steps [aria-current="step"]').innerText()).trim(), '2 · Review documents');
    } finally {
      await appScreen.context.close();
    }

    // Verify History screen renders archived outcomes, stats, and search.
    const histHandler = ({ url }) => {
      if (url.pathname === '/api/auth/user') return { json: { authenticated: true, tenant: 't-1', principal_id: 'p-1' } };
      if (url.pathname === '/api/career-hunter/history') {
        return {
          json: {
            retentionDays: 90,
            lastPurgedAt: '2026-12-08T01:00:00Z',
            stats: { total: 2, submitted: 1, failed: 1, removed: 0, pendingOver90Days: 0 },
            items: [
              { postingId: 104, req: 'Req158922', company: 'Home Depot', title: 'Backend Engineer II', outcome: 'submitted', detail: 'Applied', eventAt: '2026-09-01T12:00:00Z', archivedAt: '2026-12-08T01:00:00Z' },
              { postingId: 103, req: 'Req165384', company: 'Home Depot', title: 'Agentic AI Engineer', outcome: 'failed', detail: 'Failed', eventAt: '2026-12-07T18:00:00Z', archivedAt: '2026-12-08T01:05:00Z' },
            ],
          },
        };
      }
      return { json: {} };
    };
    const histScreen = await openScreen(browser, 'career-history.html', histHandler, { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '');
    try {
      await histScreen.page.locator('tr[data-history-id="104"]').waitFor();
      assert.equal(await histScreen.page.locator('tr[data-history-id]').count(), 2);
      await histScreen.page.getByRole('tab', { name: 'Failed' }).click();
      assert.equal(await histScreen.page.locator('tr[data-history-id]').count(), 1);
      assert.match(await histScreen.page.locator('tr[data-history-id="103"]').innerText(), /Req165384/);
    } finally {
      await histScreen.context.close();
    }

    // Verify Home hosts the status, device, regenerate, and fill-in queue panels moved off My jobs.
    const homeScreen = await openScreen(browser, 'career-home.html', handler, { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '');
    try {
      await homeScreen.page.locator('#homeOps #regenerate:not([hidden])').waitFor();
      await homeScreen.page.locator('#homeOps #applyBatch:not([hidden])').waitFor();
      await homeScreen.page.locator('#homeOps #applyReady:not([hidden])').waitFor();
      assert.equal(await homeScreen.page.locator('#homeOps #regenerate').isVisible(), true);
      assert.equal(await homeScreen.page.locator('#homeOps #applyBatch').isVisible(), true);
      assert.equal(await homeScreen.page.locator('#homeOps #applyReady').isVisible(), true);
    } finally {
      await homeScreen.context.close();
    }

    // Verify pasting a missing job description survives page reloads and clicking Generate shows the async Continue browsing popup immediately (even behind an active run).
    const pastePayloads = [];
    const mantechDesc = 'ManTech seeks a Principal AI Systems Architect to lead agentic cloud platforms, mentor mission engineering teams, and deliver high-assurance federal software across distributed environments. '.repeat(2).trim();
    const pasteHandler = ({ method, url, body }) => {
      const p = url.pathname;
      if (p === '/api/auth/user') return { json: { authenticated: true, tenant: 't-1', principal_id: 'p-1' } };
      if (p === '/api/career-hunter/resume/state') return { json: { hasResume: true, roles: 3, indexing: false } };
      if (p === '/api/career-hunter/experience-bank') return { json: { revision: 1, entries: [], last: null } };
      if (p === '/api/career-hunter/apply-runs') return { json: { runs: [] } };
      if (p === '/api/apply/cards') return { json: { cards: [], kept: [] } };
      if (p === '/api/career-hunter/jobs/2999834') {
        return {
          json: {
            job: {
              id: 2999834, ats_job_id: 'R-2999834', title: 'Principal AI Systems Architect', company: 'ManTech', location: 'Herndon, VA',
              url: 'https://mantech.wd1.myworkdayjobs.com/External/job/Herndon/Principal-AI_R-2999834',
              description: '', status: 'promoted', has_resume: false, has_cover: false, board: { favorite: true, phase: 'queued' },
              details_needed: { title: 'Paste the job description to prepare', why: 'ManTech hides job text behind scripts.' },
              application: { needsGeneration: true, busy: false, draft: { revision: 0, guidance: '', experienceIds: [], experienceChosen: false } },
            },
          },
        };
      }
      if (p === '/api/career-hunter/jobs/2999834/generate' && method === 'POST') {
        pastePayloads.push(body);
        return { status: 409, json: { error: 'career_run_in_progress' } };
      }
      return { json: {} };
    };
    const pasteScreen = await openScreen(browser, 'career-application.html', pasteHandler, { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '?application=2999834');
    try {
      const box = pasteScreen.page.locator('#pastedDescription');
      await box.waitFor();
      await box.fill(mantechDesc);
      await pasteScreen.page.reload();
      await pasteScreen.page.locator('#pastedDescription').waitFor();
      assert.equal(await pasteScreen.page.locator('#pastedDescription').inputValue(), mantechDesc, 'pasted job description survives screen reload');
      const genBtn = pasteScreen.page.getByRole('button', { name: 'Generate résumé & cover letter' });
      assert.equal(await genBtn.isEnabled(), true);
      await genBtn.click();
      await pasteScreen.page.locator('#asyncGenerateBackdrop:not([hidden])').waitFor();
      assert.equal((await pasteScreen.page.locator('#applicationState').innerText()).trim(), 'Generating documents');
      assert.match(await pasteScreen.page.locator('#asyncGenerateText').innerText(), /about 5 minutes/);
      assert.equal(await pasteScreen.page.locator('#asyncGenerateBrowse').isVisible(), true);
      assert.equal(pastePayloads.at(-1)?.jobDescription, mantechDesc);
      assert.equal(pastePayloads.at(-1)?.asyncQueue, true);
      await pasteScreen.page.locator('#asyncGenerateStay').click();
      assert.equal(await pasteScreen.page.locator('#asyncGenerateBackdrop').isHidden(), true);
      assert.equal(await pasteScreen.page.locator('#generationStatusCard').isVisible(), true);
      assert.match(await pasteScreen.page.locator('#generationBadgeText').innerText(), /Queued in background/);
      assert.match(await pasteScreen.page.locator('#generationElapsed').innerText(), /\d+s/);
    } finally {
      await pasteScreen.context.close();
    }

    // Verify Desktop New matches supports switching to Table view with Posted column, Min match filter, and compact single-line icon buttons.
    const matchesTable = await openScreen(browser, 'career-job-lists.html', handler, { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '?view=matches');
    try {
      await matchesTable.page.getByRole('tab', { name: 'Table' }).click();
      await matchesTable.page.locator('#jobsTable tr[data-id="102"]').waitFor();
      assert.equal(await matchesTable.page.locator('#jtMinMatch').isVisible(), true);
      assert.equal(await matchesTable.page.locator('tr[data-id="102"] button[data-table-save="102"]').isVisible(), true);
      assert.equal(await matchesTable.page.locator('tr[data-id="102"] button[data-table-dismiss="102"]').isVisible(), true);
    } finally {
      await matchesTable.context.close();
    }
  } finally {
    await browser.close();
  }
});

test('Manual Remove & Archive and 90-day retention sweep delete packet files while keeping lightweight stats in job-history.json', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'career-hist-90d-'));
  const db = makeDb();
  try {
    db.exec('ALTER TABLE corpus.postings_corpus ADD COLUMN ats_job_id TEXT');
    db.prepare("UPDATE corpus.postings_corpus SET ats_job_id='Req165384' WHERE id=103").run();
    db.prepare("UPDATE corpus.postings_corpus SET ats_job_id='Req158922', posted_date='2026-08-01', first_seen_at='2026-08-01T00:00:00Z' WHERE id=104").run();
    db.prepare("UPDATE user_signals SET applied_at='2026-08-05T12:00:00Z' WHERE posting_id=104").run();

    const pkt103 = path.join(dir, 'applications', 'Home-Depot__103');
    const pkt104 = path.join(dir, 'applications', 'Home-Depot__104');
    fs.mkdirSync(pkt103, { recursive: true });
    fs.mkdirSync(pkt104, { recursive: true });
    fs.writeFileSync(path.join(pkt103, 'Resume_ATS.pdf'), '%PDF-103');
    fs.writeFileSync(path.join(pkt103, 'Resume_Parse.docx'), 'PK-103');
    fs.writeFileSync(path.join(pkt104, 'Resume_ATS.pdf'), '%PDF-104');
    db.prepare('UPDATE user_signals SET resume_path=?, cover_path=? WHERE posting_id=103').run(path.join(pkt103, 'Resume_ATS.pdf'), path.join(pkt103, 'Resume_ATS.pdf'));
    db.prepare('UPDATE user_signals SET resume_path=? WHERE posting_id=104').run(path.join(pkt104, 'Resume_ATS.pdf'));
    boardState.updateBoardState(dir, 103, { favorite: true, pinned: true, savedAt: '2026-12-07T10:00:00Z' });
    boardState.updateBoardState(dir, 104, { favorite: true, savedAt: '2026-08-05T10:00:00Z' });

    // 1. Manual Remove & Archive on failed job 103 deletes its packet directory and records outcome='failed' with Req165384.
    const manual = historyArchive.archivePostings(dir, db, [103], { reason: 'manual', forcedOutcome: 'failed', now: Date.parse('2026-12-08T02:00:00Z') });
    assert.equal(manual.archived, 1);
    assert.equal(fs.existsSync(pkt103), false, 'packet directory and résumés for 103 deleted from disk');
    assert.equal(boardState.readBoardState(dir).jobs[103].archived, true);
    assert.equal(boardState.favoriteIds(boardState.readBoardState(dir), db).includes(103), false);

    // 2. 90-day retention sweep archives >90d submitted job 104, deletes its packet files, and keeps stats in job-history.json.
    const swept = historyArchive.sweepNinetyDayArchive(dir, db, { force: true, now: Date.parse('2026-12-08T02:00:00Z') });
    assert.equal(swept.archived, 1);
    assert.equal(fs.existsSync(pkt104), false, '>90d packet directory for 104 deleted from disk');

    const view = historyArchive.listHistoryView(dir, db, { now: Date.parse('2026-12-08T02:00:00Z') });
    assert.deepEqual(view.stats, { total: 2, submitted: 1, failed: 1, removed: 0, pendingOver90Days: 0 });
    const byId = Object.fromEntries(view.items.map((x) => [x.postingId, x]));
    assert.equal(byId[103].req, 'Req165384');
    assert.equal(byId[103].outcome, 'failed');
    assert.equal(byId[104].req, 'Req158922');
    assert.equal(byId[104].outcome, 'submitted');
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('1-click row regeneration (useSavedTailoring: true) includes personal project by default and preserves explicit per-job decisions', async () => {
  const { createRouter } = await import('./helpers/career-route-harness.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-regen-tailor-'));
  const prevRoot = process.env.JOBHUNTER_STORE_ROOT;
  process.env.JOBHUNTER_STORE_ROOT = root;
  const startedRuns = [];
  const router = createRouter();
  try {
    clearCareerRequireCache();
    const loaded = loadCompiledModules({
      board: 'routes/career-board-routes.js',
      store: 'routes/career-user-store.js',
      bank: 'lib/career-experience-bank.js',
    }, {
      'better-sqlite3': Database,
      'express': { Router: () => router },
      './career-authorization': { registerCareerAuthorization() {} },
      './career-autofill-routes': { loadAutofillProfile: async () => ({}) },
      './career-engine-dispatch': {
        runCareerCliAsync: async (_pool, _sub, verb, env) => { startedRuns.push({ verb, env }); return { started: true }; },
        runCareerCliAwait: async () => ({ ok: true, out: '{}' }),
      },
      './career-engine-runner': {
        nativeEngineRunStatus: async () => null,
        nativeRunInProgress: async () => false,
        tryAcquireRun: () => ({ status: 'ok' }),
        releaseRun: () => {},
      },
    });
    loaded.modules.board.registerCareerBoardRoutes(router, { pool: { async query() { return { rows: [] }; } } });

    const sub = 'owner-tailor';
    const paths = loaded.modules.store.userPaths(sub);
    fs.mkdirSync(path.dirname(paths.corpusDb), { recursive: true });
    fs.mkdirSync(paths.userDir, { recursive: true });
    fs.writeFileSync(path.join(paths.userDir, 'career_db.json'), JSON.stringify({
      profile: { name: 'Avery Quinn' },
      oss_portfolio: { name: 'Open Swarm Platform', skills: ['Rust', 'TypeScript'] },
    }));
    const cdb = new Database(paths.corpusDb);
    cdb.exec('CREATE TABLE companies(id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE postings_corpus(id INTEGER PRIMARY KEY, company_id INTEGER, title TEXT, description TEXT, url TEXT, location TEXT, posted_date TEXT, posted_at TEXT, first_seen_at TEXT, active INTEGER);');
    const today = new Date().toISOString().slice(0, 10);
    cdb.prepare("INSERT INTO companies VALUES(1,'Acme')").run();
    cdb.prepare("INSERT INTO postings_corpus VALUES(10,1,'Principal Engineer','Build distributed Rust systems.','https://acme.example/jobs/10','Remote',?,?,?,1)").run(today, today, today);
    cdb.prepare("INSERT INTO postings_corpus VALUES(11,1,'Staff Engineer','Build cloud services.','https://acme.example/jobs/11','Remote',?,?,?,1)").run(today, today, today);
    cdb.close();
    const udb = new Database(paths.userDb);
    udb.exec('CREATE TABLE user_signals(posting_id INTEGER PRIMARY KEY, status TEXT, applied_at TEXT, promoted_at TEXT, notes TEXT, resume_path TEXT, cover_path TEXT, ai_fit_score REAL, ai_model TEXT)');
    udb.prepare("INSERT INTO user_signals VALUES(10,'generated',NULL,?,NULL,'/p/10/r.pdf','/p/10/c.pdf',88,'m')").run(today);
    udb.prepare("INSERT INTO user_signals VALUES(11,'generated',NULL,?,NULL,'/p/11/r.pdf','/p/11/c.pdf',85,'m')").run(today);
    udb.close();

    const call = (method, urlPath, body = {}) => new Promise((resolve, reject) => {
      const found = router.find(method, urlPath);
      const out = { status: 200 };
      const res = { status(n) { out.status = n; return res; }, setHeader() {}, json(json) { resolve({ ...out, json }); return res; } };
      Promise.resolve(found.handler({ method, oidc: { user: { sub } }, params: found.params, body, query: {}, headers: {} }, res)).catch(reject);
    });

    // Case 1: No prior choice on job 10 -> defaults to including active personal project ('saved-portfolio').
    const r1 = await call('POST', '/jobs/10/generate', { documents: true, useSavedTailoring: true });
    assert.equal(r1.status, 202);
    assert.deepEqual(JSON.parse(startedRuns.at(-1).env.CH_EXPERIENCE_IDS), [loaded.modules.bank.LEGACY]);

    // Case 2: Explicit decision on job 11 excluding personal project (experienceIds: [], experienceChosen: true) -> preserved!
    const bankRev = loaded.modules.bank.read(paths.userDir).revision;
    const savedChoice = await call('POST', '/jobs/11/status', { draft: { revision: 0, guidance: 'Focus on Go.', experienceIds: [], experienceRevision: bankRev, experienceChosen: true } });
    assert.equal(savedChoice.status, 200);
    const r2 = await call('POST', '/jobs/11/generate', { documents: true, useSavedTailoring: true });
    assert.equal(r2.status, 202);
    assert.deepEqual(JSON.parse(startedRuns.at(-1).env.CH_EXPERIENCE_IDS), []);
    assert.equal(startedRuns.at(-1).env.CH_GUIDANCE, 'Focus on Go.');
  } finally {
    if (prevRoot === undefined) delete process.env.JOBHUNTER_STORE_ROOT; else process.env.JOBHUNTER_STORE_ROOT = prevRoot;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('pasted jobDescription is persisted to job-context immediately and queues asynchronously (202 queued) when engine is busy', async () => {
  const { createRouter } = await import('./helpers/career-route-harness.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-paste-async-'));
  const prevRoot = process.env.JOBHUNTER_STORE_ROOT;
  process.env.JOBHUNTER_STORE_ROOT = root;
  const router = createRouter();
  try {
    clearCareerRequireCache();
    const loaded = loadCompiledModules({
      board: 'routes/career-board-routes.js',
      store: 'routes/career-user-store.js',
      ctxMod: 'lib/career-job-context.js',
    }, {
      'better-sqlite3': Database,
      'express': { Router: () => router },
      './career-authorization': { registerCareerAuthorization() {} },
      './career-autofill-routes': { loadAutofillProfile: async () => ({}) },
      './career-engine-dispatch': {
        runCareerCliAsync: async () => ({ started: false, limitReason: 'in-progress' }),
        runCareerCliAwait: async () => ({ ok: true, out: '{}' }),
      },
      './career-engine-runner': {
        nativeEngineRunStatus: async () => ({ runs: [{ id: 'busy-1' }] }),
        nativeRunInProgress: async () => true,
        tryAcquireRun: () => ({ status: 'busy' }),
        releaseRun: () => {},
      },
    });
    loaded.modules.board.registerCareerBoardRoutes(router, { pool: { async query() { return { rows: [] }; } } });

    const sub = 'owner-mantech';
    const paths = loaded.modules.store.userPaths(sub);
    fs.mkdirSync(path.dirname(paths.corpusDb), { recursive: true });
    fs.mkdirSync(paths.userDir, { recursive: true });
    fs.writeFileSync(path.join(paths.userDir, 'career_db.json'), JSON.stringify({ profile: { name: 'Avery Quinn' } }));

    const cdb = new Database(paths.corpusDb);
    cdb.exec(`CREATE TABLE companies(id INTEGER PRIMARY KEY, name TEXT, ats_type TEXT, ats_token TEXT);
      CREATE TABLE postings_corpus(id INTEGER PRIMARY KEY, company_id INTEGER, ats_job_id TEXT, title TEXT, description TEXT, url TEXT, location TEXT, department TEXT, job_type TEXT, posted_date TEXT, posted_at TEXT, first_seen_at TEXT, state TEXT, city TEXT, remote INTEGER, lat REAL, lon REAL, salary_min REAL, salary_max REAL, salary_currency TEXT, salary_period TEXT, salary_raw TEXT, salary_source TEXT, active INTEGER);`);
    const today = new Date().toISOString().slice(0, 10);
    cdb.prepare("INSERT INTO companies VALUES(5,'ManTech','custom','mantech')").run();
    cdb.prepare("INSERT INTO postings_corpus(id,company_id,ats_job_id,title,description,url,location,posted_date,posted_at,first_seen_at,remote,active) VALUES(2999834,5,'R-2999834','Principal AI Architect','','https://mantech.example/jobs/2999834','Herndon, VA',?,?,?,0,1)").run(today, today, today);
    cdb.close();

    const udb = new Database(paths.userDb);
    udb.exec('CREATE TABLE user_signals(posting_id INTEGER PRIMARY KEY, status TEXT, applied_at TEXT, promoted_at TEXT, resume_path TEXT, cover_path TEXT, ai_fit_score REAL, ai_model TEXT)');
    udb.prepare("INSERT INTO user_signals VALUES(2999834,'promoted',NULL,?,NULL,NULL,NULL,'{\"needsDetails\":true}')").run(today);
    udb.close();

    const call = (method, urlPath, body = undefined) => new Promise((resolve, reject) => {
      const found = router.find(method, urlPath);
      const out = { status: 200 };
      const res = { status(n) { out.status = n; return res; }, setHeader() {}, json(json) { resolve({ ...out, json }); return res; } };
      Promise.resolve(found.handler({ method, oidc: { user: { sub } }, params: found.params, body: body || {}, query: {}, headers: {} }, res)).catch(reject);
    });

    const pastedText = 'ManTech seeks a Principal AI Architect to design multi-agent federal systems, lead secure cloud deployments, and mentor engineering teams across mission programs. '.repeat(3).trim();
    const genRes = await call('POST', '/jobs/2999834/generate', {
      documents: true,
      guidance: 'Highlight federal AI architecture.',
      experienceIds: [],
      experienceChosen: true,
      asyncQueue: true,
      jobDescription: pastedText,
    });
    assert.equal(genRes.status, 202);
    assert.equal(genRes.json.status, 'queued');
    assert.equal(genRes.json.queued, true);

    // Pasted description was durably written to job-context/2999834.json BEFORE engine start.
    const ctxPath = path.join(paths.userDir, 'job-context', '2999834.json');
    assert.equal(fs.existsSync(ctxPath), true);
    const savedCtx = JSON.parse(fs.readFileSync(ctxPath, 'utf8'));
    assert.equal(savedCtx.basis, 'person-pasted');
    assert.equal(savedCtx.description, pastedText);

    // Job is queued in regenerate-queue.json so it runs asynchronously right after the active job finishes.
    const rq = JSON.parse(fs.readFileSync(path.join(paths.userDir, 'regenerate-queue.json'), 'utf8'));
    assert.equal(rq.state, 'running');
    assert.deepEqual(rq.entries.map((e) => e.postingId), [2999834]);
  } finally {
    if (prevRoot === undefined) delete process.env.JOBHUNTER_STORE_ROOT; else process.env.JOBHUNTER_STORE_ROOT = prevRoot;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
