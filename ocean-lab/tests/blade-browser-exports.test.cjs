/**
 * CHANGE LOG
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Verify the guarded attachment and refusal recovery in phone and desktop browsers.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Download the edited browser blade from the cockpit and compare all four formats with the standalone editor.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { sendBladeAttachment } = require('../routes/blade-attachment');

const tooling = process.env.STORE_CI_TOOLCHAIN || path.resolve(__dirname, '../../scripts/toolchain');
const tool = createRequire(path.join(tooling, 'package.json'));
const { chromium } = tool('playwright');
const express = tool('express');
const formats = [
  ['STL (binary)', 'oshal_blade_R160mm_B3.stl', '43fef2d66d42f922fd818e98acabf18d2de9e34665a19447ad4c3df3f6abee0f'],
  ['OBJ', 'oshal_blade_R160mm_B3.obj', '5df237df47bd5a003a32d35f4827733b4762df5867c830b18dc523913a19775e'],
  ['OpenSCAD', 'oshal_blade_R160mm_B3.scad', '0750dd4502a88f84969799f71c47e62bc7798cacc0e3ab459a8ce8a1fcdaab39'],
  ['DXF station drawing', 'oshal_blade_R160mm_B3-stations.dxf', 'a65356669b6289a3da1e560a628158c6ba27270ac7c13ec78fcf66ea578df2be'],
];
const attachment = '/api/ocean-lab/blade-studio/download';

async function setup(t) {
  const app = express();
  app.get('/cockpit', (_req, res) => res.type('html').send('<iframe title="Blade Studio" src="/blade-studio.html" style="width:100%;height:100vh;border:0" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads"></iframe>'));
  let allowed = true;
  const guard = (_req, res, next) => { if (allowed) next(); else res.sendStatus(403); };
  app.head(attachment + '/:filename', guard, sendBladeAttachment);
  app.get(attachment + '/:filename', guard, sendBladeAttachment);
  app.use(express.static(path.join(__dirname, '../tools')));
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  return { browser, origin: `http://127.0.0.1:${server.address().port}`, grant(value) { allowed = value; } };
}

async function selectBlade(surface, phone = false) {
  if (phone) await surface.getByRole('button', { name: 'Parameters', exact: true }).click();
  const radius = surface.getByRole('spinbutton', { name: 'Tip radius', exact: true });
  await radius.fill('160');
  await radius.press('Tab');
  if (phone) await surface.getByRole('button', { name: 'Parameters', exact: true }).click();
  await surface.getByText('Printed envelope of one blade: 37.8 × 20.1 × 120.0 mm', { exact: true }).waitFor();
}

async function prepare(surface, label) {
  const dialog = surface.getByRole('dialog', { name: 'Export the blade', exact: true });
  if (!await dialog.isVisible()) await surface.getByRole('button', { name: 'Export', exact: true }).click();
  await dialog.getByRole('radio', { name: label, exact: true }).check();
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  return dialog;
}

async function download(page, surface, name) {
  const link = surface.getByRole('link', { name: 'Download ' + name, exact: true });
  await link.waitFor();
  assert.ok((await link.getAttribute('href')).startsWith(attachment + '/' + name + '?'));
  const [response] = await Promise.all([page.waitForEvent('download', { timeout: 7000 }), link.click()]);
  assert.equal(response.suggestedFilename(), name);
  return readFile(await response.path());
}

test('MEDIA-OCEAN-BLADE-ATTACHMENTS-001 downloads the exact edited blade and recovers from a refusal', { timeout: 45000 }, async t => {
  const { browser, origin, grant } = await setup(t);
  const cockpit = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const standalone = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await cockpit.goto(origin + '/cockpit');
  await standalone.goto(origin + '/blade-studio.html');
  const embedded = cockpit.frameLocator('iframe');
  await selectBlade(embedded, true);
  await selectBlade(standalone);
  grant(false);
  const refused = await prepare(embedded, formats[0][0]);
  await refused.getByText('The blade file is unavailable. Try Export again.', { exact: true }).waitFor();
  assert.equal(await refused.getByRole('link', { name: /^Download / }).count(), 0);
  grant(true);
  for (const [label, name, digest] of formats) {
    await prepare(standalone, label);
    const expected = await download(standalone, standalone, name);
    assert.equal(createHash('sha256').update(expected).digest('hex'), digest);
    await prepare(embedded, label);
    assert.deepEqual(await download(cockpit, embedded, name), expected);
  }
  const url = await embedded.getByRole('link', { name: 'Download ' + formats[3][1], exact: true }).getAttribute('href');
  const head = await cockpit.request.head(origin + url);
  assert.equal(head.status(), 200);
  assert.equal((await head.body()).length, 0);
  assert.match(head.headers()['content-disposition'], /^attachment;/);
  assert.equal(head.headers()['cache-control'], 'private, no-store');
  assert.equal((await cockpit.request.get(origin + url.replace('tipRadiusM=0.16', 'tipRadiusM=99'))).status(), 400);
  assert.equal((await cockpit.request.get(origin + url.replace('R160mm', 'R161mm'))).status(), 404);
});
