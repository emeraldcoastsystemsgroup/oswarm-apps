'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SIZES, playwright, openInToday, screenTop, sideways } = require('./browser/today-phone-fixture.cjs');

const PAGE = path.join(__dirname, '..', 'tools', 'travel-app.html');
const offer = (n) => ({ id: `fixture-offer-${n}`, airline: `Fixture Air ${n}`, cabin: 'economy', price: 180 + n * 20, currency: 'USD',
  slices: [{ origin: 'TPA', destination: 'DCA', stops: n === 1 ? 0 : 1, duration: '3h 10m', departAt: '2026-12-16T08:00:00' }] });
const READS = { '/api/travel/config': { mode: 'test' }, '/api/travel/watches': { watches: [] },
  '/api/travel/flights': { source: 'duffel-test', note: 'Duffel test fares, not real prices.', items: [offer(1), offer(2), offer(3)], price: { verdict: 'typical', advice: 'A typical price for this route.' } } };

// The kernel modules the page imports for connected actions and hand-offs: stand-ins that do nothing.
const SCRIPTS = { '/cockpit/js/app-workflows.js': 'export function mountConnectedActions() { return Promise.resolve(); }',
  '/cockpit/js/app-handoff.js': 'export function receiveHandoff() { return Promise.resolve(null); }' };

let browser;
test.before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

const drawn = (frame, selector) => frame.evaluate((sel) => { const el = document.querySelector(sel); return Boolean(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'); }, selector);

/** @description At the end of the page, the buttons and links under the page's own floating Travel concierge button. */
function underConcierge() {
  const se = document.scrollingElement || document.documentElement;
  se.scrollTop = se.scrollHeight;
  const b = document.querySelector('.concierge-open-btn');
  if (!b || !b.getClientRects().length) return [];
  const o = b.getBoundingClientRect();
  return [...document.querySelectorAll('button,a[href],input,select,textarea')].filter((el) => el !== b && el.getClientRects().length)
    .filter((el) => { const r = el.getBoundingClientRect(); return r.bottom > o.top && r.top < o.bottom && r.right > o.left && r.left < o.right; })
    .map((el) => (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 30));
}

for (const size of SIZES) {
  test(`${size.width}x${size.height}: the flight search is compact and a search's options start near the top`, { timeout: 60000 }, async (t) => {
    const phone = size.width <= 640;
    const { page, frame, context, writes, errors } = await openInToday(browser, size, { url: '/api/travel/app', files: { '/api/travel/app': PAGE }, reads: READS, scripts: SCRIPTS,
      ready: (f) => f.waitForSelector('#f_origin', { timeout: 15000 }) });
    try {
      await page.evaluate(() => document.getElementById('jarvisOrbFab')?.remove()); // Today hides its button for Travel (ribbon.hideAssistant)
      const form = await screenTop(page, frame, '#searchForm'), empty = await screenTop(page, frame, '#results');
      t.diagnostic(`form ${form}px, results line ${empty}px (${Math.round((empty / size.height) * 100)}%)`);
      let fit = await sideways(frame);
      assert.ok(fit.scrollWidth <= fit.clientWidth, `nothing scrolls the page sideways (${fit.offenders.join(', ')})`);
      if (phone) {
        assert.ok(form !== null && form <= size.height * 0.3, `the search starts within the top 30%: ${form}px of ${size.height}`);
        assert.ok(empty !== null && empty + 30 <= size.height, `the empty results line shows on the first screen: ${empty}px of ${size.height}`);
        assert.equal(await drawn(frame, 'header .sub'), false, 'the tagline steps aside');
        const rows = await frame.evaluate(() => { const tops = []; for (const f of document.querySelectorAll('#searchForm > .field:not(:has(#f_swap))')) { const r = f.getBoundingClientRect(); if (!tops.some((x) => Math.abs(x - r.bottom) < 6)) tops.push(r.bottom); } return tops.length; });
        assert.equal(rows, 4, `the flight search is four rows (${rows})`);
        const swap = await frame.locator('#f_swap').boundingBox(), from = await frame.locator('#f_origin').boundingBox();
        assert.ok(swap.width >= 44 && swap.height >= 44 && swap.x > from.x + from.width - 1, 'Swap is a whole 44 px button beside From and To');
      } else {
        assert.equal(await drawn(frame, 'header .sub'), true, 'the desktop keeps the tagline');
      }
      await frame.locator('#f_origin').fill('TPA');
      await frame.locator('#f_dest').fill('DCA');
      await frame.locator('#searchForm button[type="submit"]').click();
      await frame.waitForSelector('#results .card');
      const first = await screenTop(page, frame, '#results .card');
      t.diagnostic(`first option ${first}px (${Math.round((first / size.height) * 100)}%)`);
      if (phone) {
        assert.ok(first !== null && first <= size.height * 0.3, `after the search the first option starts within the top 30%: ${first}px of ${size.height}`);
        assert.equal(await drawn(frame, '#searchForm'), false, 'the search folds');
        assert.match(await frame.locator('#searchSummaryText').textContent(), /^TPA → DCA · /, 'into one line naming the trip');
        const edit = await frame.locator('#searchEdit').boundingBox(), line = await frame.locator('#searchSummary').boundingBox();
        assert.ok(edit.height >= 44 && edit.x + edit.width <= line.x + line.width + 1 && edit.y >= line.y - 1 && edit.y + edit.height <= line.y + line.height + 1, 'with a whole 44 px Edit search inside it');
        await frame.locator('#searchEdit').click();
        assert.equal(await drawn(frame, '#searchForm'), true, 'Edit search opens the form again');
        assert.equal(await frame.locator('#f_origin').inputValue(), 'TPA', 'with the typed trip');
        assert.deepEqual(await frame.evaluate(underConcierge), [], 'the Travel concierge button covers nothing at the end of the page');
      } else {
        assert.equal(await drawn(frame, '#searchForm'), true, 'the desktop keeps the form open after the search');
        assert.equal(await drawn(frame, '#searchSummary'), false, 'and draws no folded line');
      }
      fit = await sideways(frame);
      assert.ok(fit.scrollWidth <= fit.clientWidth, `nothing scrolls sideways after the search (${fit.offenders.join(', ')})`);
      assert.deepEqual(writes, [], 'searching writes nothing');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

const HANDOFF = 'https://www.booking.com/searchresults.html?ss=';
const HANDOFF_READS = {
  '/api/travel/config': { mode: 'test' },
  '/api/travel/watches': { items: [] },
  '/api/travel/hotels': url => ({
    source: 'handoff', items: [], deepLink: HANDOFF + url.searchParams.get('city'),
  }),
};
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { resolve, promise };
}

async function hold(page, match, response) {
  const called = deferred();
  const release = deferred();
  await page.route(match, async route => {
    called.resolve();
    await release.promise;
    await route.fulfill(response);
  }, { times: 1 });
  return { called: called.promise, release: release.resolve };
}

async function finish(page, frame, match, release) {
  const response = page.waitForResponse(reply => match(new URL(reply.url())));
  release();
  await (await response).finished();
  await frame.locator('#results').evaluate(() =>
    new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function submitHotel(frame, city) {
  await frame.locator('#h_city').fill(city);
  await frame.getByRole('button', { name: 'Search hotels' }).click();
}

async function assertHotel(frame, city) {
  const result = frame.locator('#results a');
  await result.waitFor();
  assert.match(await result.innerText(), /Booking\.com/);
  assert.equal(await result.getAttribute('href'), HANDOFF + city);
}

test('APP-TRAVEL-SEARCH-ORDER-001 an older response cannot replace the newer Travel handoff', { timeout: 45000 }, async () => {
  const { context, page, frame, writes } = await openInToday(browser, { width: 390, height: 844 }, {
    url: '/api/travel/app', files: { '/api/travel/app': PAGE }, reads: HANDOFF_READS, scripts: SCRIPTS,
    ready: app => app.waitForSelector('#f_origin'),
  });
  try {
    const flight = url => url.pathname === '/api/travel/flights';
    const oldFlight = await hold(page, flight, {
      json: { source: 'handoff', items: [], deepLink: 'https://www.google.com/travel/flights?q=TPA+DCA' },
    });
    await frame.getByLabel('From airport code').fill('TPA');
    await frame.getByLabel('To airport code').fill('DCA');
    await frame.getByRole('button', { name: 'Search flights' }).click();
    await oldFlight.called;
    await frame.getByRole('tab', { name: 'Hotels' }).click();
    await submitHotel(frame, 'Washington');
    await assertHotel(frame, 'Washington');
    await finish(page, frame, flight, oldFlight.release);
    await assertHotel(frame, 'Washington');

    const boston = url => url.pathname === '/api/travel/hotels' && url.searchParams.get('city') === 'Boston';
    const oldHotel = await hold(page, boston, { status: 503, json: { error: 'unavailable' } });
    await submitHotel(frame, 'Boston');
    await oldHotel.called;
    await submitHotel(frame, 'Chicago');
    await assertHotel(frame, 'Chicago');
    await finish(page, frame, boston, oldHotel.release);
    await assertHotel(frame, 'Chicago');
    assert.deepEqual(writes, []);
  } finally {
    await context.close();
  }
});

test('412x915: trip tabs, flight form fields, Search flights and Stop watching meet 44px phone touch targets', { timeout: 60000 }, async () => {
  const reads = {
    ...READS,
    '/api/travel/watches': {
      items: [{
        watch_id: 'w-touch-1',
        kind: 'flight',
        status: 'active',
        last_price: 212,
        query: { origin: 'TPA', destination: 'DCA', departDate: '2026-12-20', cabin: 'economy' },
      }],
    },
  };
  const { context, frame, writes, errors } = await openInToday(browser, { width: 412, height: 915 }, {
    url: '/api/travel/app', files: { '/api/travel/app': PAGE }, reads, scripts: SCRIPTS,
    ready: (f) => f.waitForSelector('#watched button.ghost', { state: 'visible', timeout: 15000 }),
  });
  try {
    const selectors = [
      '.tab[data-kind="flight"]',
      '.tab[data-kind="hotel"]',
      '.tab[data-kind="car"]',
      '#f_origin',
      '#f_dest',
      '#f_depart',
      '#f_return',
      '#f_cabin',
      '#searchForm button[type="submit"]',
      '#watched button.ghost',
    ];
    for (const sel of selectors) {
      const box = await frame.locator(sel).boundingBox();
      assert.ok(box && box.height >= 44, `phone ${sel} height >= 44px (got ${box ? Math.round(box.height) : 'null'})`);
    }
    const fit = await sideways(frame);
    assert.ok(fit.scrollWidth <= fit.clientWidth, `no horizontal overflow (${fit.offenders.join(', ')})`);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
