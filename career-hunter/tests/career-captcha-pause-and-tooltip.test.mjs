/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | 1.82.4: verify passive CAPTCHA-blocked detection (`isCaptchaBlocked`, `captchaBlocked`, `failedCaptcha` on `GET /jobs?status=queue`), instant `Blocked by CAPTCHA` hover/focus tooltip (`title` + `data-captcha-tip` + `data-captcha-blocked="true"`) across Failed (`career-didnt-go-through.js`), Step 3 · Send (`career-apply-assist.js`), Prepared List & Table (`career-job-lists.js`, `career-jobs-table.js`), and the per-job resubmit drawer (`career-answers-review.js`), plus zero-interior-period filename sanitization for Oracle Taleo upload validators.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createRouter, loadCompiledModules } from './helpers/career-route-harness.mjs';
import { openScreen, playwright, DESKTOP } from './helpers/ux-page.mjs';

const require = createRequire(import.meta.url);
const Database = require('../../scripts/toolchain/node_modules/better-sqlite3');
const { modules: coreLibs } = loadCompiledModules({
  didntGoThrough: 'lib/career-didnt-go-through.js',
  applyPacket: 'lib/career-apply-packet.js',
}, { 'better-sqlite3': Database });
const { didntGoThrough, applyPacket } = coreLibs;
const docxExport = require('../lib/career-docx-export');
const downloadFiles = require('../lib/career-download-files');

const EXPECTED_TIP = 'Blocked by CAPTCHA — stay available at your browser to solve the CAPTCHA within the 5-minute window so Career can pick back up and continue automatically.';
const EXPECTED_LIVE = 'Paused for CAPTCHA (5-minute timeout) — solve the CAPTCHA in the Chrome window and Career will pick right back up and continue automatically.';

function seedCaptchaStore() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-captcha-store-'));
  const userDir = path.join(root, 'users', 'captcha-owner');
  fs.mkdirSync(userDir, { recursive: true });
  const dbPath = path.join(userDir, 'signals.sqlite');
  const db = new Database(dbPath);
  db.exec(`
    CREATE TABLE postings_corpus (
      id INTEGER PRIMARY KEY, company_id INTEGER, ats_job_id TEXT, title TEXT, location TEXT, url TEXT,
      posted_date TEXT, first_seen_at TEXT, job_type TEXT, remote INTEGER, state TEXT, city TEXT,
      lat REAL, lon REAL, salary_min REAL, salary_max REAL, salary_currency TEXT, salary_period TEXT,
      salary_source TEXT, target_role INTEGER DEFAULT 1, active INTEGER DEFAULT 1, description TEXT
    );
    CREATE TABLE companies (id INTEGER PRIMARY KEY, name TEXT, referral INTEGER DEFAULT 0, industry TEXT, source_lists TEXT, ats_type TEXT);
    CREATE TABLE user_signals (
      posting_id INTEGER PRIMARY KEY, fit_score REAL, ai_fit_score REAL, ai_fit_rationale TEXT,
      ai_scored_at TEXT, ai_model TEXT, ai_input_fingerprint TEXT, status TEXT, applied_at TEXT,
      promoted_at TEXT, generated_at TEXT, updated_at TEXT, notes TEXT, resume_path TEXT, cover_path TEXT,
      confirmation_path TEXT, application_source TEXT, application_task_id TEXT
    );
  `);
  const today = new Date().toISOString().slice(0, 10);
  db.prepare('INSERT INTO companies (id, name, ats_type) VALUES (1, ?, ?), (2, ?, ?)').run('Acme, Inc.', 'taleo', 'Beta Corp', 'workday');
  db.prepare('INSERT INTO postings_corpus (id, company_id, ats_job_id, title, url, remote, active, posted_date, first_seen_at) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)').run(201, 1, '3025934', 'Sr. Cloud Software Engineer', 'https://uhg.taleo.net/careersection/jobdetail.ftl?job=3025934', today, today);
  db.prepare('INSERT INTO postings_corpus (id, company_id, ats_job_id, title, url, remote, active, posted_date, first_seen_at) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)').run(203, 2, 'R-99', 'Platform Architect', 'https://beta.wd5.myworkdayjobs.com/en-US/Beta/job/Platform_R-99', today, today);
  db.prepare("INSERT INTO user_signals (posting_id, status, ai_fit_score, resume_path, cover_path, generated_at, updated_at) VALUES (201, 'generated', 92, 'r1.pdf', 'c1.pdf', ?, ?), (203, 'generated', 88, 'r2.pdf', 'c2.pdf', ?, ?)").run(today, today, today, today);
  const nowIso = new Date().toISOString(), futureIso = new Date(Date.now() + 3600_000).toISOString();
  const capId = '11111111-1111-4111-8111-111111111111', stopId = '22222222-2222-4222-8222-222222222222';
  fs.writeFileSync(path.join(userDir, 'apply-runs.json'), JSON.stringify({
    version: 1,
    runs: {
      [capId]: {
        id: capId, postingId: 201, status: 'paused', packetDigest: 'a'.repeat(64), site: 'taleo', origin: 'https://uhg.taleo.net', url: 'https://uhg.taleo.net/careersection/jobdetail.ftl?job=3025934',
        title: 'Sr. Cloud Software Engineer', company: 'Acme, Inc.', createdAt: nowIso, updatedAt: nowIso, expiresAt: futureIso,
        reason: "Paused: Career waited 5 minutes for you to solve the site's CAPTCHA check. Nothing was submitted. Press Go on when you are available to solve it.",
        live: { reason: { kind: 'check', text: 'Solve the check in the Chrome window.' } },
        attempts: [{ attempt: 1, workId: 'w-cap', startedAt: nowIso }], events: [{ kind: 'paused', at: nowIso }],
      },
      [stopId]: {
        id: stopId, postingId: 203, status: 'stopped', packetDigest: 'b'.repeat(64), site: 'workday', origin: 'https://beta.wd5.myworkdayjobs.com', url: 'https://beta.wd5.myworkdayjobs.com/en-US/Beta/job/Platform_R-99',
        title: 'Platform Architect', company: 'Beta Corp', createdAt: nowIso, updatedAt: nowIso, expiresAt: futureIso,
        reason: 'You stopped it. Nothing was submitted.',
        attempts: [{ attempt: 1, workId: 'w-stop', startedAt: nowIso }], events: [{ kind: 'stopped', at: nowIso }],
      },
    },
  }));
  return { root, userDir, db, dbPath };
}

test('didnt-go-through and compiled GET /jobs?status=queue propagate captchaBlocked -> failedCaptcha', async (t) => {
  assert.equal(didntGoThrough.isCaptchaBlocked('', { live: { reason: { kind: 'check' } } }, null), true);
  assert.equal(didntGoThrough.isCaptchaBlocked("Paused: Career waited 5 minutes for you to solve the site's CAPTCHA check.", null, null), true);
  assert.equal(didntGoThrough.isCaptchaBlocked('Verify you are human before continuing.', null, null), true);
  assert.equal(didntGoThrough.isCaptchaBlocked('You stopped it. Nothing was submitted.', null, null), false);

  const fixture = seedCaptchaStore();
  t.after(() => { try { fixture.db.close(); } catch {} fs.rmSync(fixture.root, { recursive: true, force: true }); });
  fixture.db.exec(`ATTACH DATABASE '${fixture.dbPath.replace(/'/g, "''")}' AS corpus`);

  const listed = didntGoThrough.listFor(fixture.userDir, didntGoThrough.dbJobRows(fixture.db), { wallMs: didntGoThrough.DEFAULT_WALL_MS });
  const capItem = listed.items.find((i) => i.postingId === 201);
  const stopItem = listed.items.find((i) => i.postingId === 203);
  assert.equal(capItem?.captchaBlocked, true);
  assert.equal(capItem?.action, 'go-on');
  assert.equal(stopItem?.captchaBlocked, false);

  const failedMap = didntGoThrough.failedItemsByPosting(fixture.userDir, fixture.db);
  assert.equal(failedMap.get(201)?.captchaBlocked, true);
  assert.equal(failedMap.get(203)?.captchaBlocked, false);
  fixture.db.close();

  const openAttached = () => {
    const conn = new Database(fixture.dbPath);
    conn.exec(`ATTACH DATABASE '${fixture.dbPath.replace(/'/g, "''")}' AS corpus`);
    return conn;
  };
  const { modules } = loadCompiledModules(
    { board: 'routes/career-board-routes.js' },
    {
      'better-sqlite3': Database,
      './career-user-store': {
        callerSub: () => 'captcha-owner',
        careerTenant: () => 'personal',
        openUserDb: openAttached,
        userPaths: () => ({ userDir: fixture.userDir }),
      },
    },
  );
  const router = createRouter();
  modules.board.registerCareerBoardRoutes(router, { pool: null });
  const getJobs = router.find('GET', '/jobs');
  const out = { status: 200, body: null };
  const res = { status(c) { out.status = c; return res; }, setHeader() { return res; }, json(v) { out.body = v; return res; } };
  await getJobs.handler({ query: { status: 'queue' }, headers: {} }, res);
  assert.equal(out.status, 200);
  const q201 = out.body.jobs.find((j) => Number(j.id) === 201);
  const q203 = out.body.jobs.find((j) => Number(j.id) === 203);
  assert.equal(q201?.failedApply, true);
  assert.equal(q201?.failedCaptcha, true);
  assert.equal(q203?.failedApply, true);
  assert.equal(q203?.failedCaptcha, false);
});

test('exported, downloaded, and Orbit-uploaded filenames strip interior periods for Taleo compatibility', () => {
  const exportedDocx = docxExport.packetFilename(
    { company: 'Acme, Inc.', reqTag: 'Req-3025934.1', name: 'Avery J. Quinn, Jr.' },
    'Sr. Cloud Software Engineer v2.0',
    'docx',
  );
  const exportedPdf = docxExport.packetFilename(
    { company: 'Acme, Inc.', reqTag: 'Req-3025934', name: 'Avery J. Quinn' },
    'Resume_Professional',
    'pdf',
  );
  assert.equal(exportedDocx.split('.').length, 2, `single extension dot in ${exportedDocx}`);
  assert.equal(exportedPdf.split('.').length, 2, `single extension dot in ${exportedPdf}`);
  assert.match(exportedDocx, /^Acme_Inc_Req-30259341_Avery_J_Quinn_Jr_Sr_Cloud_Software_Engineer_v\.docx$/);

  const safe = docxExport.safeFilename('Acme, Inc. - Sr. Cloud Software Engineer - Resume v2.0', 'docx');
  assert.equal(safe.split('.').length, 2, `single extension dot in ${safe}`);

  const cached = downloadFiles.fileName('Acme, Inc. - Sr. Cloud Software Engineer - Resume.docx', 'docx');
  assert.equal(cached.split('.').length, 2, `single extension dot in ${cached}`);
  assert.equal(cached, 'Acme_ Inc - Sr Cloud Software Engineer - Resume.docx');

  const docxBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
  const pdfBytes = Buffer.from('%PDF-1.7\n%%EOF\n');
  const pkt = applyPacket.build({
    posting: { id: 3025934, company: 'Acme, Inc.', title: 'Sr. Cloud Software Engineer - Remote', url: 'https://boards.greenhouse.io/acme/jobs/3025934' },
    profile: { firstName: 'Avery', lastName: 'Quinn', fullName: 'Avery Quinn', email: 'avery@example.test', phone: '555-0100' },
    careerDb: { roles: [{ title: 'Sr. Engineer', org: 'Example', start: '2021-01', end: 'Present', deliverables: ['Shipped platform.'] }] },
    resume: { experience: [{ title: 'Sr. Engineer', org: 'Example', span: 'Jan 2021 - Present', bullets: ['Shipped platform.'] }] },
    cover: { paragraphs: ['Hello team.'] },
    resumeDocx: docxBytes,
    resumePdf: pdfBytes,
    coverPdf: pdfBytes,
    answers: [],
    standing: {},
    attest: { terms: false, selfIdSignature: false },
    flags: { input: 'person-like', window: 'foreground', submit: 'stop-at-review' },
  });
  for (const doc of pkt.task.documents) {
    assert.equal(doc.name.split('.').length, 2, `Orbit upload filename has zero interior periods: ${doc.name}`);
    assert.match(doc.name, /^Acme, Inc - Sr Cloud Software Engineer - Remote - Job 3025934 - /);
  }
});

function captchaUiHandler({ url }) {
  const p = url.pathname;
  if (p === '/api/auth/user') return { json: { authenticated: true, tenant: 't-1', principal_id: 'p-1' } };
  if (p === '/api/career-hunter/resume/state') return { json: { hasResume: true, roles: 3, indexing: false } };
  if (p === '/api/career-hunter/jobs/stats') return { json: { saved: 0, queued: 2, byStatus: [] } };
  if (p === '/api/career-hunter/applications') return { json: { applications: [] } };
  if (p === '/api/apply-operator/workers') {
    return { json: { available: true, selectionConfigured: true, selectedDeviceId: 'dev-1', selectedDeviceName: 'spark-desk', workers: [{ id: 'dev-1', hostname: 'spark-desk', kind: 'orbit', platform: 'linux', connected: true, available: true, canControl: true, features: ['browser-apply'], tools: ['browser.control'] }] } };
  }
  if (p === '/api/career-hunter/saved-answers') return { json: { revision: 1, answers: {}, pause: { on: false, since: null } } };
  if (p === '/api/career-hunter/regenerate') return { json: { version: '1.82.4', olderCount: 0, olderIds: [], queue: { state: 'idle', counts: {}, entries: [] } } };
  if (p === '/api/career-hunter/apply-batch') return { json: { queue: { state: 'idle', counts: {}, entries: [] } } };
  if (p === '/api/career-hunter/apply-quality') return { json: { today: { submitted: 0, needsYou: 1, failed: 0 }, week: { submitted: 2, needsYou: 1, failed: 0 }, topReasons: [] } };
  if (p === '/api/career-hunter/answers-to-review' || p === '/api/career-hunter/answers-to-review/refresh') return { json: { count: 0, written: [], plain: [], automatic: [] } };
  if (p === '/api/apply/cards') return { json: { cards: [], kept: [] } };
  if (p === '/api/career-hunter/didnt-go-through') {
    return {
      json: {
        count: 3,
        unread: [],
        onComputer: [],
        items: [
          { postingId: 201, req: 'Req-3025934', url: 'https://uhg.taleo.net/careersection/jobdetail.ftl?job=3025934', title: 'Sr. Cloud Software Engineer', company: 'Acme, Inc.', site: 'Taleo', host: 'uhg.taleo.net', from: 'run', runId: 'run-cap', action: 'go-on', captchaBlocked: true, endedAt: '2026-12-10T02:00:00Z', what: "Paused: Career waited 5 minutes for you to solve the site's CAPTCHA check. Nothing was submitted. Press Go on when you are available to solve it.", next: 'Press Go on.', job: { status: 'generated', has_resume: true, has_cover: true } },
          { postingId: 202, req: 'Req-3025935', url: 'https://uhg.taleo.net/careersection/jobdetail.ftl?job=3025935', title: 'Principal Systems Architect', company: 'Acme, Inc.', site: 'Taleo', host: 'uhg.taleo.net', from: 'queue', runId: 'run-cap-2', action: 'approve-again', captchaBlocked: true, endedAt: '2026-12-10T01:50:00Z', what: 'Verify you are human before continuing.', next: 'Press Approve again.', job: { status: 'generated', has_resume: true, has_cover: true } },
          { postingId: 203, req: 'R-99', url: 'https://beta.wd5.myworkdayjobs.com/en-US/Beta/job/Platform_R-99', title: 'Platform Architect', company: 'Beta Corp', site: 'Workday', host: 'beta.wd5.myworkdayjobs.com', from: 'run', runId: 'run-stop', action: 'approve-again', captchaBlocked: false, endedAt: '2026-12-10T01:40:00Z', what: 'You stopped it. Nothing was submitted.', next: 'Press Approve again.', job: { status: 'generated', has_resume: true, has_cover: true } },
        ],
      },
    };
  }
  if (p === '/api/career-hunter/jobs') {
    return {
      json: {
        total: 2,
        exhausted: true,
        exclusions: [],
        jobs: [
          { id: 201, title: 'Sr. Cloud Software Engineer', company: 'Acme, Inc.', url: 'https://uhg.taleo.net/careersection/jobdetail.ftl?job=3025934', location: 'Remote', remote: 1, workplaceType: 'remote', status: 'generated', favorite: true, has_resume: 1, has_cover: 1, active: 1, ai_fit_score: 92, failedApply: true, failedCaptcha: true, failedReason: "Paused: Career waited 5 minutes for you to solve the site's CAPTCHA check." },
          { id: 203, title: 'Platform Architect', company: 'Beta Corp', url: 'https://beta.wd5.myworkdayjobs.com/en-US/Beta/job/Platform_R-99', location: 'Remote', remote: 1, workplaceType: 'remote', status: 'generated', favorite: true, has_resume: 1, has_cover: 1, active: 1, ai_fit_score: 88, failedApply: true, failedCaptcha: false, failedReason: 'You stopped it. Nothing was submitted.' },
        ],
      },
    };
  }
  return { json: {} };
}

test('Chromium UI: Failed, Send card, Prepared List/Table, and per-job drawer surface CAPTCHA pause notice and restart hover tooltip', async () => {
  const browser = await playwright().chromium.launch({ headless: true });
  try {
    const dg = await openScreen(browser, 'career-job-lists.html', captchaUiHandler, { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '?view=didnt-go-through');
    try {
      const goBtn = dg.page.locator('[data-dg-row="201"] button[data-dg-act="go-on"]');
      await goBtn.waitFor();
      assert.equal(await goBtn.getAttribute('data-captcha-blocked'), 'true');
      assert.equal(await goBtn.getAttribute('title'), EXPECTED_TIP);
      assert.equal(await goBtn.getAttribute('data-captcha-tip'), EXPECTED_TIP);
      await goBtn.hover();
      const afterContent = await goBtn.evaluate((el) => getComputedStyle(el, '::after').content);
      assert.match(afterContent, /Blocked by CAPTCHA/);

      const dlName = await dg.page.locator('[data-dg-row="201"] a[data-dg-dl="parse:docx"]').getAttribute('download');
      assert.equal(dlName.split('.').length, 2, `Failed row download strips interior periods: ${dlName}`);
      assert.match(dlName, /^Acme, Inc - Req-3025934 - Sr Cloud Software Engineer - Resume \(for upload\)\.docx$/);

      const againBtn = dg.page.locator('[data-dg-row="202"] button[data-dg-act="approve-again"]');
      assert.equal(await againBtn.getAttribute('data-captcha-blocked'), 'true');
      assert.equal(await againBtn.getAttribute('data-captcha-tip'), EXPECTED_TIP);

      const normalBtn = dg.page.locator('[data-dg-row="203"] button[data-dg-act="approve-again"]');
      assert.equal(await normalBtn.getAttribute('data-captcha-blocked'), null);
      assert.equal(await normalBtn.getAttribute('title'), 'Approve again — queue on your Chrome');
    } finally {
      await dg.context.close();
    }

    const prep = await openScreen(browser, 'career-job-lists.html', captchaUiHandler, { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '?view=queue');
    try {
      const row201 = prep.page.locator('article.job-row[data-job-id="201"]');
      await row201.waitFor();
      assert.equal(await row201.getAttribute('data-captcha-blocked'), 'true');
      const fillBtn = row201.locator('button[data-fill="201"]');
      assert.equal(await fillBtn.getAttribute('data-captcha-blocked'), 'true');
      assert.equal(await fillBtn.getAttribute('title'), EXPECTED_TIP);
      assert.equal(await fillBtn.getAttribute('data-captcha-tip'), EXPECTED_TIP);
      const row203Fill = prep.page.locator('article.job-row[data-job-id="203"] button[data-fill="203"]');
      assert.equal(await row203Fill.getAttribute('data-captcha-blocked'), null);

      await prep.page.locator('#jobsViewSwitch button[data-jobs-view="table"]').click();
      const tblStatus201 = prep.page.locator('#jobsTable tr[data-id="201"] .jt-status-issue');
      await tblStatus201.waitFor();
      assert.equal(await tblStatus201.getAttribute('data-captcha-blocked'), 'true');
      assert.equal(await tblStatus201.getAttribute('data-captcha-tip'), EXPECTED_TIP);
      const tblOpen201 = prep.page.locator('#jobsTable tr[data-id="201"] button[data-table-open="201"]');
      assert.equal(await tblOpen201.getAttribute('data-captcha-blocked'), 'true');
      assert.equal(await tblOpen201.getAttribute('title'), EXPECTED_TIP);

      await tblStatus201.click();
      const drawerSubmit = prep.page.locator('#careerJobQuestionsDialog button[data-jq-submit]');
      await drawerSubmit.waitFor();
      assert.equal(await drawerSubmit.getAttribute('data-captcha-blocked'), 'true');
      assert.equal(await drawerSubmit.getAttribute('data-captcha-tip'), EXPECTED_TIP);
    } finally {
      await prep.context.close();
    }

    const app = await openScreen(browser, 'career-application.html', captchaUiHandler, { ...DESKTOP, locale: 'en-US', timezoneId: 'UTC' }, '?application=201');
    try {
      const states = await app.page.evaluate(({ tip, live }) => {
        const waitingHtml = window.CareerApplyAssist.state({
          id: 'r-1', status: 'waiting', live: { line: 'Waiting for you', reason: { kind: 'check', text: 'Solve the check in the Chrome window.' } },
        });
        const pausedHtml = window.CareerApplyAssist.state({
          id: 'r-1', status: 'paused', expired: false,
          reason: "Paused: Career waited 5 minutes for you to solve the site's CAPTCHA check. Nothing was submitted. Press Go on when you are available to solve it.",
        });
        const plainPausedHtml = window.CareerApplyAssist.state({
          id: 'r-2', status: 'paused', expired: false, reason: 'Paused: Career waited 30 minutes for you to sign in.',
        });
        const host = document.createElement('div');
        document.body.append(host);
        host.innerHTML = waitingHtml;
        const liveNotice = host.querySelector('#assistCaptchaNotice[data-captcha-waiting="true"]')?.textContent || '';
        host.innerHTML = pausedHtml;
        const capGo = host.querySelector('button[data-action="assist-go-on"]');
        const capGoTip = capGo?.getAttribute('data-captcha-tip') || '';
        const capGoBlocked = capGo?.getAttribute('data-captcha-blocked') || '';
        capGo?.focus();
        const focusAfter = capGo ? getComputedStyle(capGo, '::after').content : '';
        host.innerHTML = plainPausedHtml;
        const plainGoBlocked = host.querySelector('button[data-action="assist-go-on"]')?.getAttribute('data-captcha-blocked') ?? null;
        return { liveNotice, capGoTip, capGoBlocked, focusAfter, plainGoBlocked, matchLive: liveNotice === live, matchTip: capGoTip === tip };
      }, { tip: EXPECTED_TIP, live: EXPECTED_LIVE });
      assert.equal(states.matchLive, true, states.liveNotice);
      assert.equal(states.matchTip, true, states.capGoTip);
      assert.equal(states.capGoBlocked, 'true');
      assert.match(states.focusAfter, /Blocked by CAPTCHA/);
      assert.equal(states.plainGoBlocked, null);
    } finally {
      await app.context.close();
    }
  } finally {
    await browser.close();
  }
});
