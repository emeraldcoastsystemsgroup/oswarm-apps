/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise Venture Plan scoping, analyst status and ownership through the signed-in console.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors, title, idea, fallbacks } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const app = '/api/venture';

async function open(person) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (req.method() === 'GET') return route.continue();
    if (person !== 'other' && req.method() === 'POST' && /^\/api\/venture\/ventures(?:\/[\w-]+\/runs)?$/.test(url.pathname)) return route.continue();
    return route.abort();
  });
  assert.equal((await context.request.post(origin + '/sessions', { data: { token: actors[person] }, maxRedirects: 0 })).status(), 201);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  assert.equal((await page.goto(origin + app + '/', { waitUntil: 'domcontentloaded' })).status(), 200);
  return page;
}

async function read(page, suffix) {
  return page.evaluate(async path => {
    const response = await fetch(path, { cache: 'no-store' });
    return { http: response.status, data: await response.json() };
  }, app + suffix);
}

function waitFor(page, path, method) {
  return page.waitForResponse(response => new URL(response.url()).pathname === app + path &&
    response.request().method() === method, { timeout: 62000 });
}

async function scope(page, candidateIdea = idea) {
  await page.locator('#emptyNewBtn').click();
  await page.locator('#n_name').fill(title);
  await page.locator('#n_idea').fill(candidateIdea);
  const [reply] = await Promise.all([waitFor(page, '/ventures', 'POST'), page.locator('#n_go').click()]);
  assert.equal(reply.status(), 201);
  const body = await reply.json();
  assert.equal(body.venture.name, title);
  await page.waitForFunction(name => document.getElementById('vName')?.textContent === name, title);
  const status = await page.locator('#toast').innerText();
  return { venture: body.venture, questions: (body.openQuestions || []).length, scopeError: body.scopeError || null, status };
}

async function runAnalysts(page, id) {
  const [reply] = await Promise.all([
    waitFor(page, '/ventures/' + id + '/runs', 'POST'),
    page.locator('#researchBtn').click(),
  ]);
  const data = await reply.json();
  assert.equal(reply.status(), 202, JSON.stringify(data));
  assert.ok(data.runId);
  const result = await read(page, '/runs/' + data.runId);
  assert.equal(result.http, 200);
  assert.notEqual(result.data.run.status, 'running', JSON.stringify(result.data));
  const recorded = result.data.run;
  await page.waitForFunction(() => !document.getElementById('researchBtn')?.disabled);
  return { id: data.runId, status: recorded.status,
    phases: recorded.phases.map(p => ({ name: p.name, status: p.status, error: p.error || null })),
    visibleStatus: await page.locator('#statusLine').innerText(),
    visibleReason: await page.locator('#runBanner').isVisible() ? await page.locator('#runBanner').innerText() : '' };
}

async function reopenLogistics(page, ventureId, model) {
  const documentKey = 'logistics-and-landed-cost';
  const landed = model.figures['landed.buyerUnitMicros'].value;
  assert.ok(Number.isFinite(landed) && landed > 0);
  const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(landed / 1e6);
  assert.equal((await page.reload({ waitUntil: 'domcontentloaded' })).status(), 200);
  await page.waitForFunction(name => document.getElementById('vName')?.textContent === name, title);
  await page.locator('[data-view=documents]').click();
  const [reply] = await Promise.all([
    waitFor(page, '/ventures/' + ventureId + '/documents/' + documentKey, 'GET'),
    page.locator('[data-doc=' + documentKey + ']').click(),
  ]);
  assert.equal(reply.status(), 200);
  const detail = await reply.json();
  assert.equal(detail.live, false);
  assert.equal(detail.document.modelId, model.id);
  assert.ok(detail.document.version > 0);
  await page.locator('#view-documents h3').getByText('Logistics and landed cost', { exact: true }).waitFor();
  await page.locator('#view-documents .md').getByText(dollars, { exact: true }).first().waitFor();
  return { savedVersion: detail.document.version, landedCost: dollars, modelIdsMatch: true };
}

async function run() {
  const page = await open('owner');
  const { venture, questions, scopeError } = await scope(page);
  const first = await runAnalysts(page, venture.id);
  assert.equal(scopeError, null);
  assert.equal(questions, 1);
  assert.match(await page.locator('#stages .stage').first().getAttribute('class'), /\bdone\b/);
  assert.deepEqual(first.phases.filter(p => ['bom', 'market'].includes(p.name)).map(p => p.status), ['done', 'done']);
  assert.match(first.visibleReason, /cut off before its JSON closed/);
  const retry = await runAnalysts(page, venture.id);
  assert.equal(retry.status, 'done');
  assert.deepEqual(retry.phases.map(p => p.name), ['ops', 'compute', 'narrate']);
  assert.deepEqual(retry.phases.slice(0, 2).map(p => p.status), ['done', 'done']);
  assert.match(retry.visibleStatus, /no unsourced input/);
  const [model, docs, rows] = await Promise.all([
    read(page, '/ventures/' + venture.id + '/model'),
    read(page, '/ventures/' + venture.id + '/documents'),
    read(page, '/ventures/' + venture.id + '/assumptions'),
  ]);
  assert.equal(model.http, 200);
  assert.equal(model.data.model.runId, retry.id);
  assert.equal(docs.http, 200);
  assert.equal(docs.data.documents.length, docs.data.catalog.length);
  const freight = rows.data.assumptions.find(row => row.key === 'landed.freight.container-rate');
  assert.equal(Number(freight?.valueNum), 900000000);
  const logistics = await reopenLogistics(page, venture.id, model.data.model);
  const other = await open('other');
  const otherRun = await read(other, '/runs/' + retry.id);
  const otherDocs = await read(other, '/ventures/' + venture.id + '/documents');
  const otherList = await read(other, '/ventures');
  assert.equal(otherRun.http, 404);
  assert.equal(otherDocs.http, 404);
  assert.deepEqual(otherList.data.ventures, []);
  return { case: 'APP-VENTURE-ANALYST-RESUME-002', scopeQuestions: questions, scopeError, first, retry, modelHttp: model.http,
    modelPresent: Boolean(model.data.model), docsHttp: docs.http, documentCount: (docs.data.documents || []).length,
    assumptions: (rows.data.assumptions || []).length, secondRunHttp: otherRun.http, secondDocsHttp: otherDocs.http,
    secondVentureCount: (otherList.data.ventures || []).length, logistics };
}

async function checkFallbacks() {
  const observations = {};
  for (const [person, marker] of Object.entries(fallbacks)) {
    const page = await open(person);
    const rawIdea = marker + '. ' + idea;
    const outcome = await scope(page, rawIdea);
    assert.equal(outcome.status, 'Idea saved. The product scope is still empty.');
    assert.equal(Boolean(outcome.scopeError), person === 'refused');
    assert.equal(outcome.questions, 0);
    const stage = page.locator('#stages .stage').first();
    await stage.getByText('Idea saved. The product scope is still empty.', { exact: true }).waitFor();
    assert.match(await stage.getAttribute('class'), /\bcurrent\b/);
    const saved = await read(page, '/ventures/' + outcome.venture.id);
    assert.equal(saved.http, 200);
    assert.equal(saved.data.venture.name, title);
    assert.equal(saved.data.venture.ideaText, rawIdea);
    assert.equal((await page.reload({ waitUntil: 'domcontentloaded' })).status(), 200);
    await page.waitForFunction(name => document.getElementById('vName')?.textContent === name, title);
    await stage.getByText('Idea saved. The product scope is still empty.', { exact: true }).waitFor();
    assert.match(await stage.getAttribute('class'), /\bcurrent\b/);
    await page.waitForFunction(() => !document.getElementById('researchBtn')?.disabled);
    assert.equal((await page.goto(origin + app + '/?audience=company', { waitUntil: 'domcontentloaded' })).status(), 200);
    await page.getByText('Idea saved', { exact: true }).waitFor();
    observations[person] = { savedIdeaReopened: true, scopeStillOpen: true, analystAvailable: true, portfolioShowsIdeaSaved: true };
    await page.context().close();
  }
  return { case: 'APP-VENTURE-SCOPE-STATUS-001', ...observations };
}

try {
  console.log(JSON.stringify(fallbacks ? await checkFallbacks() : await run()));
} finally {
  await browser.close();
}
