/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | 1.81.3: end-to-end unit, route, Python CLI, and real Chromium (1366x900 + 390x844) verification that yesterday-generated packets remain Ready with zero LLM calls, synthesize missing Resume_Parse.rtf deterministically, stamp today's submission date across cover-letter HTML/PDF/DOCX/RTF while preserving tailored résumé files and resume_generated_at, preserve historical dates on applied jobs (including alternate-family/format exports), and display "Résumé generated <date>" alongside "Cover letter dated <date>" with zero forced regeneration gate.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { loadCompiledModules, createRouter } from './helpers/career-route-harness.mjs';
import { applyHarness, writeLetter, packageRoot, WORKDAY } from './helpers/career-apply-fixture.mjs';
import { playwright, tools, ORIGIN } from './helpers/ux-page.mjs';

const LEVER = 'https://jobs.lever.co/sample/a7';
const require = createRequire(import.meta.url);
const API = '/api/career-hunter';
const DESKTOP = { viewport: { width: 1366, height: 900 } };
const PHONE_390 = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const YESTERDAY_ISO = '2026-12-04T20:00:00.000Z';
const TODAY_FIXED_ISO = '2026-12-05T18:00:00.000Z';
const pythonBin = process.env.JOBHUNTER_PYTHON || 'python3';

let browser, h, board, coverLetter, turn, companySent, boardRoutes, Database, store;
const prevTz = process.env.CAREER_TIME_ZONE;
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function extractDocxText(buf) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'career-cov-docx-'));
  try {
    const file = path.join(tmp, 'cover.docx');
    fs.writeFileSync(file, buf);
    return execFileSync(pythonBin, [
      '-c',
      'import re,sys,zipfile; xml=zipfile.ZipFile(sys.argv[1]).read("word/document.xml").decode("utf-8"); print(re.sub(r"<[^>]+>"," ",xml))',
      file,
    ], { encoding: 'utf8' }).replace(/\s+/g, ' ').trim();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function extractPdfText(buf) {
  const raw = buf.toString('latin1');
  try {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'career-cov-pdf-'));
    try {
      const file = path.join(tmp, 'cover.pdf');
      fs.writeFileSync(file, buf);
      return execFileSync('pdftotext', [file, '-'], { encoding: 'utf8' }).replace(/\s+/g, ' ').trim();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } catch {
    return raw;
  }
}

function callExpressRouter(router, { method = 'GET', reqPath, query = {}, body = undefined, userSub }) {
  return new Promise((resolve, reject) => {
    const headers = new Map();
    const res = {
      statusCode: 200,
      headers,
      body: null,
      setHeader(k, v) { headers.set(String(k).toLowerCase(), v); return this; },
      getHeader(k) { return headers.get(String(k).toLowerCase()); },
      status(c) { this.statusCode = c; return this; },
      type(t) { headers.set('content-type', t); return this; },
      json(v) { this.body = v; resolve(this); return this; },
      send(v) { this.body = v; resolve(this); return this; },
      sendFile(fp, cb) {
        try { this.body = fs.readFileSync(fp); resolve(this); }
        catch (err) { if (cb) cb(err); else reject(err); }
      },
      end() { resolve(this); return this; },
    };
    const match = router.find(method, reqPath);
    if (!match) { reject(new Error(`No route ${method} ${reqPath}`)); return; }
    const req = {
      method, path: reqPath, url: reqPath, query, params: match.params || {},
      body: body ?? {}, headers: {}, oidc: { user: { sub: userSub } },
      authContext: { principalSub: userSub, subject: userSub },
    };
    Promise.resolve(match.handler(req, res)).catch(reject);
  });
}

before(async () => {
  process.env.CAREER_TIME_ZONE = 'America/Chicago';
  browser = await playwright().chromium.launch({ headless: true });
  h = await applyHarness({ kernelWrites: true });
  const toolchain = path.join(packageRoot, '..', 'scripts/toolchain');
  Database = require(require.resolve('better-sqlite3', { paths: [toolchain] }));
  store = require('../routes/career-user-store.js');
  ({ modules: { board, coverLetter, turn, companySent, boardRoutes } } = loadCompiledModules({
    board: 'lib/career-board-state.js',
    coverLetter: 'lib/career-cover-letter.js',
    turn: 'lib/career-documents-turn.js',
    companySent: 'lib/career-company-sent.js',
    boardRoutes: 'routes/career-board-routes.js',
  }, { 'better-sqlite3': Database }));
});

after(async () => {
  if (prevTz === undefined) delete process.env.CAREER_TIME_ZONE;
  else process.env.CAREER_TIME_ZONE = prevTz;
  await browser?.close();
  await h?.stop();
});

function buildSampleRecord() {
  return {
    posting_id: 2831381,
    company: 'The Home Depot',
    title: 'Software Engineer II - Backend (Remote)',
    template_family: 'Technical',
    documents_revision: turn.documentsRevision(),
    profile_snapshot: {
      profile: {
        name: 'Alex Rivera', location: 'Austin, TX', phone: '555-0192',
        email: 'alex.rivera@example.test', linkedin: 'linkedin.com/in/alex-rivera',
      },
    },
    generated: {
      resume: { headline: 'Backend Software Engineer', summary: 'Distributed systems builder.', skills: ['Go', 'Python'] },
      cover: {
        date: 'December 4, 2026',
        greeting: 'Dear Hiring Team,',
        paragraphs: [
          'December 4, 2026',
          'I am excited to apply for the Software Engineer II - Backend role at The Home Depot.',
          'My background building resilient backend services aligns directly with your platform goals.',
        ],
        closing: 'Sincerely,',
      },
    },
  };
}

function seedUnitFolder(tmp) {
  const folder = path.join(tmp, 'Home_Depot__2831381');
  fs.mkdirSync(folder, { recursive: true });
  const resumePdfBytes = Buffer.from('%PDF-1.4\nTailored Resume Bytes Dec 4\n%%EOF');
  const resumeDocxBytes = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('Tailored Parse DOCX Dec 4')]);
  fs.writeFileSync(path.join(folder, 'Resume_ATS.pdf'), resumePdfBytes);
  fs.writeFileSync(path.join(folder, 'Resume_Parse.docx'), resumeDocxBytes);
  const record = buildSampleRecord();
  const appJsonPath = path.join(folder, 'application.json');
  fs.writeFileSync(appJsonPath, JSON.stringify(record, null, 2));
  writeLetter(folder, Date.parse(YESTERDAY_ISO));
  const row = {
    id: 2831381, status: 'generated', company: record.company, title: record.title,
    has_resume: 1, has_cover: 1, resume_path: path.join(folder, 'Resume_ATS.pdf'),
    cover_path: path.join(folder, 'CoverLetter.pdf'), generated_at: YESTERDAY_ISO,
  };
  return { folder, record, row, appJsonPath, resumePdfBytes, resumeDocxBytes, receipt: { phase: 'ready', completedAt: YESTERDAY_ISO } };
}

function assertAllFamiliesStamped({ folder, row, receipt, nowMs }) {
  for (const fam of ['Standard', 'Professional', 'Leadership', 'Technical']) {
    const famOut = coverLetter.ensureCurrentCoverLetter({ folder, row, receipt, family: fam, nowMs, persist: false });
    assert.match(famOut.html, /December 5, 2026/);
    assert.doesNotMatch(famOut.html, /December 4, 2026/);
    assert.match(extractPdfText(famOut.pdf), /December 5, 2026/, `${fam} PDF carries submission date`);
    assert.doesNotMatch(extractPdfText(famOut.pdf), /December 4, 2026/, `${fam} PDF has zero yesterday date`);
    assert.match(extractDocxText(famOut.docx), /December 5, 2026/, `${fam} DOCX carries submission date`);
    assert.doesNotMatch(extractDocxText(famOut.docx), /December 4, 2026/, `${fam} DOCX has zero yesterday date`);
    const rtfText = famOut.rtf.toString('latin1');
    assert.ok(rtfText.startsWith('{\\rtf1\\ansi'), `${fam} RTF header valid`);
    assert.match(rtfText, /December 5, 2026/, `${fam} RTF carries submission date`);
    assert.doesNotMatch(rtfText, /December 4, 2026/, `${fam} RTF has zero yesterday date`);
  }
}

function assertAppliedPreservesHistoricalDate({ tmp, record, row, receipt, nowMs }) {
  const appliedFolder = path.join(tmp, 'Submitted__99');
  fs.mkdirSync(appliedFolder, { recursive: true });
  fs.writeFileSync(path.join(appliedFolder, 'application.json'), JSON.stringify(record, null, 2));
  writeLetter(appliedFolder, Date.parse(YESTERDAY_ISO));
  fs.writeFileSync(path.join(appliedFolder, 'CoverLetter.pdf'), Buffer.from('%PDF-1.4\nSubmitted December 4, 2026\n%%EOF'));
  const appliedRow = { ...row, status: 'applied' };
  const sameFam = coverLetter.ensureCurrentCoverLetter({ folder: appliedFolder, row: appliedRow, receipt, nowMs, persist: true });
  assert.equal(sameFam.refreshed, false);
  assert.equal(sameFam.dateWords, 'December 4, 2026');
  assert.match(sameFam.html, /December 4, 2026/);
  assert.match(extractDocxText(sameFam.docx), /December 4, 2026/, 'missing CoverLetter.docx sibling on applied job keeps historical date');
  assert.doesNotMatch(extractDocxText(sameFam.docx), /December 5, 2026/);

  const altFam = coverLetter.ensureCurrentCoverLetter({ folder: appliedFolder, row: appliedRow, receipt, family: 'Leadership', nowMs, persist: false });
  assert.equal(altFam.refreshed, false);
  assert.equal(altFam.dateWords, 'December 4, 2026');
  assert.match(altFam.html, /December 4, 2026/);
  assert.doesNotMatch(altFam.html, /December 5, 2026/);
  assert.match(extractDocxText(altFam.docx), /December 4, 2026/, 'applied ?family=Leadership DOCX preserves historical date');
  assert.doesNotMatch(extractDocxText(altFam.docx), /December 5, 2026/);
}

test('deterministic cover-letter refresher stamps Dec 5, 2026 across all 4 families while preserving résumé files and applied historical dates', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'career-cov-unit-'));
  try {
    const seeded = seedUnitFolder(tmp);
    const { folder, record, row, appJsonPath, resumePdfBytes, resumeDocxBytes, receipt } = seeded;
    const nowMs = Date.parse(TODAY_FIXED_ISO);
    assert.equal(turn.staleWhy({ row, folder, receipt, now: nowMs }), '', 'yesterday cover letter never marks packet stale');
    const decorated = companySent.decoratePreparedDate(row, { userDir: tmp, receipt, nowMs });
    assert.deepEqual([decorated.resume_generated_at, decorated.cover_date, decorated.cover_stale_day], [YESTERDAY_ISO, '2026-12-05', false]);

    const previewOnly = coverLetter.ensureCurrentCoverLetter({ folder, row, receipt, nowMs, persist: false });
    const persisted = coverLetter.ensureCurrentCoverLetter({ folder, row, receipt, nowMs, persist: true });
    assert.deepEqual([previewOnly.refreshed, previewOnly.persisted, persisted.persisted], [true, false, true]);
    assert.equal(sha256(previewOnly.pdf), sha256(persisted.pdf), 'GET review and POST approve produce byte-identical PDF digest');

    assertAllFamiliesStamped({ folder, row, receipt, nowMs });
    assert.deepEqual(fs.readFileSync(path.join(folder, 'Resume_ATS.pdf')), resumePdfBytes);
    assert.deepEqual(fs.readFileSync(path.join(folder, 'Resume_Parse.docx')), resumeDocxBytes);
    assert.deepEqual(JSON.parse(fs.readFileSync(appJsonPath, 'utf8')).generated.resume, record.generated.resume);
    assertAppliedPreservesHistoricalDate({ tmp, record, row, receipt, nowMs });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

function seedYesterdayRouteJobs(sub) {
  const person = h.person(sub, { url: WORKDAY });
  const job8 = h.job(sub, 8, { company: 'Applied Systems Co', title: 'Backend Architect', url: WORKDAY });
  const rtfPath = path.join(person.folder, 'Resume_Parse.rtf');
  if (fs.existsSync(rtfPath)) fs.unlinkSync(rtfPath);
  for (const target of [person.folder, job8.folder]) {
    writeLetter(target, Date.parse(YESTERDAY_ISO));
    fs.writeFileSync(path.join(target, 'CoverLetter.pdf'), Buffer.from('%PDF-1.4\nCover dated December 4, 2026\n%%EOF'));
  }
  const db = new Database(store.userPaths(sub).userDb);
  db.prepare('UPDATE user_signals SET generated_at = ? WHERE posting_id IN (7, 8)').run(YESTERDAY_ISO);
  db.prepare("UPDATE user_signals SET status = 'applied', applied_at = ? WHERE posting_id = 8").run(YESTERDAY_ISO);
  db.close();
  board.updateBoardState(person.dir, 7, { phase: 'ready', completedAt: YESTERDAY_ISO });
  board.updateBoardState(person.dir, 8, { phase: 'ready', completedAt: YESTERDAY_ISO });
  return {
    person,
    resumePdfBefore: fs.readFileSync(path.join(person.folder, 'Resume_ATS.pdf')),
    resumeDocxBefore: fs.readFileSync(path.join(person.folder, 'Resume_Parse.docx')),
  };
}

async function verifyBoardCoverExports(bRouter, sub, todayExpected) {
  const htmlRes = await callExpressRouter(bRouter, { method: 'GET', reqPath: '/resume', query: { id: '7', kind: 'cover', as: 'html' }, userSub: sub });
  assert.equal(htmlRes.statusCode, 200);
  assert.match(String(htmlRes.body), new RegExp(todayExpected));
  assert.doesNotMatch(String(htmlRes.body), /December 4, 2026/);
  for (const fmt of ['pdf', 'docx', 'rtf']) {
    const dlRes = await callExpressRouter(bRouter, { method: 'GET', reqPath: '/resume', query: { id: '7', kind: 'cover', format: fmt }, userSub: sub });
    assert.equal(dlRes.statusCode, 200, `download cover ${fmt}`);
    const buf = Buffer.isBuffer(dlRes.body) ? dlRes.body : Buffer.from(dlRes.body);
    const extracted = fmt === 'docx' ? extractDocxText(buf) : fmt === 'pdf' ? extractPdfText(buf) : buf.toString('latin1');
    assert.match(extracted, new RegExp(todayExpected), `downloaded ${fmt} has today's submission date`);
    assert.doesNotMatch(extracted, /December 4, 2026/);
  }
  const appliedAlt = await callExpressRouter(bRouter, {
    method: 'GET', reqPath: '/resume', query: { id: '8', kind: 'cover', family: 'Leadership', format: 'docx' }, userSub: sub,
  });
  assert.equal(appliedAlt.statusCode, 200);
  const appliedDocxText = extractDocxText(Buffer.from(appliedAlt.body));
  assert.match(appliedDocxText, /December 4, 2026/, 'applied job ?family=Leadership&format=docx preserves historical date');
  assert.doesNotMatch(appliedDocxText, new RegExp(todayExpected));
}

test('routes + 1.81.0/1.81.1 yesterday packet without Resume_Parse.rtf: zero LLM calls, RTF synthesized, cover letter stamped to today across preview, downloads, and Apply', async () => {
  const sub = 'roger-yesterday-shape';
  const { person, resumePdfBefore, resumeDocxBefore } = seedYesterdayRouteJobs(sub);
  const todayExpected = coverLetter.todayWords(Date.now(), 'America/Chicago');
  const genBefore = h.generated.length, asyncBefore = h.asyncCalls.length;
  const bRouter = createRouter();
  boardRoutes.registerCareerBoardRoutes(bRouter, { pool: null, http: { fetch: async () => ({ status: 200 }) } });
  await verifyBoardCoverExports(bRouter, sub, todayExpected);

  const review = await h.call('GET', '/apply-review/7', null, sub);
  assert.deepEqual([review.code, review.body.resumeGeneratedAt, review.body.coverLetterDate], [200, YESTERDAY_ISO, todayExpected]);
  assert.ok(review.body.documents.some((d) => d.id === 'resume-rtf' && d.byteLength > 50), 'synthesized RTF résumé for Workday Autofill');

  const approved = await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: review.body.packetDigest, approved: true }, sub);
  assert.deepEqual([approved.code, approved.body.ok, approved.body.run.status], [200, true, 'approved']);
  assert.equal(h.generated.length, genBefore, 'zero LLM/generator runs triggered');
  assert.equal(h.asyncCalls.filter((c) => c.sub === sub && c.args?.[0] === 'prepare-job').length, asyncBefore);
  assert.equal((await h.call('GET', '/regenerate', null, sub)).body.queue, null);

  const published = JSON.parse(fs.readFileSync(path.join(person.dir, `apply-${approved.body.run.id}-1.json`), 'utf8'));
  const coverDoc = published.task.documents.find((d) => d.id === 'cover-pdf');
  const rtfDoc = published.task.documents.find((d) => d.id === 'resume-rtf');
  assert.match(extractPdfText(Buffer.from(coverDoc.base64, 'base64')), new RegExp(todayExpected));
  assert.doesNotMatch(extractPdfText(Buffer.from(coverDoc.base64, 'base64')), /December 4, 2026/);
  assert.ok(Buffer.from(rtfDoc.base64, 'base64').toString('latin1').startsWith('{\\rtf1'));
  assert.deepEqual(fs.readFileSync(path.join(person.folder, 'Resume_ATS.pdf')), resumePdfBefore);
  assert.deepEqual(fs.readFileSync(path.join(person.folder, 'Resume_Parse.docx')), resumeDocxBefore);
  assert.equal(person.signal(7).generated_at, YESTERDAY_ISO);
  assert.equal(board.readBoardState(person.dir).jobs[7].completedAt, YESTERDAY_ISO);
});

test('midnight rollover on a queued Fill in several run refreshes cover-pdf to today before first start with zero LLM calls', async () => {
  const sub = 'roger-midnight-queue';
  const person = h.person(sub, { url: LEVER });
  writeLetter(person.folder, Date.now());
  const review = await h.call('GET', '/apply-review/7', null, sub);
  const queued = await h.call('POST', '/apply-batch', {
    jobs: [{ postingId: 7, packetDigest: review.body.packetDigest }],
    approved: true,
  }, sub);
  assert.equal(queued.code, 200);
  const initialRunId = queued.body.queue.entries[0].runId;

  writeLetter(person.folder, Date.parse(YESTERDAY_ISO));
  const refreshed = await require('../lib/career-apply-routes.js').refreshAnswers(person.dir, sub, initialRunId);
  assert.ok(refreshed && refreshed.id !== initialRunId, 'queued run refreshed before start with updated cover-pdf digest');
  const nextSnapshot = JSON.parse(fs.readFileSync(path.join(person.dir, `apply-${refreshed.id}-1.json`), 'utf8'));
  const coverBytes = Buffer.from(nextSnapshot.task.documents.find((d) => d.id === 'cover-pdf').base64, 'base64');
  const todayExpected = coverLetter.todayWords(Date.now(), 'America/Chicago');
  assert.match(extractPdfText(coverBytes), new RegExp(todayExpected));
  assert.doesNotMatch(extractPdfText(coverBytes), /December 4, 2026/);
});

test('Python docx_resume.py export-packet --kind cover stamps today on unsubmitted packets and preserves historical date on applied packets', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'career-py-cov-'));
  try {
    const baseDoc = {
      posting_id: 91, company: 'Example Cloud Corp', title: 'Principal Engineer', template_family: 'Professional',
      profile_snapshot: { profile: { name: 'Jordan Rivera', email: 'jordan@example.test', phone: '555-0148', location: 'Austin, TX' } },
      generated: {
        resume: { headline: 'Principal Engineer', summary: 'Cloud leader.', experience: [] },
        cover: { date: 'December 4, 2026', greeting: 'Dear Hiring Manager,', paragraphs: ['Excited to join Example Cloud Corp.'], closing: 'Sincerely,' },
      },
    };
    const pktJson = path.join(tmp, 'application.json');
    fs.writeFileSync(pktJson, JSON.stringify(baseDoc));
    const runCli = () => spawnSync(pythonBin, [
      '-m', 'jobhunter.docx_resume', 'export-packet', '--packet-json', pktJson, '--out-dir', tmp, '--kind', 'cover', '--format', 'docx',
    ], { cwd: path.join(packageRoot, 'engine'), env: { ...process.env, CAREER_TIME_ZONE: 'America/Chicago' }, encoding: 'utf8', timeout: 30000 });

    const unsubmitted = runCli();
    assert.equal(unsubmitted.status, 0, unsubmitted.stderr || unsubmitted.stdout);
    const expectedToday = coverLetter.todayWords(Date.now(), 'America/Chicago');
    assert.match(extractDocxText(fs.readFileSync(JSON.parse(unsubmitted.stdout.trim()).path)), new RegExp(expectedToday));

    fs.writeFileSync(pktJson, JSON.stringify({ ...baseDoc, status: 'applied' }));
    const applied = runCli();
    assert.equal(applied.status, 0, applied.stderr || applied.stdout);
    assert.match(extractDocxText(fs.readFileSync(JSON.parse(applied.stdout.trim()).path)), /December 4, 2026/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

function buildBrowserFixture(sub) {
  const person = h.person(sub, { url: WORKDAY });
  writeLetter(person.folder, Date.parse(YESTERDAY_ISO));
  board.updateBoardState(person.dir, 7, { favorite: true, savedAt: '2026-12-03T15:00:00Z', phase: 'ready', completedAt: YESTERDAY_ISO });
  const ensured = coverLetter.ensureCurrentCoverLetter({
    folder: person.folder,
    row: { id: 7, status: 'generated', company: 'Example Freight Co', title: 'Office Manager', generated_at: YESTERDAY_ISO },
    receipt: board.readBoardState(person.dir).jobs[7],
    nowMs: Date.parse(TODAY_FIXED_ISO),
    persist: false,
  });
  const computer = {
    id: 'orbit-main', clientId: 'orbit-main', kind: 'orbit', hostname: 'Workstation', platform: 'linux', arch: 'x64',
    connected: true, canControl: true, tools: ['browser.control'], features: ['holds-person-mark', 'browser-apply'],
    owned: true, available: true, state: 'ready',
  };
  const jobPayload = {
    id: 7, company: 'Example Freight Co', title: 'Office Manager', location: 'Remote', workplaceType: 'remote', remote: 1,
    ai_fit_score: 92, status: 'generated', favorite: true, active: 1, has_resume: 1, has_cover: 1, url: WORKDAY,
    description: 'Lead operations and scheduling across distributed offices.', posted_date: '2026-12-01',
    posted_age_days: 4, posted_age_label: 'posted 4 days ago', generated_at: YESTERDAY_ISO,
    resume_generated_at: YESTERDAY_ISO, prepared_at: YESTERDAY_ISO, cover_date: '2026-12-05', cover_stale_day: false,
    board: board.readBoardState(person.dir).jobs[7],
    application: { needsGeneration: false, documentsOutdated: false, draft: { revision: 1, guidance: '', experienceIds: [], experienceChosen: true } },
  };
  return { ensured, computer, jobPayload };
}

async function attachBrowserInterception(context, { sub, ensured, computer, jobPayload }) {
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== ORIGIN) return route.abort();
    if (p === `${API}/board-native`) {
      const htmlFile = url.searchParams.get('application') ? 'career-application.html' : 'career-job-lists.html';
      return route.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(path.join(tools, htmlFile)) });
    }
    const asset = p.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && fs.existsSync(path.join(tools, asset[1]))) {
      return route.fulfill({ status: 200, contentType: asset[1].endsWith('.css') ? 'text/css' : 'application/javascript', body: fs.readFileSync(path.join(tools, asset[1])) });
    }
    if (/^\/(shared|cockpit|ui)\//.test(p) || p === '/api/artifacts/send-to.js') {
      return route.fulfill({ status: 200, contentType: p.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    }
    if (/^\/api\/career-hunter\/(apply-review|apply-runs|apply-batch|saved-answers|regenerate)/.test(p)) {
      const answer = await fetch(h.origin + p + url.search, {
        method: req.method(), headers: { 'content-type': 'application/json', 'x-test-person': sub }, body: req.postData() || undefined,
      });
      const rawBuf = Buffer.from(await answer.arrayBuffer());
      if (p.startsWith(`${API}/apply-review/`)) return json({ ...JSON.parse(rawBuf.toString('utf8')), resumeGeneratedAt: YESTERDAY_ISO, coverLetterDate: 'December 5, 2026' }, answer.status);
      return route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') || 'application/json', body: rawBuf });
    }
    if (p === '/api/auth/user') return json({ authenticated: true, sub, tenant: 't1', principal_id: sub });
    if (p === '/api/guest/session') return json({ guest: false });
    if (p === '/api/apply-operator/workers') return json({ workers: [computer], selectedDeviceId: computer.id, selectedDeviceName: computer.hostname, selectionConfigured: true, defaultClientId: computer.id, available: true, reason: null, observedBrowserNodes: [] });
    if (p === `${API}/resume/state`) return json({ hasResume: true, roles: 3, indexing: false });
    if (p === `${API}/jobs/stats`) return json({ saved: 1, queued: 1, tracked: 0, matches: 0, byStatus: [] });
    if (p === `${API}/jobs`) return json({ jobs: [jobPayload], exhausted: true, exclusions: [], asOfDate: '2026-12-05', home: { known: true, label: 'Springfield, IL', radiusMiles: 50 } });
    if (p === `${API}/jobs/7`) return json({ job: jobPayload, asOfDate: '2026-12-05', processing: false });
    if (p === `${API}/resume`) {
      const body = url.searchParams.get('kind') === 'cover' ? ensured.html : '<!doctype html><html><body><div>Dana Q Example — Tailored Résumé</div></body></html>';
      return route.fulfill({ status: 200, contentType: 'text/html', body });
    }
    if (p === `${API}/experience-bank`) return json({ version: 1, revision: 'r1', entries: [] });
    return json({ items: [], applications: [], cards: [], kept: [], today: {}, week: {}, days: [] });
  });
}

async function assertChromiumPacketDates(page, label) {
  await page.goto(`${ORIGIN}${API}/board-native?view=queue`, { waitUntil: 'load' });
  await page.locator('.job-row[data-job-id="7"]').waitFor();
  const rowText = await page.locator('.job-row[data-job-id="7"]').innerText();
  assert.match(rowText, /Résumé generated Dec 4, 2026/);
  assert.match(rowText, /Cover letter dated Dec 5, 2026/);
  assert.doesNotMatch(rowText, /Older date — Generate again/);
  assert.equal(await page.locator('[data-stale-cover]').count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${label} My Jobs zero overflow`);

  await page.goto(`${ORIGIN}${API}/board-native?view=queue&application=7&step=documents`, { waitUntil: 'load' });
  await page.getByRole('heading', { name: 'Review the documents for this job' }).waitFor();
  assert.equal((await page.locator('#applicationState').innerText()).trim(), 'Documents ready to review');
  assert.match(await page.locator('#resumeGeneratedAt').innerText(), /Résumé generated Dec 4, 2026/);
  assert.match(await page.locator('#coverSubmissionDate').innerText(), /Cover letter dated Dec 5, 2026/);
  assert.match(await page.locator('.packet-state').innerText(), /Résumé generated Dec 4, 2026 · Cover letter dated Dec 5, 2026/);

  await page.getByRole('tab', { name: 'Cover letter' }).click();
  await page.frameLocator('.preview iframe').getByText('December 5, 2026').waitFor();
  assert.doesNotMatch(await page.frameLocator('.preview iframe').locator('body').innerText(), /December 4, 2026/);

  await page.getByRole('button', { name: 'Continue to send' }).click();
  await page.getByRole('heading', { name: 'Send your application' }).waitFor();
  assert.match(await page.locator('#sendPacketDates').innerText(), /Résumé generated Dec 4, 2026 · Cover letter dated Dec 5, 2026/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${label} Step 3 Send zero overflow`);

  await page.locator('#sendAssist').getByRole('button', { name: 'Fill it in on my Chrome' }).click();
  await page.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor();
  assert.match(await page.locator('#assistPacketDates').innerText(), /Résumé generated Dec 4, 2026 · Cover letter dated December 5, 2026/);
  assert.equal(await page.locator('#assistRewrite').count(), 0, 'zero forced Regenerate gate');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${label} Approval zero overflow`);
}

for (const [label, size] of [['desktop 1366x900', DESKTOP], ['phone 390x844', PHONE_390]]) {
  test(`Chromium ${label}: My Jobs and Job Detail / Packet UI show "Résumé generated Dec 4, 2026" and "Cover letter dated Dec 5, 2026" with zero Regenerate gate`, async () => {
    const sub = `browser-cov-${label.replace(/\W+/g, '-')}`;
    const fixture = buildBrowserFixture(sub);
    const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'America/Chicago' });
    const errors = [];
    await attachBrowserInterception(context, { sub, ...fixture });
    const page = await context.newPage();
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
    await page.clock.install({ time: new Date(TODAY_FIXED_ISO) });
    try {
      await assertChromiumPacketDates(page, label);
      assert.deepEqual(errors, [], `${label} zero console/page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
