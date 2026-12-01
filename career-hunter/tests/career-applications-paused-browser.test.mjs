/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 1): Applications paused in Chromium at 1440x900 and 412x915, for made-up people, on the shipped Saved answers page and My jobs, every Career call going to Career's real routes on the person's real store (the kernel's own routes stood in). Saved answers shows the Applications paused card first, off with its words; switching it on saves it at once (applications_paused in the store), says since when and offers Undo, which puts it back. My jobs shows the Fill in several panel while applications are paused, with no queue, saying it at its top with a link to Saved answers; off, the panel is gone. Each switch is a 44px target and nothing is wider than the screen. Red on 1.80.13, which had no such switch.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { playwright, tools, ORIGIN, PHONE, DESKTOP } from './helpers/ux-page.mjs';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const API = '/api/career-hunter';
const PLATFORM = process.env.OSHAL_KERNEL_PLATFORM || '';
const SHOTS = process.env.CAREER_REVIEW_SHOTS || '';
let browser, h;
before(async () => {
  browser = await playwright().chromium.launch({ headless: true });
  h = await applyHarness();
});
after(async () => { await browser?.close(); await h?.stop(); });

const real = /^\/api\/career-hunter\/(saved-answers|didnt-go-through|apply-batch|apply-runs|apply-review|answers-to-review|regenerate)(\/|$|\?)/;
async function open(sub, size, address) {
  const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'UTC' });
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== ORIGIN) return route.abort();
    if (p === `${API}/saved-answers-ui`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-saved-answers.html')) });
    if (p === `${API}/board-native`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-job-lists.html')) });
    const asset = p.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && existsSync(join(tools, asset[1]))) return route.fulfill({ status: 200, contentType: asset[1].endsWith('.css') ? 'text/css' : 'application/javascript', body: readFileSync(join(tools, asset[1])) });
    if (real.test(p + url.search)) {
      const answer = await fetch(h.origin + p + url.search, { method: req.method(), headers: { 'content-type': 'application/json', 'x-test-person': sub }, body: req.postData() || undefined });
      return route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') || 'application/json', body: Buffer.from(await answer.arrayBuffer()) });
    }
    const shared = p.match(/^\/shared\/ui\/(css|js)\/([\w.-]+)$/);
    if (shared && PLATFORM && existsSync(join(PLATFORM, 'src/shared/ui', shared[1], shared[2]))) return route.fulfill({ status: 200, contentType: shared[1] === 'css' ? 'text/css' : 'application/javascript', body: readFileSync(join(PLATFORM, 'src/shared/ui', shared[1], shared[2])) });
    if (/^\/(shared|cockpit|ui)\//.test(p)) return route.fulfill({ status: 200, contentType: p.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    const kernel = null;
    if (p === '/api/v1/agent/schedules') return json({ schedules: kernel ? kernel.jobs : [] });
    const activate = p.match(/^\/api\/v1\/agent\/schedules\/([\w-]+)\/activate$/);
    if (activate && kernel) {
      if (kernel.refuse) return json({ message: 'the Jobs screen holds it for an administrator' }, 403);
      kernel.activated.push({ id: activate[1], body: JSON.parse(req.postData() || '{}') });
      kernel.jobs.find((job) => job.id === activate[1]).status = 'active';
      return json({ ok: true });
    }
    if (p === '/api/apply/cards') return json({ cards: [], kept: [] });
    if (p === '/api/auth/user') return json({ authenticated: true, sub, tenant: 'tenant-1', principal_id: sub });
    if (p === '/api/guest/session') return json({ guest: false });
    if (p === `${API}/jobs/stats`) return json({ saved: 0, byStatus: [] });
    if (p === `${API}/jobs`) return json({ jobs: [], exhausted: true, exclusions: [], home: { known: true, label: 'Springfield, IL', radiusMiles: 50, line: '', settingsUrl: `${API}/settings` } });
    if (p === `${API}/resume/state`) return json({ hasResume: true, roles: 3, indexing: false });
    if (p === '/api/apply-operator/workers') return json({ workers: [], selectionConfigured: false, available: false });
    return json({});
  });
  const page = await context.newPage();
  await page.goto(`${ORIGIN}${address}`, { waitUntil: 'load' });
  return { page, context };
}
async function shot(page, name) { if (!SHOTS) return; mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: true }); }
const press = (size, target) => (size === PHONE ? target.tap() : target.click());
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
/** Applications paused as the person's store keeps it; none when Undo put the store back to no Saved answers at all. */
const stored = (one) => { const file = join(one.dir, 'apply_profile.json'); return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).applications_paused : undefined; };

for (const [label, size] of [['computer', DESKTOP], ['phone', PHONE]]) {
  test(`${label}: Saved answers shows Applications paused first; switching it on saves it at once, says since when, and Undo puts it back`, async () => {
    const one = h.person(`pia-paused-${label}`);
    const { page, context } = await open(one.sub, size, `${API}/saved-answers-ui`);
    try {
      const on = page.getByRole('switch', { name: /^Pause all applications/ });
      await on.waitFor();
      assert.equal(await on.isChecked(), false, 'off by default');
      assert.equal(await page.locator('main .card:not([hidden])').first().getAttribute('id'), 'paused', 'the first card on the page');
      assert.match(await text(page.locator('#paused')), /Career approves no job into Fill in several, starts none and puts none back: not Apply for me, not Answers to review, not your own Approve/);
      assert.match(await text(page.locator('#pausedSince')), /^Not paused/);
      const box = await on.boundingBox();
      assert.ok(box.height >= 44, 'a 44px target');
      await press(size, on);
      await page.locator('#pausedSaved', { hasText: 'Saved. Applications are paused.' }).waitFor();
      assert.equal(stored(one).on, true, 'kept in the person\'s store');
      assert.match(await text(page.locator('#pausedSince')), /^Paused since /);
      await shot(page, `applications-paused-${label}`);
      assert.ok(await fits(page), 'nothing is wider than the screen');
      await press(size, page.locator('#pausedUndo'));
      await page.locator('#pausedSaved', { hasText: 'Put back as it was.' }).waitFor();
      assert.equal(await on.isChecked(), false);
      assert.equal(stored(one)?.on ?? false, false, 'Undo put it back');
    } finally { await context.close(); }
  });

  test(`${label}: My jobs says applications are paused at the top of Fill in several, with no queue, and links to Saved answers`, async () => {
    const one = h.person(`pia-panel-${label}`);
    const page0 = (await h.call('GET', '/saved-answers', null, one.sub)).body;
    assert.equal((await h.call('POST', '/saved-answers', { revision: page0.revision, paused: { on: true } }, one.sub)).code, 200);
    const { page, context } = await open(one.sub, size, `${API}/board-native`);
    try {
      const line = page.locator('#applyBatch [data-ab-paused]');
      await line.waitFor();
      assert.match(await text(line), /^Applications are paused\. Career approves no job into Fill in several, starts none and puts none back/);
      assert.equal(await line.getByRole('link', { name: 'Saved answers' }).getAttribute('href'), `${API}/saved-answers-ui`);
      await shot(page, `applications-paused-panel-${label}`);
      assert.ok(await fits(page), 'nothing is wider than the screen');
    } finally { await context.close(); }
    const page1 = (await h.call('GET', '/saved-answers', null, one.sub)).body;
    assert.equal((await h.call('POST', '/saved-answers', { revision: page1.revision, paused: { on: false } }, one.sub)).code, 200);
    const again = await open(one.sub, size, `${API}/board-native`);
    try {
      await again.page.waitForTimeout(1500);
      assert.equal(await again.page.locator('#applyBatch').isVisible(), false, 'off, with no queue, the panel is gone');
    } finally { await again.context.close(); }
  });
}
