'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { playwright, openInToday, sideways } = require('./browser/today-phone-fixture.cjs');

const PAGE = path.join(__dirname, '..', 'tools', 'drone-ops.html');
const READS = {
  '/api/drone/fleet': {
    configured: true,
    fleet: [{ id: 'sim-1', name: 'Sim-1', state: 'idle', battery: 92, alt: 0, lat: 30.4, lon: -86.6 }],
  },
  '/api/drone/missions': { missions: [] },
  '/api/drone/fleet/patterns': { patterns: [] },
  '/api/drone/show/status': { active: false },
  '/api/drone/conversation': { messages: [] },
};

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

test('phone 412x915: Drone Ops inputs (#takeoffAlt, #yawDeg, #ledColor, #camPan) and controls meet >= 44px with zero overflow', async () => {
  const { frame, context, errors } = await openInToday(browser, { width: 412, height: 915 }, {
    url: '/api/drone/app',
    files: { '/api/drone/app': PAGE },
    reads: READS,
    scripts: { '/cockpit/js/app-workflows.js': 'export async function mountConnectedActions() {}' },
    ready: (f) => f.waitForSelector('#takeoffAlt', { state: 'attached', timeout: 15000 }),
  });
  try {
    const metrics = await frame.evaluate(() => {
      const box = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
      const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
      const small = [...document.querySelectorAll('button, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), select')]
        .filter(vis)
        .map((el) => { const r = el.getBoundingClientRect(); return { id: el.id || '', cls: String(el.className || ''), h: Math.round(r.height) }; })
        .filter((c) => c.h < 44);
      return { takeoffAlt: box('takeoffAlt'), yawDeg: box('yawDeg'), ledColor: box('ledColor'), camPan: box('camPan'), small };
    });
    const fit = await sideways(frame);
    assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
    assert.ok(fit.scrollWidth <= fit.clientWidth, `zero horizontal overflow (${fit.scrollWidth} <= ${fit.clientWidth})`);
    for (const key of ['takeoffAlt', 'yawDeg', 'ledColor', 'camPan']) {
      assert.ok(metrics[key].h >= 44, `${key} height >= 44px: ${JSON.stringify(metrics[key])}`);
    }
    assert.deepEqual(metrics.small, [], `zero sub-44px controls on phone: ${JSON.stringify(metrics.small)}`);
  } finally {
    await context.close();
  }
});

test('desktop 1440x900: Drone Ops renders cleanly with zero horizontal overflow or page errors', async () => {
  const { frame, context, errors } = await openInToday(browser, { width: 1440, height: 900 }, {
    url: '/api/drone/app',
    files: { '/api/drone/app': PAGE },
    reads: READS,
    scripts: { '/cockpit/js/app-workflows.js': 'export async function mountConnectedActions() {}' },
    ready: (f) => f.waitForSelector('#takeoffAlt', { state: 'attached', timeout: 15000 }),
  });
  try {
    const fit = await sideways(frame);
    assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
    assert.ok(fit.scrollWidth <= fit.clientWidth, `zero horizontal overflow (${fit.scrollWidth} <= ${fit.clientWidth})`);
  } finally {
    await context.close();
  }
});
