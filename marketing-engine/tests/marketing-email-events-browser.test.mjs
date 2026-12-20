import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, '..');
const { ORIGIN, playwright, sideways } = require('./browser/today-phone-fixture.cjs');
const model = require(join(pkgDir, 'routes', 'marketing-email-events-model.js'));
const PAGE = join(pkgDir, 'tools', 'marketing-engine.html');

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function openEmailEventsHarness(viewport) {
  const phone = viewport.width <= 640;
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
  const events = [];
  const counts = { delivered: 0, clicked: 0, bounced: 0, complained: 0, delivery_delayed: 0, suppressed: 0 };
  const errors = [];
  const dialogs = [];
  await context.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== ORIGIN) return route.abort();
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/marketing') return route.fulfill({ status: 200, path: PAGE, contentType: 'text/html; charset=utf-8' });
    if (url.pathname.startsWith('/shared/ui/')) return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    if (url.pathname === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function mountConnectedActions(){return Promise.resolve();}' });
    if (url.pathname === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){return Promise.resolve(null);}' });
    if (url.pathname === '/api/marketing/overview') return json(200, { campaigns: [], channels: [], content: [], scorecard: [], experiments: [], proposals: [], ledger: [] });
    if (url.pathname === '/api/marketing/deliveries/email-events') return json(200, { events, counts });
    if (url.pathname === '/api/marketing/deliveries/email-events/simulate' && req.method() === 'POST') {
      const parsed = model.parseResendWebhookPayload(req.postDataJSON());
      if (!parsed.ok) return json(400, { error: parsed.error, message: parsed.message });
      const e = parsed.event;
      const row = {
        event_id: `ev-${events.length + 1}`, event_type: e.eventType, bounce_type: e.bounceType,
        signature_verified: false, suppressed: e.shouldSuppress, revoked_consents: e.shouldSuppress ? 1 : 0, raw_reason: e.reason,
      };
      events.unshift(row);
      counts[e.eventType] = (counts[e.eventType] || 0) + 1;
      if (e.shouldSuppress) counts.suppressed += 1;
      return json(200, { ok: true, suppressed: e.shouldSuppress, event: row });
    }
    return json(200, { items: [], contacts: [], lists: [], suppressions: [], templates: [], forms: [], broadcasts: [], sequences: [] });
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await page.goto(`${ORIGIN}/api/marketing`, { waitUntil: 'load' });
  await page.waitForSelector('#tab-board');
  return { context, page, errors, dialogs };
}

test('1440x900 desktop Compliance: hard bounce & complaint auto-suppress while delivered logs cleanly', async () => {
  const { context, page, errors, dialogs } = await openEmailEventsHarness({ width: 1440, height: 900 });
  try {
    await page.click('#tab-compliance');
    await page.waitForSelector('#pane-compliance.on #emailEventsCard');

    await page.fill('#emailEvtAddr', 'hardbounce@example.com');
    await page.selectOption('#emailEvtType', 'email.bounced|hard');
    await page.click('#emailEvtRunBtn');
    await page.waitForFunction(() => document.getElementById('emailEvtSuppressed')?.textContent === 'Suppressed: 1');
    assert.equal(await page.textContent('#emailEvtBounced'), 'Bounced: 1');

    await page.fill('#emailEvtAddr', 'spam@example.com');
    await page.selectOption('#emailEvtType', 'email.complained|');
    await page.click('#emailEvtRunBtn');
    await page.waitForFunction(() => document.getElementById('emailEvtSuppressed')?.textContent === 'Suppressed: 2');
    assert.equal(await page.textContent('#emailEvtComplained'), 'Complained: 1');

    await page.fill('#emailEvtAddr', 'ok@example.com');
    await page.selectOption('#emailEvtType', 'email.delivered|');
    await page.click('#emailEvtRunBtn');
    await page.waitForFunction(() => document.getElementById('emailEvtDelivered')?.textContent === 'Delivered: 1');
    assert.equal(await page.textContent('#emailEvtSuppressed'), 'Suppressed: 2');
    assert.equal(await page.locator('#emailEvtTable tbody tr').count(), 3);

    const fit = await sideways(page.mainFrame());
    assert.ok(fit.scrollWidth <= fit.clientWidth, `desktop overflow (${fit.scrollWidth} > ${fit.clientWidth})`);
    assert.deepEqual(dialogs, []);
    assert.deepEqual(errors, [], `unexpected desktop errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
});

test('412x915 phone Compliance: Email delivery events card works cleanly with zero overflow', async () => {
  const { context, page, errors, dialogs } = await openEmailEventsHarness({ width: 412, height: 915 });
  try {
    await page.click('#tab-more');
    await page.waitForSelector('#morePopover.show');
    await page.click('#moreCompliance');
    await page.waitForSelector('#pane-compliance.on #emailEventsCard');

    await page.fill('#emailEvtAddr', 'mobile-bounce@example.com');
    await page.selectOption('#emailEvtType', 'email.bounced|hard');
    await page.click('#emailEvtRunBtn');
    await page.waitForFunction(() => document.getElementById('emailEvtSuppressed')?.textContent === 'Suppressed: 1');

    const fit = await sideways(page.mainFrame());
    assert.ok(fit.scrollWidth <= fit.clientWidth, `phone overflow (${fit.scrollWidth} > ${fit.clientWidth})`);
    assert.deepEqual(dialogs, []);
    assert.deepEqual(errors, [], `unexpected phone errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
});
