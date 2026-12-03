/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise the Home Workspace member ribbon and protected Files preview and download.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
const info = await lstat(journal);
assert.ok(info.isFile() && (info.mode & 0o077) === 0);
const { origin, actors, name, notes, sourcePath, size, originalSha256 } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
assert.match(sourcePath, /^\/api\/storage\//);
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const entry = origin + '/cockpit/?app=workspace';
const members = {
  home: { view: 'tool-home--home-dashboard', path: '/api/home/ui' },
  day: { view: 'tool-switchboard--switchboard-today', path: '/api/switchboard/today' },
  social: { view: 'tool-social--social-workspace', path: '/api/social/workspace' },
  career: { view: 'tool-career-hunter--career-board', path: '/api/career-hunter/board-native' },
  video: { view: 'tool-video--video-studio', path: '/api/video/ui' },
  files: { view: 'tool-storage--storage-files', path: '/api/files' },
};

async function login(actor, width) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, acceptDownloads: true });
  context.setDefaultTimeout(8000);
  await context.route('**/*', route => {
    const request = route.request();
    const target = new URL(request.url());
    const read = ['GET', 'HEAD'].includes(request.method());
    const recents = request.method() === 'POST' && target.pathname === '/api/cockpit/recents';
    return target.origin === origin && (read || recents) ? route.continue() : route.abort();
  });
  assert.equal((await context.request.post(origin + '/sessions', { data: { token: actors[actor] }, maxRedirects: 0 })).status(), 201);
  return context;
}

function ribbon(page, member) {
  return page.locator(`#ribbonContainer [data-view="${member.view}"]`);
}

async function expose(page, member) {
  const openMenu = page.getByRole('button', { name: 'Open menu', exact: true });
  if (await openMenu.isVisible() && !await page.locator('.ribbon-nav.mobile-open').count()) await openMenu.click();
  const tile = ribbon(page, member);
  await tile.click();
}

async function openMember(page, member, initial = false) {
  const document = page.waitForResponse(response => {
    return response.request().resourceType() === 'document' && new URL(response.url()).pathname === member.path;
  }).catch(error => error);
  const top = await (initial ? page.goto(entry, { waitUntil: 'domcontentloaded' }) : expose(page, member));
  const response = await document;
  if (response instanceof Error) throw new Error(member.path + ': ' + response.message, { cause: response });
  if (initial) assert.equal(top.status(), 200);
  assert.equal(response.status(), 200);
  const frame = page.frameLocator(`iframe[src^="${member.path}"]`);
  await frame.locator('body').waitFor();
  const title = await frame.locator('title').textContent();
  assert.ok(title?.trim(), member.path);
  assert.equal(new URL(page.url()).searchParams.get('app'), 'workspace');
  return { frame, title };
}

async function openFiles(page) {
  const { frame } = await openMember(page, members.files);
  const listing = page.waitForResponse(response => new URL(response.url()).pathname === '/api/storage/sources/local');
  await frame.getByRole('button', { name: 'Open Swarm local files' }).click();
  assert.equal((await listing).status(), 200);
  return frame;
}

async function readFileInWorkspace(page) {
  const frame = await openFiles(page);
  const filter = frame.getByRole('searchbox', { name: 'Filter files by name' });
  const item = frame.getByRole('button').filter({ hasText: name });
  const second = frame.getByRole('button').filter({ hasText: notes });
  await second.waitFor();
  await filter.fill('diagram');
  await second.waitFor({ state: 'hidden' });
  await item.click();
  const image = frame.getByRole('img', { name, exact: true });
  const pixels = await image.evaluate(async img => {
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  });
  assert.deepEqual(pixels, [7, 5]);
  const download = frame.getByRole('link', { name: 'Download', exact: true });
  assert.equal(await download.getAttribute('href'), sourcePath);
  const event = page.waitForEvent('download');
  await download.click();
  const saved = await readFile(await (await event).path());
  const hash = createHash('sha256').update(saved).digest('hex');
  assert.equal(saved.length, size);
  assert.equal(hash, originalSha256);
  return { previewPixels: pixels, downloadedBytes: saved.length, downloadedSha256: hash };
}

async function owner(width) {
  const ctx = await login('owner', width);
  const page = await ctx.newPage();
  try {
    const opened = {};
    for (const key of ['home', 'day', 'social', 'career', 'video']) {
      const member = members[key];
      const { frame, title } = await openMember(page, member, key === 'home');
      if (key === 'career') await checkBorrowedCareer(page, frame);
      opened[key] = title;
    }
    return { width, opened, ...await readFileInWorkspace(page) };
  } catch (error) {
    console.error('Workspace views', await page.locator('#ribbonContainer [data-view]').evaluateAll(rows => rows.map(row => [row.dataset.view, row.textContent.trim()])), page.frames().map(frame => frame.url()), (await page.locator('#ribbonContainer').innerText()).slice(0, 900));
    throw error;
  } finally {
    await ctx.close();
  }
}

async function checkBorrowedCareer(page, career) {
  await career.locator('html[data-career-frame="borrowed"] .cf-topbar[data-cf-ready]').waitFor();
  assert.notEqual(await page.locator('#ribbonContainer').evaluate(node => getComputedStyle(node).display), 'none');
  assert.equal(await page.locator('iframe[data-career-dedicated]').count(), 0);
  assert.equal(await page.locator('html').getAttribute('data-ef-concierge'), null);
}

async function dedicatedCareer() {
  const context = await login('owner', 390);
  try {
    const page = await context.newPage();
    await page.goto(origin + '/cockpit/?app=career-hunter', { waitUntil: 'domcontentloaded' });
    const career = page.frameLocator('iframe[data-career-dedicated][src^="/api/career-hunter/"]');
    await career.locator('.cf-topbar[data-cf-ready]').waitFor();
    assert.equal(await page.locator('#ribbonContainer').evaluate(node => getComputedStyle(node).display), 'none');
    const before = await career.locator('html').getAttribute('data-career-frame');
    assert.equal(before, 'cockpit');
    return { careerNavigationReady: true, dedicatedChrome: true };
  } finally {
    await context.close();
  }
}

async function nativeShell() {
  const context = await login('owner', 1440);
  try {
    const page = await context.newPage();
    const tools = page.getByRole('navigation', { name: 'Application screens' });
    const screen = page.frameLocator('#active-app-frame');
    const display = () => page.locator('#active-app-tools').evaluate(node => getComputedStyle(node).display);
    await page.goto(origin + '/admin?app=workspace', { waitUntil: 'domcontentloaded' });
    await tools.getByRole('button', { name: 'My jobs', exact: true }).click();
    await screen.locator('html[data-career-frame="borrowed"] .cf-topbar[data-cf-ready]').waitFor();
    assert.notEqual(await display(), 'none');
    await tools.getByRole('button', { name: 'Video Studio', exact: true }).click();
    assert.match(await screen.locator('title').textContent(), /Video Studio/);

    await page.goto(origin + '/admin?app=career-hunter', { waitUntil: 'domcontentloaded' });
    await screen.locator('html[data-career-frame="native"] .cf-topbar[data-cf-ready]').waitFor();
    assert.equal(await display(), 'none');
    return { borrowedVideoOpened: true, dedicatedCareerChrome: true };
  } finally {
    await context.close();
  }
}

async function boundaries() {
  const separate = await login('other', 390);
  const page = await separate.newPage();
  await openMember(page, members.home, true);
  assert.equal(await ribbon(page, members.career).count(), 0);
  assert.equal(await ribbon(page, members.video).count(), 0);
  const files = await openFiles(page);
  await files.locator('.fx-note').filter({ hasText: /empty|no files|yet/i }).first().waitFor();
  assert.equal(await files.getByText(name, { exact: true }).count(), 0);
  const otherOwnerDownloadHttp = await page.evaluate(async path => {
    const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
    return response.status;
  }, sourcePath);
  assert.ok([403, 404].includes(otherOwnerDownloadHttp), 'Separate owner HTTP ' + otherOwnerDownloadHttp);
  await separate.close();

  const outside = await login('outside', 390);
  const profile = await outside.request.get(origin + '/api/ui/profile?name=workspace');
  assert.ok([401, 403, 404].includes(profile.status()), String(profile.status()));
  await outside.close();
  return { otherOwnerDownloadHttp, outsideProfileHttp: profile.status() };
}

try {
  const phone = await owner(390);
  const desktop = await owner(1440);
  console.log(JSON.stringify({ phone, desktop, access: await boundaries(), dedicatedCareer: await dedicatedCareer(), nativeShell: await nativeShell() }));
} finally {
  await browser.close();
}
