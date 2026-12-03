/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify the saved network and legacy draft behavior in signed-in Native.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain, stage] = process.argv.slice(2);
const file = await lstat(journal);
assert.ok(file.isFile() && (file.mode & 0o077) === 0);
const { origin, actors, legacy } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const drafts = '/api/social/content/drafts';
const workspace = '/api/social/workspace?view=compose';
const legacySample = { topic: 'A draft saved in the earlier version', text: 'Keep every word from the earlier draft.' };

async function session(person, width) {
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  context.setDefaultTimeout(9000);
  await context.route('**/*', route => {
    const request = route.request();
    const location = new URL(request.url());
    if (location.origin !== origin) return route.abort();
    if (location.pathname === '/api/social/content/topics') return route.fulfill({ json: { cards: [] } });
    if (location.pathname === '/api/social/twitter/timeline') return route.fulfill({ json: { connected: false, items: [] } });
    if (location.pathname === '/api/social/profiles' && stage !== 'seed') {
      return route.fulfill({ json: { profiles: { linkedin: { name: 'Local fixture' }, twitter: { data: { username: 'fixture' } } } } });
    }
    const save = person === 'owner' && request.method() === 'POST' && location.pathname === drafts;
    return save || ['GET', 'HEAD'].includes(request.method()) ? route.continue() : route.abort();
  });
  assert.equal((await context.request.post(origin + '/sessions', { data: { token: actors[person] }, maxRedirects: 0 })).status(), 201);
  const page = await context.newPage();
  assert.equal((await page.goto(origin + workspace, { waitUntil: 'domcontentloaded' })).status(), 200);
  return { page, context };
}

async function list(page) {
  return page.evaluate(async path => {
    const response = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`Saved drafts returned ${response.status}`);
    return (await response.json()).drafts;
  }, drafts);
}

async function save(page, topic, text) {
  await page.locator('#topic').fill(topic);
  await page.locator('#text').fill(text);
  const [reply] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === drafts && r.request().method() === 'POST'),
    page.locator('#saveBtn').click(),
  ]);
  assert.equal(reply.status(), 200);
  await page.getByRole('button', { name: 'Saved ✓', exact: true }).waitFor({ state: 'attached' });
  return reply.request().postDataJSON();
}

function network(page, name) {
  return page.locator(`#netsel [data-net="${name}"]`);
}

async function openDraft(page, topic) {
  const phone = page.locator('#wbar [data-go="saved"]');
  await (await phone.isVisible() ? phone : page.locator('.tab[data-view="saved"]')).click();
  await page.getByRole('button', { name: `More for ${topic}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Open', exact: true }).click();
}

async function verifyLegacy(page) {
  const stored = (await list(page)).find(row => row.draft_id === legacy.id);
  assert.equal(stored.target, null);
  assert.equal(stored.draft, legacySample.text);
  await openDraft(page, legacySample.topic);
  assert.equal(await page.locator('#text').inputValue(), legacySample.text);
  assert.equal(await page.locator('#netsel [aria-pressed="true"]').count(), 0);
  await page.getByText('Choose a network for this saved draft.', { exact: true }).waitFor();
  assert.equal(await page.locator('#pubBtn').isDisabled(), true);
  await page.locator('#refineInput').fill('Shorten it');
  await page.locator('#refineBtn').click();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.net), 'linkedin');
  await network(page, 'linkedin').click();
  assert.equal(await network(page, 'linkedin').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#pubBtn').isEnabled(), true);
  return { idKept: true, noGuessedNetwork: true, explicitChoiceApplied: true };
}

async function verifyDraft(width, target, switched) {
  const { page, context } = await session('owner', width);
  try {
    const topic = `Private ${target} sample ${width}`;
    const text = `A private, synthetic ${target} draft for this browser workflow.`;
    await network(page, target).click();
    assert.equal((await save(page, topic, text)).target, target);
    await network(page, switched).click();
    await openDraft(page, topic);
    assert.equal(await page.locator('#text').inputValue(), text);
    assert.equal(await network(page, target).getAttribute('aria-pressed'), 'true');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openDraft(page, topic);
    assert.equal(await network(page, target).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#text').inputValue(), text);
    const persisted = (await list(page)).find(row => row.topic === topic);
    assert.equal(persisted.target, target);
    return { target, switched, exactTextReopened: true, legacy: await verifyLegacy(page) };
  } finally {
    await context.close();
  }
}

try {
  const owner = await session('owner', 390);
  if (stage === 'seed') {
    assert.equal((await save(owner.page, legacySample.topic, legacySample.text)).target, undefined);
    const [saved] = await list(owner.page);
    assert.equal(saved.draft, legacySample.text);
    await owner.context.close();
    console.log(JSON.stringify({ id: saved.draft_id }));
  } else {
    assert.ok(legacy?.id);
    await owner.context.close();
    const phone = await verifyDraft(390, 'linkedin', 'twitter');
    const desktop = await verifyDraft(1440, 'twitter', 'linkedin');
    const other = await session('other', 390);
    assert.deepEqual(await list(other.page), []);
    await other.context.close();
    console.log(JSON.stringify({ phone, desktop, otherOwnerEmpty: true }));
  }
} finally {
  await browser.close();
}
