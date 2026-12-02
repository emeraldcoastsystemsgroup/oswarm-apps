/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise one public Trial demo in a fresh headless browser.
 */

import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const origin = 'https://trial.oswarm.ai';
const firstViewTimeout = 45000;
const toolchain = resolve(process.env.STORE_CI_TOOLCHAIN ?? join(import.meta.dirname, 'toolchain'));
const require = createRequire(join(toolchain, 'package.json'));

export const officePath = '/api/presentations/editor/app';
export const studyHeading = 'Cards that stick.';

export function officeSample(frame) {
  return frame.getByRole('button', { name: /^Science fair plan Word\b/ });
}

export function seededStudy(frame) {
  const deck = frame.locator('article.set-card').filter({
    has: frame.getByRole('heading', { name: 'Cells', exact: true }),
  }).filter({ has: frame.getByText('3 cards', { exact: true }) });
  return {
    heading: frame.getByRole('heading', { name: studyHeading, exact: true }),
    control: deck.getByRole('button', { name: /\bStudy$/ }),
  };
}

const walks = {
  presentations: { label: 'AI Office', entry: officePath, run: verifyOffice },
  'pdf-workbench': { label: 'PDF Workbench', entry: '/api/pdf-workbench/app', run: verifyPdf },
  'little-monsters': { label: 'Little Monsters', entry: '/api/education/dashboard', run: verifyStudy },
};

async function verifyOffice(page, frame, proof, output) {
  const sample = officeSample(frame);
  await sample.waitFor({ timeout: firstViewTimeout });
  proof.sampleVisibleMs = Math.round(performance.now() - proof.started);
  await sample.click();
  await frame.getByRole('button', { name: 'Export', exact: true }).click();
  const word = frame.locator('.office-export-row').filter({ hasText: 'Word file (.docx)' });
  const [download] = await Promise.all([
    page.waitForEvent('download'), word.getByRole('button', { name: 'Download', exact: true }).click(),
  ]);
  const destination = join(output, 'science-fair-plan.docx');
  await download.saveAs(destination);
  const zip = await require('jszip').loadAsync(await readFile(destination), { checkCRC32: true });
  const document = zip.file('word/document.xml');
  assert.ok(document, 'download contains a Word document');
  assert.match(await document.async('string'), /Science fair plan/);
  proof.wordDocument = 'science-fair-plan.docx';
}

async function verifyPdf(page, frame, proof, output, file) {
  await frame.locator('.ef-shell').waitFor();
  const start = frame.getByRole('button', { name: 'New', exact: true });
  if (await start.isVisible()) await start.click();
  else await frame.locator('#doc-menu').click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'), frame.getByRole('menuitem', { name: 'Upload a PDF…', exact: true }).click(),
  ]);
  const uploaded = page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === '/api/pdf-workbench/sources/upload');
  const [response] = await Promise.all([uploaded, chooser.setFiles(file)]);
  proof.uploadHttp = response.status();
  assert.equal(proof.uploadHttp, 200);
  await frame.waitForFunction(() => [...document.querySelectorAll('.pdf-page-surface img')]
    .some(image => image.complete && image.naturalWidth > 0), null, { timeout: 30000 });
  const canvas = frame.locator('.pdf-page-surface img');
  assert.equal(await canvas.count(), 1, 'one synthetic page is rendered');
  proof.documentTitle = await frame.locator('#document-title').innerText();
  assert.equal(proof.documentTitle, basename(file).replace(/\.pdf$/i, ''));
  proof.page = await canvas.evaluate(image => ({ width: image.naturalWidth, height: image.naturalHeight }));
  await canvas.screenshot({ path: join(output, 'imported-page.png'), scale: 'css' });
}

async function verifyStudy(_page, frame, proof) {
  await frame.getByRole('link', { name: /Flashcards/ }).first().click();
  await frame.waitForURL(url => url.pathname === '/api/education/flashcards-hub');
  const { heading, control } = seededStudy(frame);
  await heading.waitFor({ state: 'visible' });
  await control.waitFor({ state: 'visible' });
  proof.studyHeading = await heading.innerText();
  proof.deck = 'Cells (3 cards)';
}

function collectRequests(page, entry, proof) {
  const relevant = new Set(['/try', '/cockpit/', '/api/ui/profile', '/api/swarm/bots/registry', entry]);
  const record = (url, method, details) => {
    const { origin: host, pathname } = new URL(url);
    if (proof.started && host === origin && relevant.has(pathname)) {
      proof.requests.push({ path: pathname, method, elapsedMs: Math.round(performance.now() - proof.started), ...details });
    }
  };
  page.on('response', response => record(response.url(), response.request().method(), { http: response.status() }));
  page.on('requestfailed', request => record(request.url(), request.method(), { transport: request.failure()?.errorText }));
}

export async function enterDemo(page, application, proof) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: new RegExp(`^${application.label}`) }).click();
  const main = page.waitForEvent('framenavigated', {
    predicate: frame => new URL(frame.url(), origin).pathname === application.entry,
    timeout: firstViewTimeout,
  }).then(frame => ({ outcome: 'opened', frame }));
  const unavailable = page.getByText('Application unavailable', { exact: true })
    .waitFor({ state: 'visible', timeout: firstViewTimeout }).then(() => ({ outcome: 'application_unavailable' }));
  const capacity = page.getByRole('heading', { name: /No demo seat|several demos|One demo at a time/i })
    .waitFor({ state: 'visible', timeout: firstViewTimeout }).then(() => ({ outcome: 'capacity' }));
  proof.started = performance.now();
  const [first] = await Promise.all([
    Promise.any([main, unavailable, capacity]),
    page.getByRole('link', { name: 'Try the demo', exact: true }).click({ noWaitAfter: true }),
  ]);
  proof.firstView = first.outcome;
  proof.firstViewMs = Math.round(performance.now() - proof.started);
  return first.frame;
}

export function exitCode(proof) {
  if (proof.firstView === 'capacity') return 2;
  return proof.firstView === 'opened' && proof.appCheck === 'passed' ? 0 : 1;
}

async function run(app, directory, pdfFile) {
  const application = walks[app];
  if (!application || !directory || (app === 'pdf-workbench' && !pdfFile)) {
    throw new Error('Usage: node scripts/trial-guest-first-views.mjs <presentations|pdf-workbench|little-monsters> <new-output-directory> [one-page-synthetic-pdf]');
  }
  const output = resolve(directory);
  await mkdir(output);
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ headless: true });
  const proof = { application: app, startedAt: new Date().toISOString(), reloadUsed: false, requests: [] };
  let page;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    proof.inheritedCookies = (await context.cookies()).length;
    assert.equal(proof.inheritedCookies, 0);
    page = await context.newPage();
    page.setDefaultTimeout(15000);
    collectRequests(page, application.entry, proof);
    const frame = await enterDemo(page, application, proof);
    if (frame) {
      await application.run(page, frame, proof, output, pdfFile && resolve(pdfFile));
      proof.appCheck = 'passed';
    }
  } catch (error) {
    proof.failure = String(error.message).split('\n', 1)[0];
  } finally {
    delete proof.started;
    if (page) await page.screenshot({ path: join(output, 'screen.png'), scale: 'css', timeout: 5000 }).catch(() => {});
    await browser.close();
    await writeFile(join(output, 'receipt.json'), `${JSON.stringify(proof, null, 2)}\n`);
  }
  process.exitCode = exitCode(proof);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await run(...process.argv.slice(2));
}
