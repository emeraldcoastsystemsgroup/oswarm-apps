/**
 * CHANGE LOG
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Serve the real fixture answers over an ephemeral loopback HTTP listener so Chromium receives native attachment downloads. Use the actual Send step and Source health view, and verify the already-fixed Professional style instead of manipulating its hidden selector. Wait for a closed worker sheet to finish its history return before reopening it; retain the cockpit sandbox, exact saved bytes and registration checks.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | The lead's three more cases, the same way: CATALOG-CAREER-POSTING-TEXT-DOWNLOAD-003 (3 · Send, Job posting, Text (.txt): the file holds exactly the text Career served), CATALOG-CAREER-REPAIR-BRIEF-DOWNLOAD-004 (Companies, For a developer, Download, as a Career administrator over the corpus the engine writes: exactly the saved brief) and CATALOG-CAREER-WORKER-CONFIG-DOWNLOAD-005 (Create and connect worker: the file is exactly the configuration with the new registration's credential; registrations are counted: one after one press, still one after a second, none after a press whose file Career could not keep; the credential leaves Career's store once the file was handed over).
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.34, the lead's two download cases of 2026-12-02, in a real Chromium with the Career page inside a cockpit frame: the same origin, and the iframe the kernel's cockpit gives a package surface (platform/src/pages/cockpit/js/cockpit-view-controller.js PACKAGE_SURFACE_SANDBOX and the tool view's allow list). CATALOG-CAREER-MASTER-DATA-DOWNLOAD-001: Résumé, Download my data, Download, by pointer and by Enter, saves a file whose bytes are exactly the Markdown Career served. CATALOG-CAREER-PROFESSIONAL-DOWNLOAD-002: My résumé, More, Professional résumé, Download selected file, Word and PDF, saves a file whose bytes are exactly what AI Office rendered. Each passes only when the browser's file exists with those bytes; the status never says a file was saved. The Career routes are the real compiled ones over a made-up person's store; AI Office's export is its real renderer. CAREER_TEST_TOOLS_DIR serves another copy of the pages (the release before the fix) for the red run.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { createRouter, loadCompiledModules } from './helpers/career-route-harness.mjs';
import { playwright } from './helpers/ux-page.mjs';
import { stableJSON } from '../../presentations/tools/office/model.mjs';
import { renderOffice } from '../../presentations/routes/office-editor/formats.mjs';
import { buildCorpus, loadRoutes } from './helpers/career-maintenance-corpus.mjs';

const require = createRequire(import.meta.url);
const here = import.meta.dirname;
const TOOLS = process.env.CAREER_TEST_TOOLS_DIR || path.resolve(here, '..', 'tools');
const OFFICE_TOOLS = path.resolve(here, '../../presentations/tools/office');
/** The kernel cockpit's package surface frame (cockpit-view-controller.js PACKAGE_SURFACE_SANDBOX and renderToolView). */
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals allow-top-navigation-by-user-activation';
const COCKPIT = (src) => `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0"><div class="tool-view-container" style="display:flex;height:100vh"><iframe id="surface" loading="eager" src="${src}"
allow="microphone; fullscreen" style="flex:1;border:none;width:100%;height:100%;" sandbox="${SANDBOX}"></iframe></div></body></html>`;
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true };

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-cockpit-downloads-'));
process.env.JOBHUNTER_STORE_ROOT = root;
const { modules } = loadCompiledModules({ downloads: 'routes/career-download-routes.js', master: 'routes/career-master-record-routes.js',
  store: 'routes/career-user-store.js' });
const router = createRouter();
modules.master.registerCareerMasterRecordRoutes(router);
modules.downloads.registerCareerDownloadRoutes(router);
const SUB = 'invented-candidate';
const { userDir } = modules.store.userPaths(SUB);
fs.mkdirSync(userDir, { recursive: true });
fs.writeFileSync(path.join(userDir, 'career_db.json'), JSON.stringify({ profile: { name: 'Synthetic Candidate', headline: 'Platform lead' },
  roles: [{ title: 'Platform Engineer', org: 'Example Systems', start: '2020-01', end: 'Present', deliverables: ['Delivered the recorded project.'] }] }));
after(() => fs.rmSync(root, { recursive: true, force: true }));

/** The made-up person's saved main résumé in AI Office, as the existing résumé download test keeps it. */
const Office = require('../tools/career-resume-office.js');
const packet = { revision: 'a'.repeat(64), resume: { headline: 'Platform lead', summary: 'Recorded work.', competencies: [], skills: [], education: [],
  certifications: [], clearance: '', experience: [{ id: 'role-1', title: 'Engineer', org: 'Example', span: 'Jan 2020 – Mar 2024', bullets: ['Delivered the recorded project.'] }] },
cover: {}, meta: { master: true, name: 'Synthetic Candidate' } };
const ID = '7d3f0c2a-5b8e-4f1a-9c6d-2e4b8a0f1c3d';
const saved = { id: ID, title: Office.TITLE, kind: 'docx', revision: 7, model: Office.resumeToModel(packet.resume, packet.meta, packet.revision) };

function officeRuntime() {
  const toolchain = process.env.STORE_CI_TOOLCHAIN || path.resolve(here, '../../scripts/toolchain');
  const pkg = toolchain.endsWith('node_modules') ? path.resolve(toolchain, '..', 'package.json') : path.resolve(toolchain, 'package.json');
  const load = createRequire(pkg);
  return { Pptx: load('pptxgenjs'), word: load('docx'), Excel: load('exceljs'), Zip: load('jszip') };
}

/** A saved job ready to send, as GET /jobs/:id answers it. */
const JOB = { id: 225, title: 'Systems Architect', company: 'Example Corp', status: 'generated', location: 'Remote', url: 'https://jobs.example.test/225',
  description: '<p>Build the platform &amp; keep it running.</p><p>Own the release process.</p>', has_resume: true, has_cover: true,
  generated_at: '2026-11-17T18:00:00Z', application: { needsGeneration: false, busy: false, draft: { revision: 1, guidance: '', experienceChosen: true, experienceIds: [] } } };
/** The kernel's node routes as a person's own computers: every registration Career's page makes is counted here. */
const nodes = new Map();
let failKeep = false, serial = 0;
function kernelNodes(method, pathname) {
  if (method === 'POST' && pathname === '/nodes/join-codes') return { code: 'JC-' + (++serial) };
  if (method === 'POST' && pathname === '/nodes/join') {
    const id = 'node-' + (++serial), token = 'dev_' + createHash('sha256').update(id).digest('hex');
    nodes.set(id, token);
    return { node: { id, owner: 'owner-1', tenant: 'tenant-1' }, token };
  }
  if (method === 'POST' && /^\/nodes\/[\w-]+\/bots\/[\w-]+$/.test(pathname)) return {};
  const removed = /^\/api\/computers\/([\w-]+)$/.exec(pathname);
  if (method === 'DELETE' && removed) return nodes.delete(removed[1]) ? {} : null;
  return undefined;
}
let companies = null;
/** The Companies routes over the corpus the engine writes, as a Career administrator. */
async function companyRoute(pathname) {
  companies ||= loadRoutes(corpusFixture());
  if (pathname === '/companies-admin/list') return (await companies.call('/companies-admin/list')).body;
  const brief = /^\/companies-admin\/briefs\/([^/]+)\/download$/.exec(pathname);
  if (!brief) return undefined;
  const [guard, handler] = companies.registered.get('/companies-admin/briefs/:id/download');
  return new Promise((resolve) => {
    const out = { status: 200, headers: {}, body: Buffer.alloc(0) };
    const res = { setHeader(n, v) { out.headers[n.toLowerCase()] = String(v); }, status(c) { out.status = c; return res; },
      json(v) { out.body = Buffer.from(JSON.stringify(v)); resolve(out); }, send(v) { out.body = v; resolve(out); } };
    const req = { sub: 'fixture-admin', params: { id: decodeURIComponent(brief[1]) }, query: {}, accepts: () => 'json' };
    guard(req, res, () => handler(req, res));
  });
}
let corpus;
const corpusFixture = () => (corpus ||= buildCorpus());
after(() => corpus?.close());

/** One real compiled Career route, answered with its own status, headers and bytes. */
async function career(method, pathname, body, origin = '') {
  const found = router.find(method, pathname);
  if (!found) return null;
  const out = { status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.alloc(0) };
  const res = {
    status(code) { out.status = code; return res; },
    setHeader(name, value) { out.headers[name.toLowerCase()] = String(value); return res; },
    json(value) { out.body = Buffer.from(JSON.stringify(value)); return res; },
    send(value) { out.body = Buffer.isBuffer(value) ? value : Buffer.from(String(value)); return res; },
  };
  await found.handler({ oidc: { user: { sub: SUB } }, body: body || {}, query: {}, params: found.params, headers: { origin } }, res);
  return out;
}

/** What the fixture origin answers: the cockpit page, Career's pages and assets, Career's real routes, AI Office's renderer. */
async function serve(route, served, origin) {
  const req = route.request(), url = new URL(req.url());
  if (url.origin !== origin) return route.abort();
  const file = (dir, name, type) => route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(path.join(dir, name)) });
  if (url.pathname === '/cockpit/') return route.fulfill({ status: 200, contentType: 'text/html', body: COCKPIT(url.searchParams.get('surface')) });
  if (url.pathname === '/api/career-hunter/master-record-ui') return file(TOOLS, 'career-master-record.html', 'text/html');
  if (url.pathname === '/api/career-hunter/resume-studio') return file(TOOLS, 'career-resume-studio.html', 'text/html');
  if (url.pathname === '/api/career-hunter/board-native') return file(TOOLS, 'career-application.html', 'text/html');
  if (url.pathname === '/api/career-hunter/companies-admin') return file(TOOLS, 'career-companies.html', 'text/html');
  const asset = url.pathname.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
  if (asset && fs.existsSync(path.join(TOOLS, asset[1]))) return file(TOOLS, asset[1], asset[1].endsWith('.css') ? 'text/css' : 'application/javascript');
  const officeAsset = url.pathname.match(/^\/api\/presentations\/editor\/assets\/([\w.-]+\.mjs)$/);
  if (officeAsset) return file(OFFICE_TOOLS, officeAsset[1], 'application/javascript');
  if (/^\/(shared|cockpit|ui)\//.test(url.pathname)) return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
  const body = req.postData() ? JSON.parse(req.postData()) : undefined;
  if (url.pathname === '/api/presentations/editor/exports') {
    assert.equal(body.modelSha256, createHash('sha256').update(stableJSON(body.model)).digest('hex'));
    const bytes = Buffer.from(await renderOffice(body.model, body.format, officeRuntime()));
    served.push(bytes);
    return route.fulfill({ status: 200, contentType: body.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', body: bytes });
  }
  if (url.pathname === '/api/presentations/editor/documents') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ documents: [saved] }) });
  if (url.pathname === `/api/presentations/editor/documents/${ID}`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ document: saved }) });
  if (url.pathname === `/api/presentations/editor/documents/${ID}/revisions/7/content`) {
    const format = url.searchParams.get('format');
    const bytes = Buffer.from(await renderOffice(saved.model, format, officeRuntime()));
    served.push(bytes);
    return route.fulfill({ status: 200, contentType: format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', body: bytes });
  }
  const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
  const node = kernelNodes(req.method(), url.pathname);
  if (node !== undefined) return node === null ? json({ error: 'not found' }, 404) : json(node);
  if (url.pathname === `/api/career-hunter/jobs/${JOB.id}`) return json({ job: JOB });
  if (url.pathname.startsWith('/api/career-hunter/companies-admin/')) {
    const out = await companyRoute(url.pathname.slice('/api/career-hunter'.length));
    if (out && Buffer.isBuffer(out.body)) { served.push(out.body); return route.fulfill({ status: out.status, headers: out.headers, body: out.body }); }
    if (out !== undefined) return json(out);
  }
  if (req.method() === 'POST' && url.pathname === '/api/career-hunter/worker-setup' && failKeep) { failKeep = false; return json({ error: 'Your Career store could not be written just now.' }, 503); }
  if (url.pathname === '/api/career-hunter/resume/doc') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(packet) });
  if (url.pathname === '/api/career-hunter/resume/state') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ hasResume: true, indexing: false }) });
  if (url.pathname.startsWith('/api/career-hunter/')) {
    const out = await career(req.method(), url.pathname.slice('/api/career-hunter'.length), body, req.headers().origin || '');
    if (out) {
      if (out.headers['content-disposition']) served.push(out.body);
      return route.fulfill({ status: out.status, headers: out.headers, body: out.body });
    }
  }
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: false, mail: {}, items: [], jobs: [] }) });
}

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

/** Carry the fixture's real status, headers and bytes through HTTP rather than DevTools request fulfillment. */
async function fixtureServer(served) {
  const errors = [];
  let origin;
  const server = http.createServer(async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = Buffer.concat(chunks).toString('utf8');
      await serve({
        request: () => ({ url: () => origin + request.url, method: () => request.method,
          headers: () => request.headers, postData: () => body || null }),
        fulfill: ({ status = 200, contentType, headers = {}, body: bytes }) => {
          response.writeHead(status, { ...(contentType ? { 'content-type': contentType } : {}), ...headers });
          response.end(bytes);
        },
        abort: () => { response.writeHead(404); response.end(); },
      }, served, origin);
    } catch (error) {
      errors.push(error);
      response.writeHead(500); response.end('Fixture answer failed');
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, close: async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    assert.deepEqual(errors, [], 'every fixture HTTP answer completed without an error');
  } };
}

/** The cockpit page with one Career surface in its frame, and the bytes each file answer carried. */
async function cockpit(surface) {
  const context = await browser.newContext(PHONE), served = [];
  const fixture = await fixtureServer(served);
  await context.route('**/*', (route) => new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  try {
    await page.goto(`${fixture.origin}/cockpit/?surface=${encodeURIComponent(surface)}`, { waitUntil: 'load' });
    assert.equal(await page.locator('#surface').getAttribute('sandbox'), SANDBOX, 'the real cockpit sandbox stays intact');
    return { context, page, frame: page.frameLocator('#surface'), served, origin: fixture.origin,
      close: async () => { await context.close(); await fixture.close(); } };
  } catch (error) { await context.close(); await fixture.close(); throw error; }
}

/** The file the browser saved after `act`, or a failure naming that none arrived. */
async function savedFile(page, act, what) {
  const arrived = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await act();
  const download = await arrived;
  assert.ok(download, `${what}: the browser saved no file inside the cockpit`);
  return { name: download.suggestedFilename(), bytes: fs.readFileSync(await download.path()) };
}

test('CATALOG-CAREER-MASTER-DATA-DOWNLOAD-001: Download my data saves the Markdown file inside the cockpit, by pointer and by Enter', { timeout: 60000 }, async () => {
  const { close, page, frame, served } = await cockpit('/api/career-hunter/master-record-ui');
  try {
    const button = frame.locator('#download');
    await frame.locator('#download:not([disabled])').waitFor({ timeout: 10000 });
    for (const [how, act] of [['pointer', () => button.click()], ['Enter', async () => { await button.focus(); await button.press('Enter'); }]]) {
      const file = await savedFile(page, act, how);
      assert.match(file.name, /^career-data-\d{4}-\d{2}-\d{2}\.md$/);
      assert.deepEqual(file.bytes, served.at(-1), `${how}: the file holds exactly the bytes Career served`);
      assert.match(file.bytes.toString('utf8'), /Synthetic Candidate[\s\S]*Platform Engineer[\s\S]*Example Systems/);
      assert.doesNotMatch(await frame.locator('#status').innerText(), /\bsaved\b/i, 'the page never claims the save');
    }
  } finally { await close(); }
});

test('CATALOG-CAREER-PROFESSIONAL-DOWNLOAD-002: the Professional résumé saves its Word and PDF files inside the cockpit', { timeout: 120000 }, async () => {
  const { close, page, frame, served } = await cockpit('/api/career-hunter/resume-studio');
  try {
    await frame.locator('body[data-view="office"]').waitFor({ timeout: 20000 });
    await frame.locator('#moreBtn').click();
    await frame.getByRole('menuitem', { name: 'Professional résumé (Word / PDF)…', exact: true }).click();
    const dialog = frame.getByRole('dialog', { name: 'Professional résumé', exact: true });
    assert.equal(await dialog.locator('[data-export-style]').inputValue(), 'professional', 'the Professional action fixes its style');
    for (const [format, magic] of [['docx', 'PK'], ['pdf', '%PDF-']]) {
      await dialog.locator('[data-export-format]').selectOption(format);
      const before = served.length;
      const file = await savedFile(page, () => dialog.getByRole('button', { name: 'Download selected file', exact: true }).click(), format);
      assert.match(file.name, new RegExp(`\\.${format}$`));
      assert.ok(served.length > before, `${format}: AI Office rendered the file`);
      assert.deepEqual(file.bytes, served[before], `${format}: the file holds exactly the bytes AI Office rendered`);
      assert.equal(file.bytes.subarray(0, magic.length).toString('latin1'), magic);
      assert.doesNotMatch(await dialog.locator('[data-export-status]').innerText(), /\bsaved\b|download started/i, 'the page never claims the save');
    }
  } finally { await close(); }
});

test('CATALOG-CAREER-POSTING-TEXT-DOWNLOAD-003: 3 · Send, Job posting, Text (.txt) saves the posting inside the cockpit', { timeout: 60000 }, async () => {
  const { close, page, frame, served } = await cockpit(`/api/career-hunter/board-native?application=${JOB.id}&step=review`);
  try {
    const button = frame.getByRole('button', { name: 'Text (.txt)', exact: true });
    await button.waitFor({ timeout: 15000 });
    for (const [how, act] of [['pointer', () => button.click()], ['Enter', async () => { await button.focus(); await button.press('Enter'); }]]) {
      const file = await savedFile(page, act, how);
      assert.equal(file.name, 'Example Corp - Systems Architect - Job 225 - Job Posting.txt');
      assert.deepEqual(file.bytes, served.at(-1), `${how}: the file holds exactly the text Career served`);
      assert.match(file.bytes.toString('utf8'), /^Systems Architect\r?\nExample Corp[\s\S]*Build the platform & keep it running\.[\s\S]*Own the release process\./);
      assert.doesNotMatch(await frame.locator('#message').innerText(), /\bsaved\b/i, 'the page never claims the save');
    }
  } finally { await close(); }
});

test('CATALOG-CAREER-REPAIR-BRIEF-DOWNLOAD-004: For a developer, Download saves the repair brief inside the cockpit', { timeout: 60000 }, async () => {
  const brief = (await companyRoute('/companies-admin/list')).sourceMaintenance.briefs[0];
  const { close, page, frame, served } = await cockpit('/api/career-hunter/companies-admin?view=health');
  try {
    const link = frame.locator('#forDeveloper a.download').first();
    await link.waitFor({ timeout: 15000 });
    for (const [how, act] of [['pointer', () => link.click()], ['Enter', async () => { await link.focus(); await link.press('Enter'); }]]) {
      const file = await savedFile(page, act, how);
      assert.match(file.name, /^brief-[A-Za-z0-9_-]+-[A-Za-z0-9_-]+\.md$/);
      assert.deepEqual(file.bytes, served.at(-1));
      assert.equal(file.bytes.toString('utf8'), brief.brief, `${how}: exactly the saved brief`);
    }
  } finally { await close(); }
});

test('CATALOG-CAREER-WORKER-CONFIG-DOWNLOAD-005: Create and connect worker saves the private configuration, and never leaves a second registration', { timeout: 90000 }, async () => {
  const { close, page, frame, origin } = await cockpit(`/api/career-hunter/board-native?application=${JOB.id}&step=review`);
  const surface = () => page.frames().find((f) => f.url().includes('/board-native'));
  const press = async () => {
    await frame.getByRole('button', { name: 'Text (.txt)', exact: true }).waitFor({ timeout: 15000 });
    await surface().evaluate(() => { window.CareerSubmit.connectWorker(); });
    const sheet = frame.getByRole('dialog', { name: 'Connect your Career browser worker' });
    await sheet.waitFor();
    return sheet;
  };
  const stored = () => { try { return fs.readFileSync(path.join(userDir, 'worker-setup.json'), 'utf8'); } catch { return ''; } };
  const finish = async (sheet) => {
    await sheet.getByRole('button', { name: 'Done' }).click();
    // Closing a real sheet returns through history asynchronously. Reopen only after that return,
    // so the old popstate cannot dismiss the newly opened sheet.
    await surface().waitForFunction(() => !document.querySelector('dialog[open]') && history.state?.dsSheet !== 'connectWorker');
  };
  try {
    nodes.clear();
    let sheet = await press();
    let file = await savedFile(page, () => sheet.getByRole('button', { name: 'Create and connect worker' }).click(), 'first press');
    const [first] = [...nodes.keys()];
    assert.equal(nodes.size, 1, 'one press, one registration');
    assert.equal(file.name, 'career-browser-worker.json');
    assert.deepEqual(JSON.parse(file.bytes.toString('utf8')), { version: 1, kernelUrl: origin, nodeId: first, deviceToken: nodes.get(first),
      botId: 'cb000000-0000-0000-0000-000000000004', owner: 'owner-1', tenant: 'tenant-1' }, 'exactly the new registration\'s configuration');
    assert.doesNotMatch(await sheet.locator('[role="status"]').innerText(), /\bdownloaded\b/i);
    await page.waitForTimeout(3500);
    assert.ok(stored().includes(first) && !stored().includes(nodes.get(first)), 'the credential left Career\'s store after the hand-over');
    await finish(sheet);
    sheet = await press();
    file = await savedFile(page, () => sheet.getByRole('button', { name: 'Create and connect worker' }).click(), 'second press');
    assert.equal(nodes.size, 1, 'a second press removed the first registration before it made a new one');
    assert.notEqual(JSON.parse(file.bytes.toString('utf8')).nodeId, first);
    await finish(sheet);
    failKeep = true;
    sheet = await press();
    await sheet.getByRole('button', { name: 'Create and connect worker' }).click();
    await sheet.locator('[role="status"]').filter({ hasText: 'The registration this press made was removed.' }).waitFor();
    assert.equal(nodes.size, 0, 'a press that could not hand the file over leaves no registration');
    assert.doesNotMatch(await sheet.locator('[role="status"]').innerText(), /asked to save|downloaded/i);
  } finally { await close(); }
});
