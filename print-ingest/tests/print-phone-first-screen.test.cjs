'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SIZES, playwright, openInToday, screenTop, sideways, underOrbAtEnd } = require('./browser/today-phone-fixture.cjs');

const PAGE = path.join(__dirname, '..', 'ui', 'index.html');
const READS = { '/api/print-ingest/documents': { documents: [] } };

let browser;
test.before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

const drawn = (frame, selector) => frame.evaluate((sel) => { const el = document.querySelector(sel); return Boolean(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'); }, selector);

for (const size of SIZES) {
  test(`${size.width}x${size.height}: the Print Inbox list starts near the top`, { timeout: 60000 }, async (t) => {
    const phone = size.width <= 640;
    const { page, frame, context, writes, errors } = await openInToday(browser, size, { url: '/api/print-ingest/app', files: { '/api/print-ingest/app': PAGE }, reads: READS,
      ready: (f) => f.waitForFunction(() => document.querySelector('#list .empty') && !document.getElementById('printedNote').hidden, null, { timeout: 15000 }) });
    try {
      const list = await screenTop(page, frame, '#list');
      t.diagnostic(`list ${list}px (${Math.round((list / size.height) * 100)}%)`);
      const fit = await sideways(frame);
      assert.ok(fit.scrollWidth <= fit.clientWidth, `nothing scrolls the page sideways (${fit.offenders.join(', ')})`);
      assert.equal(await drawn(frame, '#printedNote'), true, 'the printed-documents note still shows');
      assert.equal(await frame.locator('.tabs [role="tab"]').count(), 2, 'both tabs show');
      if (phone) {
        assert.ok(list !== null && list <= size.height * 0.3, `the list starts within the top 30%: ${list}px of ${size.height}`);
        assert.equal(await drawn(frame, '.wrap > .sub:not(#printedNote)'), false, 'the one-line explanation steps aside');
        assert.deepEqual(await underOrbAtEnd(page, frame), [], 'nothing to tap is under the floating Jarvis button at the end');
      } else {
        assert.equal(await drawn(frame, '.wrap > .sub:not(#printedNote)'), true, 'the desktop keeps the explanation');
      }
      assert.deepEqual(writes, ['POST /api/print-ingest/printed/collect'], 'the only write is taking printed documents in, refused here');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

test('412x915: Print Inbox tabs, editable document title and decision actions meet 44px phone touch targets', { timeout: 60000 }, async () => {
  const reads = {
    '/api/print-ingest/documents': {
      documents: [{
        intakeId: 'doc-touch-1',
        title: 'Hardware Store Receipt',
        state: 'awaiting_approval',
        textChars: 113,
        createdAt: '2026-10-11T23:12:15Z',
        recommendation: {
          proposals: [{ id: 'private', label: 'Private to me', recommended: true, confidence: 'medium', reason: 'safe default', audienceSummary: 'Readable by only you' }],
        },
      }],
    },
  };
  const { frame, context, errors } = await openInToday(browser, { width: 412, height: 915 }, {
    url: '/api/print-ingest/app', files: { '/api/print-ingest/app': PAGE }, reads,
    ready: (f) => f.waitForSelector('input.title-edit', { state: 'visible', timeout: 15000 }),
  });
  try {
    const selectors = ['.tabs [role="tab"]:nth-child(1)', '.tabs [role="tab"]:nth-child(2)', 'input.title-edit', '.doc .actions button:nth-child(1)', '.doc .actions button:nth-child(2)'];
    for (const sel of selectors) {
      const box = await frame.locator(sel).boundingBox();
      assert.ok(box && box.height >= 44, `phone ${sel} height >= 44px (got ${box ? Math.round(box.height) : 'null'})`);
    }
    const fit = await sideways(frame);
    assert.ok(fit.scrollWidth <= fit.clientWidth, `no horizontal overflow (${fit.offenders.join(', ')})`);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
