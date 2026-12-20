'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { playwright, openInToday, sideways } = require('./browser/today-phone-fixture.cjs');

const PAGE = path.join(__dirname, '..', 'tools', 'social-workspace.html');
const READS = {
  '/api/social/profiles': { profiles: { linkedin: { name: 'Fixture Person' } } },
  '/api/social/content/focus': { focus: 'agents, RAG' },
  '/api/social/content/topics': { cards: [] },
  '/api/social/content/settings': { emailSocialScan: false },
  '/api/social/content/signals': { enabled: false, signals: [] },
  '/api/social/content/drafts': { drafts: [] },
};

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

test('phone 412x915: Social Workspace #focus, #focusSave, and #refreshFeed all meet >= 44px with zero overflow', async () => {
  const { frame, context, errors } = await openInToday(browser, { width: 412, height: 915 }, {
    url: '/api/social/workspace',
    files: { '/api/social/workspace': PAGE },
    reads: READS,
    ready: (f) => f.waitForSelector('#focusSave', { state: 'visible', timeout: 15000 }),
  });
  try {
    const metrics = await frame.evaluate(() => {
      const box = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
      return { focus: box('focus'), focusSave: box('focusSave'), refreshFeed: box('refreshFeed') };
    });
    const fit = await sideways(frame);
    assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
    assert.ok(fit.scrollWidth <= fit.clientWidth, `zero horizontal overflow (${fit.scrollWidth} <= ${fit.clientWidth})`);
    assert.ok(metrics.focus.h >= 44, `#focus height >= 44px: ${JSON.stringify(metrics.focus)}`);
    assert.ok(metrics.focusSave.h >= 44 && metrics.focusSave.w >= 44, `#focusSave >= 44x44: ${JSON.stringify(metrics.focusSave)}`);
    assert.ok(metrics.refreshFeed.h >= 44 && metrics.refreshFeed.w >= 44, `#refreshFeed >= 44x44: ${JSON.stringify(metrics.refreshFeed)}`);
  } finally {
    await context.close();
  }
});

test('desktop 1440x900: Social Workspace renders cleanly with zero horizontal overflow or page errors', async () => {
  const { frame, context, errors } = await openInToday(browser, { width: 1440, height: 900 }, {
    url: '/api/social/workspace',
    files: { '/api/social/workspace': PAGE },
    reads: READS,
    ready: (f) => f.waitForSelector('#focusSave', { state: 'visible', timeout: 15000 }),
  });
  try {
    const fit = await sideways(frame);
    assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
    assert.ok(fit.scrollWidth <= fit.clientWidth, `zero horizontal overflow (${fit.scrollWidth} <= ${fit.clientWidth})`);
  } finally {
    await context.close();
  }
});
