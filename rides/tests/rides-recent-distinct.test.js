'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

const BEACH = { pickup: 'Pensacola Beach, FL', dropoff: 'Pensacola International Airport, Pensacola, FL' };
const TRIPS = [
  { ...BEACH, deep_link: 'https://m.uber.com/newest' }, { ...BEACH }, { pickup: 'Pensacola Beach, FL ', dropoff: 'pensacola international airport,  Pensacola, FL' },
  { pickup: 'Home', dropoff: 'Downtown Library' }, { ...BEACH },
];

async function serve() {
  const app = express();
  app.get('/api/rides/app', (_req, res) => res.sendFile(path.join(PKG, 'tools', 'rides-app.html')));
  app.get('/api/rides/history', (_req, res) => res.json({ trips: TRIPS }));
  app.use('/api/rides', (_req, res) => res.json({}));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.use((_req, res) => res.status(404).type('text').send(''));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('Recent trips lists each trip once, newest copy first', async (t) => {
  const { server, base } = await serve();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });
  const page = await (await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true })).newPage();
  await page.goto(`${base}/api/rides/app`);
  await page.locator('#recentTrips .suggestion').first().waitFor();
  const recent = await page.locator('#recentTrips .suggestion strong').allTextContents();
  assert.deepEqual(recent, [BEACH.dropoff, 'Downtown Library']);
  // 1.5.6 (UX audit 2026-11-06): with nothing typed the Search list repeats no recent trip (Pensacola Beach was in both)
  // and holds three places plus More places; typing finds the recent destination there, once.
  const suggested = await page.locator('#suggestions .suggestion strong').allTextContents();
  assert.equal(suggested.filter((label) => label.toLowerCase().startsWith('pensacola international')).length, 0, suggested.join(' | '));
  assert.equal(suggested.length, 3, suggested.join(' | '));
  await page.locator('#morePlaces').click();
  assert.equal((await page.locator('#suggestions .suggestion').count()) > 3, true, 'More places shows the rest');
  await page.locator('#dropoff').fill('pensacola');
  const typed = await page.locator('#suggestions .suggestion strong').allTextContents();
  assert.equal(typed.filter((label) => label.toLowerCase().startsWith('pensacola international')).length, 1, typed.join(' | '));
});
