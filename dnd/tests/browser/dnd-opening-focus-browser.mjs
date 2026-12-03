/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify keyboard focus, covered controls and Timeline through a signed-in campaign opening.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, token } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const base = '/api/dnd';
const writes = new Set(['campaign', 'claim', 'state', 'archive', 'snapshot'].map(path => base + '/' + path));

async function open() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await context.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'GET' || (request.method() === 'POST' && writes.has(url.pathname))) return route.continue();
    return route.abort();
  });
  assert.equal((await context.request.post(origin + '/sessions', { data: { token }, maxRedirects: 0 })).status(), 201);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  assert.equal((await page.goto(origin + base + '/table', { waitUntil: 'domcontentloaded' })).status(), 200);
  return page;
}

async function start(page) {
  await page.getByRole('button', { name: /Start New Campaign/ }).click();
  await page.locator('[data-choose-adventure]').first().click();
  await page.getByRole('button', { name: 'Create Multiplayer Lobby', exact: true }).click();
  await page.locator('[data-lobby-claim]').first().click();
  const launch = page.getByRole('button', { name: 'Start the Quest', exact: true });
  await launch.waitFor();
  await page.waitForFunction(() => !document.getElementById('ovLaunch')?.disabled);
  await page.evaluate(() => {
    const combatants = board.tokens.filter(token => !token.fled && token.kind !== 'prop' && !token.dead);
    const seat = combatants.findIndex(token => token.kind === 'pc' && controls(token));
    if (seat < 0) throw new Error('The signed-in host must first claim a hero.');
    let ordinal = 0;
    // Use the rules engine's fixture RNG so the claimed hero takes the first turn.
    ENG.setRng(() => ordinal++ === seat ? 0.99 : 0.01);
  });
  await launch.click();
  await page.locator('.intro-skip').waitFor();
}

async function assertPresentationOwnsFocus(page, surface) {
  const blocker = page.locator(surface);
  await blocker.waitFor({ timeout: 23000 });
  await page.waitForFunction(selector => document.querySelector(selector)?.contains(document.activeElement), surface);
  const stage = await page.evaluate(selector => {
    const blocker = document.querySelector(selector), more = document.getElementById('moreBtn');
    const bounds = more.getBoundingClientRect();
    const coveringNode = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    more.focus();
    return { paintedAboveMore: blocker.contains(coveringNode),
      blockedBackgroundFocus: blocker.contains(document.activeElement) && document.activeElement !== more };
  }, surface);
  assert.deepEqual(stage, { paintedAboveMore: true, blockedBackgroundFocus: true });
  const devtools = await page.context().newCDPSession(page);
  try {
    const { nodes } = await devtools.send('Accessibility.getFullAXTree');
    const exposed = nodes.filter(node => !node.ignored);
    assert.ok(!exposed.some(node => node.role?.value === 'button' && /More$/.test(node.name?.value || '')));
    assert.ok(!exposed.some(node => node.role?.value === 'menuitem' && /Timeline/.test(node.name?.value || '')));
  } finally {
    await devtools.detach();
  }
}

async function verifyRestoredTimeline(page) {
  await page.waitForFunction(() => {
    const stage = document.getElementById('stage');
    return !stage.querySelector('.intro, .combat-dice-box') && board?.mode === 'combat' && board?.presentationGate?.complete;
  }, null, { timeout: 50000 });
  await page.waitForFunction(() => document.activeElement?.id === 'moreBtn');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('moreBtn').getAttribute('aria-expanded') === 'true');
  await page.getByRole('menuitem', { name: /Timeline/ }).waitFor();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Timeline Playback', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Current saved board', exact: false }).waitFor();
}

async function run() {
  const page = await open();
  await start(page);
  const intro = page.getByRole('dialog', { name: 'Campaign opening' });
  await intro.getByRole('button', { name: /Skip/ }).waitFor();
  await assertPresentationOwnsFocus(page, '.intro');
  assert.ok(await page.locator('.intro-skip').evaluate(button => document.activeElement === button));
  await page.keyboard.press('Enter');
  await assertPresentationOwnsFocus(page, '.combat-dice-box');
  await page.getByRole('status').filter({ hasText: /everyone sees the same die/ }).first().waitFor();
  await verifyRestoredTimeline(page);
  return { case: 'CATALOG-DND-TIMELINE-OPENING-002', openingSkipFocused: true, initiativeOwnsFocus: true,
    coveredControlsUnavailable: true, keyboardTimelineRestored: true, viewport: page.viewportSize() };
}

try {
  console.log(JSON.stringify(await run()));
} finally {
  await browser.close();
}
