/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Check the guest helper against the observed frame and study selectors.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { exitCode, officeSample, seededStudy } from './trial-guest-first-views.mjs';

const toolchain = resolve(process.env.STORE_CI_TOOLCHAIN ?? join(import.meta.dirname, 'toolchain'));
const { chromium } = createRequire(join(toolchain, 'package.json'))('playwright');

async function withPage(work) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await work(page);
  } finally {
    await browser.close();
  }
}

test('Word sample locator stays inside the already-resolved Office editor frame', async () => {
  await withPage(async page => {
    await page.setContent(`
      <iframe id="chat" srcdoc="&lt;button&gt;Science fair plan Word&lt;/button&gt;"></iframe>
      <iframe id="office" srcdoc="&lt;button&gt;Science fair plan Word · Dec 1&lt;/button&gt;"></iframe>`);
    const frame = await (await page.locator('#office').elementHandle()).contentFrame();
    assert.equal(await officeSample(frame).count(), 1);
    assert.match(await officeSample(frame).innerText(), /Dec 1$/);
  });
});

test('Little Monsters proves the actual gallery heading and the seeded deck’s Study button', async () => {
  await withPage(async page => {
    await page.setContent(`
      <a>Flashcards</a><h1>Cards that stick.</h1><h2>Your sets</h2>
      <article class="set-card"><h3>Other</h3><div>3 cards</div><button>▶ Study</button></article>
      <article class="set-card"><h3>Cells</h3><div>3 cards</div><button>▶ Study</button></article>`);
    const { heading, control } = seededStudy(page.mainFrame());
    assert.equal(await heading.innerText(), 'Cards that stick.');
    assert.equal(await control.count(), 1);
    assert.match(await control.locator('xpath=ancestor::article').innerText(), /^Cells/);
  });
});

test('a capacity response is pending, while a missing application or failed outcome is red', () => {
  assert.equal(exitCode({ firstView: 'capacity' }), 2);
  assert.equal(exitCode({ firstView: 'application_unavailable' }), 1);
  assert.equal(exitCode({ firstView: 'opened' }), 1);
  assert.equal(exitCode({ firstView: 'opened', appCheck: 'passed' }), 0);
});
