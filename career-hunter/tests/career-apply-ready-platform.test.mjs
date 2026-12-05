/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Prove platform labels on CareerApplyReady (Windows, Linux, Mac, fallback when missing/unknown), switcher options/keep/current line, CareerApplyAssist (device, offer, review), and Career application header posted age + platform toast.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { openScreen, playwright, DESKTOP } from './helpers/ux-page.mjs';

const toolsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'tools');

function loadTools(...names) {
  const sandbox = { window: {}, console, Date, Math, Array, Object, String, Number, Boolean, Set, Map, RegExp, Error, JSON, Promise, encodeURIComponent, setTimeout, clearTimeout };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const name of names) {
    vm.runInContext(readFileSync(join(toolsDir, name), 'utf8'), sandbox, { filename: name });
  }
  return sandbox.window;
}

const worker = (id, hostname, platform, extra = {}) => ({
  id,
  clientId: id,
  kind: 'orbit',
  hostname,
  ...(platform !== undefined ? { platform } : {}),
  connected: true,
  canControl: true,
  available: true,
  tools: ['browser.control'],
  features: ['holds-person-mark', 'browser-apply'],
  ...extra,
});

test('CareerApplyReady formats Windows, Linux, Mac platforms and falls back cleanly when absent or unknown', () => {
  const { CareerApplyReady } = loadTools('career-apply-ready.js');
  assert.equal(typeof CareerApplyReady.labelOf, 'function');
  assert.equal(typeof CareerApplyReady.platformLabel, 'function');

  assert.equal(CareerApplyReady.platformLabel('windows'), 'Windows');
  assert.equal(CareerApplyReady.platformLabel('win32'), 'Windows');
  assert.equal(CareerApplyReady.platformLabel('linux'), 'Linux');
  assert.equal(CareerApplyReady.platformLabel('darwin'), 'Mac');
  assert.equal(CareerApplyReady.platformLabel('macos'), 'Mac');
  assert.equal(CareerApplyReady.platformLabel('mac'), 'Mac');
  assert.equal(CareerApplyReady.platformLabel(''), '');
  assert.equal(CareerApplyReady.platformLabel('freebsd'), '');

  assert.equal(CareerApplyReady.labelOf(worker('w1', 'my-computer', 'windows')), 'my-computer, your Windows computer');
  assert.equal(CareerApplyReady.labelOf(worker('l1', 'spark', 'linux')), 'spark, your Linux computer');
  assert.equal(CareerApplyReady.labelOf(worker('m1', 'macbook', 'darwin')), 'macbook, your Mac computer');
  assert.equal(CareerApplyReady.labelOf(worker('u1', 'my-computer', undefined)), 'my-computer');
  assert.equal(CareerApplyReady.labelOf(worker('u2', 'my-computer', 'plan9')), 'my-computer');
  assert.equal(CareerApplyReady.labelOf(worker('u3', '', undefined)), 'Your computer');
});

test('CareerApplyReady line() and switcher render platform labels on head, active row, Use buttons, and Keep button', () => {
  const { CareerApplyReady } = loadTools('career-apply-ready.js');
  const win = worker('win-1', 'my-computer', 'windows');
  const lin = worker('lin-1', 'spark', 'linux');
  const mac = worker('mac-1', 'macbook', 'darwin');
  const availability = {
    workers: [win, lin, mac],
    selectionConfigured: true,
    selectedDeviceId: 'win-1',
    selectedDeviceName: 'my-computer',
    available: true,
  };
  const found = CareerApplyReady.standing(availability);
  assert.equal(found.state, 'ready');
  assert.equal(found.name, 'my-computer, your Windows computer');

  const wire = {
    id: 'applyReadyFrom',
    change: 'data-ready-change',
    use: (o) => `data-ready-use="${o.id}" data-ready-name="${o.name}"`,
    keep: 'data-ready-keep',
  };
  const closedMarkup = CareerApplyReady.line(found, availability, wire, false);
  assert.match(closedMarkup, /Career applies from <b>my-computer, your Windows computer<\/b>/);

  const openMarkup = CareerApplyReady.line(found, availability, wire, true);
  assert.match(openMarkup, /<b>my-computer, your Windows computer<\/b>: Career applies from this one now\./);
  assert.match(openMarkup, />Use spark, your Linux computer<\/button>/);
  assert.match(openMarkup, />Use macbook, your Mac computer<\/button>/);
  assert.match(openMarkup, />Keep my-computer, your Windows computer<\/button>/);

  // Missing platform falls back cleanly to bare hostname.
  const bare = worker('bare-1', 'my-computer', undefined);
  const bareAv = { workers: [bare], selectionConfigured: true, selectedDeviceId: 'bare-1', selectedDeviceName: 'my-computer', available: true };
  const bareFound = CareerApplyReady.standing(bareAv);
  assert.equal(bareFound.name, 'my-computer');
  assert.match(CareerApplyReady.line(bareFound, bareAv, wire, false), /Career applies from <b>my-computer<\/b>/);
});

test('CareerApplyAssist device(), offer(), and review() include platform labels consistently', () => {
  const { CareerApplyAssist } = loadTools('career-apply-ready.js', 'career-apply-assist.js');
  const win = worker('win-1', 'my-computer', 'windows');
  const lin = worker('lin-1', 'spark', 'linux');
  const availability = {
    workers: [win, lin],
    selectionConfigured: true,
    selectedDeviceId: 'win-1',
    selectedDeviceName: 'my-computer',
    available: true,
  };

  assert.deepEqual({ ...CareerApplyAssist.device(availability) }, { ready: true, name: 'my-computer, your Windows computer' });

  const offerClosed = CareerApplyAssist.offer(availability, null, null, false);
  assert.match(offerClosed, /Career applies from <b>my-computer, your Windows computer<\/b>/);

  const offerOpen = CareerApplyAssist.offer(availability, null, null, true);
  assert.match(offerOpen, />Use spark, your Linux computer<\/button>/);
  assert.match(offerOpen, />Keep my-computer, your Windows computer<\/button>/);

  const packet = {
    host: 'acme.wd5.myworkdayjobs.com',
    url: 'https://acme.wd5.myworkdayjobs.com/job/1',
    company: 'Northwind Logistics',
    title: 'Operations Lead',
    site: { name: 'Workday' },
    uploads: 'docx',
    documents: [{ id: 'resume-docx', name: 'Resume.docx', sha256: 'a'.repeat(64) }],
    facts: [{ label: 'Phone', value: '555-0101' }],
    roles: [],
    education: [],
    answers: [],
    stop: 'Career stops at Review.',
  };
  const reviewMarkup = CareerApplyAssist.review(packet, availability);
  assert.match(reviewMarkup, /on <b>my-computer, your Windows computer<\/b>/);
  assert.match(reviewMarkup, /<dt>Your computer<\/dt><dd>my-computer, your Windows computer \(ready\)<\/dd>/);
});

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

test('career-application screen shows job posted age (posted_age_label and fallback) and platform toast on switch', async () => {
  let selectedId = 'win-1';
  const workersList = [
    worker('win-1', 'my-computer', 'windows'),
    worker('lin-1', 'spark', 'linux'),
  ];
  const makeWorkers = () => ({
    workers: workersList,
    selectionConfigured: true,
    selectedDeviceId: selectedId,
    selectedDeviceName: workersList.find((w) => w.id === selectedId)?.hostname || null,
    defaultClientId: selectedId,
    available: true,
  });

  const jobWithLabel = {
    id: 42,
    title: 'Supply Chain Analyst',
    company: 'Contoso Freight',
    location: 'Denver, CO',
    posted_age_label: 'posted 12 days ago',
    status: 'generated',
    favorite: true,
    has_resume: true,
    has_cover: true,
    url: 'https://jobs.example.com/apply/42',
    generated_at: '2026-11-20T12:00:00.000Z',
    board: {},
    application: { needsGeneration: false, draft: { revision: 1, guidance: '', experienceIds: [] } },
  };

  const { page, context } = await openScreen(browser, 'career-application.html', ({ method, url, body }) => {
    const p = url.pathname;
    if (p === '/api/career-hunter/jobs/42') return { json: { job: jobWithLabel } };
    if (p === '/api/career-hunter/experience-bank') return { json: { version: 1, revision: 'r1', entries: [] } };
    if (p === '/api/career-hunter/resume/state') return { json: { hasResume: true } };
    if (p === '/api/career-hunter/apply-runs') return { json: { runs: [] } };
    if (p === '/api/career-hunter/apply-batch') return { json: { paused: { on: false }, items: [] } };
    if (p === '/api/apply-operator/workers') {
      if (method === 'PUT') selectedId = body.deviceId;
      return { json: makeWorkers() };
    }
    if (p === '/api/guest/session') return { json: { guest: false } };
    if (p === '/api/auth/user') return { json: { authenticated: true, sub: 'test-user' } };
    return { json: {} };
  }, DESKTOP, '?view=queue&application=42&step=review');

  try {
    await page.getByRole('heading', { name: 'Send your application' }).waitFor();
    assert.match(await page.locator('#company').innerText(), /posted 12 days ago/);
    await page.locator('#assistFrom').waitFor();
    assert.equal(await page.locator('#assistFrom').innerText(), 'Career applies from my-computer, your Windows computer');

    await page.locator('#sendAssist').getByRole('button', { name: 'Change computer' }).click();
    await page.locator('#assistFromList').getByRole('button', { name: 'Use spark, your Linux computer' }).click();
    await page.locator('#assistFrom', { hasText: 'spark, your Linux computer' }).waitFor();
    assert.equal(await page.locator('#message').innerText(), 'Career applies from spark, your Linux computer now.');
  } finally {
    await context.close();
  }

  // Fallback computation from posted_date when posted_age_label is absent.
  const fiveDaysAgo = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
  const jobWithDate = { ...jobWithLabel, id: 43, posted_age_label: undefined, posted_date: fiveDaysAgo };
  const fallback = await openScreen(browser, 'career-application.html', ({ url }) => {
    const p = url.pathname;
    if (p === '/api/career-hunter/jobs/43') return { json: { job: jobWithDate } };
    if (p === '/api/career-hunter/experience-bank') return { json: { version: 1, revision: 'r1', entries: [] } };
    if (p === '/api/career-hunter/resume/state') return { json: { hasResume: true } };
    if (p === '/api/career-hunter/apply-runs') return { json: { runs: [] } };
    if (p === '/api/career-hunter/apply-batch') return { json: { paused: { on: false }, items: [] } };
    if (p === '/api/apply-operator/workers') return { json: makeWorkers() };
    if (p === '/api/guest/session') return { json: { guest: false } };
    if (p === '/api/auth/user') return { json: { authenticated: true, sub: 'test-user' } };
    return { json: {} };
  }, DESKTOP, '?view=queue&application=43&step=review');

  try {
    await fallback.page.locator('#company').waitFor();
    assert.match(await fallback.page.locator('#company').innerText(), /posted 5 days ago/);
  } finally {
    await fallback.context.close();
  }
});
