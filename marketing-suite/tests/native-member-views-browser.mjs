/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise Marketing group pages and named member roles in signed-in Native.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
const input = await lstat(journal);
assert.ok(input.isFile() && (input.mode & 0o077) === 0);
const { origin, actors } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });

const groupViews = [
  ['marketing-engine--marketing-engine', '/api/marketing', /marketing/i],
  ['switchboard--switchboard-compose', '/api/switchboard/compose', /compose/i],
  ['switchboard--switchboard-calendar', '/api/switchboard/calendar', /calendar/i],
  ['social--social-workspace', '/api/social/workspace', /social workspace/i],
  ['social--social-accounts', '/utilities', /connections & defaults/i],
];
const extraViews = [
  ['brand-graphics--brand-graphics', '/api/brand-graphics/review', /brand graphics/i],
  ['presentations--presentations-studio', '/api/presentations/editor/app', /ai office/i],
  ['video--video-studio', '/api/video/ui', /video studio/i],
  ['switchboard--switchboard-feeds', '/api/feeds/dashboard', /feeds/i],
];

async function login(token, width) {
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  context.setDefaultTimeout(10_000);
  await context.route('**/*', route => {
    const request = route.request();
    const target = new URL(request.url());
    const recents = request.method() === 'POST' && target.pathname === '/api/cockpit/recents';
    const read = ['GET', 'HEAD'].includes(request.method());
    return target.origin === origin && (read || recents) ? route.continue() : route.abort();
  });
  assert.equal((await context.request.post(origin + '/sessions', { data: { token }, maxRedirects: 0 })).status(), 201);
  return context;
}

function tile(page, view) {
  return page.locator(`#ribbonContainer [data-view="tool-${view}"]`);
}

async function exposeMenu(page) {
  const open = page.getByRole('button', { name: 'Open menu', exact: true });
  if (await open.isVisible() && !await page.locator('.ribbon-nav.mobile-open').count()) await open.click();
}

async function openView(page, view, documents) {
  const [id, path, expectedTitle] = view;
  const control = tile(page, id);
  await control.waitFor({ state: 'attached' });
  if (!await control.evaluate(button => button.classList.contains('active'))) {
    await exposeMenu(page);
    await control.click();
  }
  const frame = page.frameLocator(`iframe[src^="${path}"]`);
  const title = await frame.locator('title').textContent();
  assert.match(title, expectedTitle, `${id} response was ${JSON.stringify(documents[path])}`);
  assert.equal(documents[path], 200, id);
  return { path, title, status: documents[path] };
}

async function inspect(width, withMemberRoles) {
  const context = await login(withMemberRoles ? actors.creative : actors.group, width);
  const page = await context.newPage();
  const documents = {};
  page.on('response', response => {
    if (response.request().resourceType() === 'document') {
      documents[new URL(response.url()).pathname.replace(/\/$/, '')] = response.status();
    }
  });
  try {
    assert.equal((await page.goto(origin + '/cockpit/?app=marketing-suite', { waitUntil: 'domcontentloaded' })).status(), 200);
    const opened = [];
    const limited = [];
    for (const view of groupViews) opened.push(await openView(page, view, documents));
    for (const view of extraViews) {
      if (withMemberRoles) {
        opened.push(await openView(page, view, documents));
        continue;
      }
      const [id, path] = view;
      assert.equal(await tile(page, id).count(), 0, id);
      const response = await context.request.get(origin + path, { maxRedirects: 0 });
      assert.ok([401, 403].includes(response.status()), `${path} returned ${response.status()}`);
      limited.push({ path, status: response.status() });
    }
    return { opened, limited };
  } finally {
    await context.close();
  }
}

async function verifyOutside() {
  const context = await login(actors.outside, 390);
  try {
    const response = await context.request.get(origin + '/api/ui/profile?name=marketing-suite');
    assert.ok([401, 403].includes(response.status()));
    assert.equal((await response.json()).profile, undefined);
    return { profileHttp: response.status() };
  } finally {
    await context.close();
  }
}

try {
  const phone = { group: await inspect(390, false), withRoles: await inspect(390, true) };
  const desktop = { group: await inspect(1440, false), withRoles: await inspect(1440, true) };
  console.log(JSON.stringify({ phone, desktop, outside: await verifyOutside() }));
} finally {
  await browser.close();
}
