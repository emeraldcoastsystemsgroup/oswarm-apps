/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com     | NAV-02: on a phone Today's own page navigation (.sb-topnav, eight links) is one row of 60px or less. The shipped page wrapped it onto three rows, 146px tall, at 412x915 and 360x800 (two rows, 95px, at 720x900). The shipped tools/switchboard-today.html runs in Chromium with touch at 412x915, 360x800 and 720x900: one row, no sideways page scroll, every link 44px tall, the current page scrolled into view on load (also when it is the last link), Tab and Shift+Tab keep each focused link inside the strip, a touch swipe (real touch events) scrolls the strip to its end and not the page, every link can be brought into the strip and touched, and a tap opens its page. At 1440x900 the wrapping row is unchanged.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = path.join(__dirname, '..', 'tools', 'switchboard-today.html');
const ORIGIN = 'http://switchboard-nav.test';
const LABELS = ['All apps', 'Today', 'Inbox', 'Threads', 'Calendar', 'Compose', 'Streams', 'Workspaces'];
// A synthetic connected board: one made-up line, so the page draws its live state and not the sample board.
const FEED = { connected: true, firstName: 'Sam', counts: { needsReply: 1, timeSensitive: 0, meetings: 0, handled: 2 },
  items: [{ group: 'now', source: 'gmail', kind: 'mail', person: 'Fixture Person', subject: 'Fixture subject', snippet: 'A synthetic test line.', ts: new Date().toISOString(), hot: true }] };

/** @description Load Playwright from the store's pinned toolchain, the way the other store browser guards do.
 * @returns {object} The playwright module. */
function playwright() {
  const roots = [process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'), process.env.STORE_CI_TOOLCHAIN,
    path.resolve(__dirname, '../../scripts/toolchain/node_modules')].filter(Boolean);
  for (const root of roots) if (fs.existsSync(path.join(root, 'playwright'))) return require(path.join(root, 'playwright'));
  throw new Error(`BLOCKED: playwright not found (npm ci --prefix scripts/toolchain). Tried ${roots.join(', ')}`);
}

/** @description The shipped page, or a copy whose current page is the last link (Workspaces), to prove the strip
 * scrolls a current page that starts past the screen edge into view. @param {boolean} lastCurrent Move the mark.
 * @returns {string} HTML. */
function pageHtml(lastCurrent) {
  const html = fs.readFileSync(PAGE, 'utf8');
  if (!lastCurrent) return html;
  const today = '<a class="sb-navlink on" href="/api/switchboard/today" aria-current="page">Today</a>';
  const spaces = '<a class="sb-navlink" href="/api/switchboard/organize">Workspaces</a>';
  assert.ok(html.includes(today) && html.includes(spaces), 'the Today and Workspaces links are in the shipped markup');
  return html.replace(today, '<a class="sb-navlink" href="/api/switchboard/today">Today</a>')
    .replace(spaces, '<a class="sb-navlink on" href="/api/switchboard/organize" aria-current="page">Workspaces</a>');
}

/** @description Answer the page's requests from the shipped file and synthetic reads only: the kernel's shared theme
 * files are empty stand-ins (they colour the page and do not lay out the navigation), a link opens a stand-in page.
 * @param {object} route Playwright route. @param {boolean} lastCurrent Serve the moved-mark copy. @returns {Promise<void>} Done. */
function answer(route, lastCurrent) {
  const url = new URL(route.request().url());
  if (url.pathname === '/api/switchboard/today') return route.fulfill({ contentType: 'text/html', body: pageHtml(lastCurrent) });
  if (url.pathname.startsWith('/shared/ui/')) return route.fulfill({ contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: '' });
  if (url.pathname === '/api/switchboard/feed') return route.fulfill({ contentType: 'application/json', body: JSON.stringify(FEED) });
  if (url.pathname === '/api/switchboard/workspaces') return route.fulfill({ contentType: 'application/json', body: '{"workspaces":[]}' });
  if (route.request().resourceType() === 'document') return route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${url.pathname}</title>` });
  return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not in the fixture"}' });
}

/** @description Open Today on its own (not framed, so the page draws its navigation) at a viewport.
 * @param {object} browser Chromium. @param {object} viewport Size. @param {boolean} phone Touch device.
 * @param {boolean} [lastCurrent] Serve the copy whose current page is Workspaces. @returns {Promise<object>} Page. */
async function open(browser, viewport, phone, lastCurrent = false) {
  const context = await browser.newContext({ viewport, hasTouch: phone, isMobile: phone });
  const page = await context.newPage();
  await page.route(`${ORIGIN}/**`, (route) => answer(route, lastCurrent));
  await page.goto(`${ORIGIN}/api/switchboard/today`);
  await page.locator('#sbTopnav:not([hidden]) .sb-navlink').first().waitFor();
  await page.locator('.tiles .tile .v').first().waitFor();
  return page;
}

/** @description Geometry of the navigation. @param {object} page Page. @returns {Promise<object>} Measures. */
function measure(page) {
  return page.evaluate(() => {
    const nav = document.getElementById('sbTopnav'), box = nav.getBoundingClientRect(), links = [...nav.querySelectorAll('a')];
    const shown = (el) => { const r = el.getBoundingClientRect(); return r.left >= box.left - 1 && r.right <= box.right + 1 && r.right <= innerWidth + 1; };
    return {
      height: Math.round(box.height), rows: new Set(links.map((a) => Math.round(a.getBoundingClientRect().top))).size,
      pageScroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth,
      labels: links.map((a) => a.textContent.trim()), shortest: Math.min(...links.map((a) => a.getBoundingClientRect().height)),
      current: nav.querySelector('[aria-current="page"]').textContent.trim(), currentShown: shown(nav.querySelector('[aria-current="page"]')),
      window: [scrollX, scrollY],
    };
  });
}

/** @description Press a key and report the focused link and whether it is shown inside the strip and on screen.
 * @param {object} page Page. @param {string} key Tab or Shift+Tab. @returns {Promise<string>} The label, or why not. */
async function step(page, key) {
  await page.keyboard.press(key);
  // Let any focus scrolling settle for two frames before measuring.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  return page.evaluate(() => {
    const el = document.activeElement, nav = el && el.closest('#sbTopnav');
    if (!nav) return `outside:${el ? el.tagName : 'none'}`;
    const a = el.getBoundingClientRect(), s = nav.getBoundingClientRect();
    return a.left >= s.left - 1 && a.right <= s.right + 1 && a.left >= 0 && a.right <= innerWidth + 1 ? el.textContent.trim() : `hidden:${el.textContent.trim()}`;
  });
}

/** @description Tab forward through every link from the top of the page, then Shift+Tab back to the first.
 * @param {object} page Page. @returns {Promise<string[][]>} Forward labels and backward labels. */
async function tabThrough(page) {
  await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  const forward = [], back = [];
  for (let i = 0; i < LABELS.length; i++) forward.push(await step(page, 'Tab'));
  for (let i = 1; i < LABELS.length; i++) back.push(await step(page, 'Shift+Tab'));
  return [forward, back];
}

/** @description Swipe the strip right to left with real touch input, as a person does, up to three times until its end:
 * each swipe is a touch start at 90% of the strip, 20 moves to 10% and a touch end, sent to the browser as touch events
 * (headless Chromium ignores a synthesized touch scroll gesture). @param {object} page Page.
 * @returns {Promise<object>} The strip's scroll offset and the window's scroll after the swipes. */
async function swipe(page) {
  const box = await page.locator('#sbTopnav').boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const from = box.x + box.width * 0.9, span = box.width * 0.8, y = Math.round(box.y + box.height / 2);
  const read = () => page.evaluate(() => { const nav = document.getElementById('sbTopnav');
    return { scrolled: nav.scrollLeft, end: nav.scrollWidth - nav.clientWidth - nav.scrollLeft, window: [scrollX, scrollY] }; });
  for (let n = 0; n < 3 && (await read()).end > 1; n++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(from), y }] });
    for (let i = 1; i <= 20; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(from - (span * i) / 20), y }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.evaluate(() => new Promise((done) => setTimeout(() => requestAnimationFrame(done), 300)));
  }
  return read();
}

/** @description Bring each link into the strip the way a swipe does and confirm a touch at its centre lands on it.
 * @param {object} page Page. @returns {Promise<string[]>} Labels whose centre hit-tests to themselves on screen. */
function touchReach(page) {
  return page.evaluate(() => {
    const nav = document.getElementById('sbTopnav');
    return [...nav.querySelectorAll('a')].filter((a) => {
      nav.scrollLeft += a.getBoundingClientRect().left - nav.getBoundingClientRect().left;
      const r = a.getBoundingClientRect(), x = r.left + Math.min(r.width / 2, 20), y = r.top + r.height / 2;
      return r.height >= 44 && x > 0 && x < innerWidth && document.elementFromPoint(x, y)?.closest('a') === a;
    }).map((a) => a.textContent.trim());
  });
}

let browser;
test.before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

for (const viewport of [{ width: 412, height: 915 }, { width: 360, height: 800 }, { width: 720, height: 900 }]) {
  test(`at ${viewport.width}x${viewport.height} Today's navigation is one row and every link is reachable`, { timeout: 60000 }, async () => {
    const page = await open(browser, viewport, true);
    try {
      const geometry = await measure(page);
      console.log(`MEASURE ${viewport.width}x${viewport.height} ${JSON.stringify(geometry)}`);
      assert.deepEqual(geometry.labels, LABELS, 'the eight Switchboard links, All apps first');
      assert.ok(geometry.height <= 60 && geometry.rows === 1, `the navigation is ${geometry.height}px tall on ${geometry.rows} rows`);
      assert.ok(geometry.pageScroll <= 0, `the page scrolls sideways by ${geometry.pageScroll}px`);
      assert.ok(geometry.shortest >= 44, `a link is ${geometry.shortest}px tall, under the 44px touch target`);
      assert.ok(geometry.current === 'Today' && geometry.currentShown, 'the current page (Today) is shown in the strip');
      assert.deepEqual(await tabThrough(page), [LABELS, [...LABELS].reverse().slice(1)], 'Tab and Shift+Tab reach every link shown inside the strip');
      await page.evaluate(() => { document.activeElement.blur(); document.getElementById('sbTopnav').scrollLeft = 0; });
      const swiped = await swipe(page);
      assert.ok(swiped.scrolled > 0 && swiped.end <= 1, `a swipe scrolls the strip to its end (${JSON.stringify(swiped)})`);
      assert.deepEqual(swiped.window, [0, 0], 'the swipe does not scroll the page');
      assert.deepEqual(await touchReach(page), LABELS, 'every link can be brought into the strip and touched');
      const target = await page.locator('#sbTopnav a', { hasText: 'Workspaces' }).boundingBox();
      await Promise.all([page.waitForURL(/\/api\/switchboard\/organize$/), page.touchscreen.tap(target.x + 10, target.y + target.height / 2)]);
    } finally {
      await page.context().close();
    }
  });

  test(`at ${viewport.width}x${viewport.height} a current page past the screen edge is scrolled into view on load`, { timeout: 60000 }, async () => {
    const page = await open(browser, viewport, true, true);
    try {
      const geometry = await measure(page);
      assert.ok(geometry.height <= 60 && geometry.rows === 1, `the navigation is ${geometry.height}px tall on ${geometry.rows} rows`);
      assert.ok(geometry.current === 'Workspaces' && geometry.currentShown, `the current page (${geometry.current}) is scrolled into the strip`);
      assert.deepEqual(geometry.window, [0, 0], 'bringing it into view does not scroll the page');
      assert.ok(geometry.pageScroll <= 0, `the page scrolls sideways by ${geometry.pageScroll}px`);
    } finally {
      await page.context().close();
    }
  });
}

test('on a desktop Today keeps its wrapping navigation row unchanged', { timeout: 60000 }, async () => {
  const page = await open(browser, { width: 1440, height: 900 }, false);
  try {
    const layout = await page.evaluate(() => {
      const nav = document.getElementById('sbTopnav'), s = getComputedStyle(nav), link = getComputedStyle(nav.querySelector('a'));
      return { wrap: s.flexWrap, overflow: s.overflowX, margin: s.margin, padding: s.padding, gap: s.columnGap, height: Math.round(nav.getBoundingClientRect().height),
        rows: new Set([...nav.querySelectorAll('a')].map((a) => Math.round(a.getBoundingClientRect().top))).size, scrollLeft: nav.scrollLeft,
        link: [link.minHeight, link.padding, link.whiteSpace, link.flexShrink] };
    });
    assert.deepEqual(layout, { wrap: 'wrap', overflow: 'visible', margin: '0px 0px 18px', padding: '0px', gap: '7px', height: 44, rows: 1, scrollLeft: 0,
      link: ['44px', '8px 14px', 'normal', '1'] }, 'desktop navigation styles are unchanged');
  } finally {
    await page.context().close();
  }
});
