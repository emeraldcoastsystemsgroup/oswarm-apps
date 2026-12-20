import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, '..');
const { ORIGIN, playwright, sideways } = require('./browser/today-phone-fixture.cjs');
const tpl = require(join(pkgDir, 'routes', 'marketing-templates.js'));
const smsModel = require(join(pkgDir, 'routes', 'marketing-sms-model.js'));
const audModel = require(join(pkgDir, 'routes', 'marketing-audience-model.js'));
const PAGE = join(pkgDir, 'tools', 'marketing-engine.html');
const CONTACT_ID = '11111111-1111-4111-8111-111111111111';

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

function createInboundFixtureState() {
  const phone = '+14155550199';
  const phoneHash = audModel.hashAddress(phone);
  const state = {
    suppressed: false,
    contacts: [{ contact_id: CONTACT_ID, email: 'alex@example.com', display_name: 'Alex', phone_e164: phone, phone_hash: phoneHash, timezone: 'America/Los_Angeles', timezone_inferred: true, status: 'active' }],
    events: [],
    counts: { stop: 0, help: 0, start: 0, none: 0 },
  };
  const handleKeyword = (body) => {
    const c = smsModel.classifyInboundSmsKeyword(body, 'Open Swarm Alerts');
    if (c.action === 'stop') state.suppressed = true;
    if (c.action === 'start') state.suppressed = false;
    state.counts[c.action] = (state.counts[c.action] || 0) + 1;
    const ev = {
      event_id: `ev-${state.events.length + 1}`,
      phone_hash: phoneHash,
      keyword: c.keyword || '',
      action: c.action,
      signature_verified: false,
      suppressed: c.action === 'stop',
      revoked_consents: c.action === 'stop' ? 1 : 0,
      cancelled_queue_items: 0,
      reply_text: c.replyText || '',
    };
    state.events.unshift(ev);
    return {
      action: c.action, keyword: c.keyword, suppressed: c.action === 'stop',
      resubscribed: c.action === 'start', replyText: c.replyText,
      twiml: smsModel.buildTwimlReply(c.replyText), event: ev,
    };
  };
  return { state, handleKeyword };
}

async function openInboundHarness(viewport) {
  const phone = viewport.width <= 640;
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
  const { state, handleKeyword } = createInboundFixtureState();
  const errors = [];
  const dialogs = [];
  await context.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== ORIGIN) return route.abort();
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/marketing') return route.fulfill({ status: 200, path: PAGE, contentType: 'text/html; charset=utf-8' });
    if (url.pathname === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function mountConnectedActions(){return Promise.resolve();}' });
    if (url.pathname === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){return Promise.resolve(null);}' });
    if (/\.css$/.test(url.pathname)) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (/\.m?js$/.test(url.pathname)) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    if (url.pathname === '/api/marketing/overview') return json(200, { campaigns: [], channels: [], scorecard: [], pendingProposals: [], experiments: [], recentRuns: [] });
    if (url.pathname === '/api/marketing/content') return json(200, { items: [] });
    if (url.pathname === '/api/marketing/compliance') return json(200, { settings: tpl.DEFAULT_COMPLIANCE_SETTINGS, readiness: tpl.complianceReadiness(tpl.DEFAULT_COMPLIANCE_SETTINGS), counts: { contactCount: 1, confirmedConsentCount: 1, suppressionCount: state.suppressed ? 1 : 0 } });
    if (url.pathname === '/api/marketing/audience/contacts') return json(200, { contacts: state.contacts, total: 1 });
    if (url.pathname === '/api/marketing/audience/sms/queue') return json(200, { items: [], total: 0 });
    if (url.pathname === '/api/marketing/audience/sms/inbound-events') return json(200, { items: state.events, total: state.events.length, counts: state.counts });
    if (url.pathname === '/api/marketing/audience/sms/keyword' && req.method() === 'POST') return json(200, handleKeyword(req.postDataJSON().body));
    if (/^\/api\/marketing\/(audience\/signup-forms|audience\/lists|audience\/suppressions|broadcasts|sequences)$/.test(url.pathname)) return json(200, { forms: [], lists: [], suppressions: [], broadcasts: [], sequences: [] });
    return json(404, { error: 'not_found' });
  });
  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(String(err.message)));
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await page.goto(`${ORIGIN}/api/marketing`, { waitUntil: 'load' });
  return { context, page, errors, dialogs };
}

async function runInboundJourney(viewport) {
  const { context, page, errors, dialogs } = await openInboundHarness(viewport);
  try {
    if (viewport.width <= 640) {
      await page.click('#tab-more');
      await page.waitForSelector('#morePopover.show');
      await page.click('#moreCompliance');
    } else {
      await page.click('#tab-compliance');
    }
    await page.waitForSelector(`#smsScheduleContact option[value="${CONTACT_ID}"]`, { state: 'attached' });
    await page.selectOption('#smsScheduleContact', CONTACT_ID);

    for (const [kw, expectText, expectCount] of [
      ['STOP', /STOP.*unsubscribed/i, 'STOP 1'],
      ['HELP', /HELP.*SMS support/i, 'HELP 1'],
      ['START', /START.*re-subscribed/i, 'START 1'],
    ]) {
      await page.fill('#smsKeywordInput', kw);
      await page.click('#smsKeywordBtn');
      await page.waitForFunction((rx) => new RegExp(rx, 'i').test(document.querySelector('#smsScheduleOut')?.textContent || ''), expectText.source);
      assert.match(await page.textContent('#smsTwimlOut'), /<Response><Message>.*<\/Message><\/Response>/);
      await page.waitForFunction((badge) => (document.querySelector('#smsInboundLog')?.textContent || '').includes(badge), expectCount);
    }
    assert.equal(await page.locator('#smsInboundTable tbody tr').count(), 3);
    const fit = await sideways(page);
    assert.ok(fit.scrollWidth <= fit.clientWidth, `${viewport.width}x${viewport.height}: zero overflow (${fit.offenders.join(', ')})`);
    assert.deepEqual(dialogs, [], 'zero native browser dialogs');
    assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('1440x900 desktop: STOP, HELP, and START inbound compliance keywords update TwiML output and audit log', async () => {
  await runInboundJourney({ width: 1440, height: 900 });
});

test('412x915 phone: STOP, HELP, and START inbound compliance keywords work cleanly with zero horizontal overflow', async () => {
  await runInboundJourney({ width: 412, height: 915 });
});
