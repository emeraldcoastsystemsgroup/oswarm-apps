/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.34, CATALOG-CAREER-WORKER-CONFIG-DOWNLOAD-005 and CATALOG-CAREER-REPAIR-BRIEF-DOWNLOAD-004 over the real compiled routes, no browser. The worker's private configuration is kept only in its exact shape for this installation, answered to its owner only from a link that names no secret, never cached, for three minutes and never after the page handed it over, when the credential leaves the store and only the registration's id stays for the next press to remove; a registration the page removed is forgotten; no refusal or failure carries the credential. One open repair brief is answered as its Markdown file to a Career administrator, and refused to a member.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { createRouter, loadCompiledModules } from './helpers/career-route-harness.mjs';
import { buildCorpus, loadRoutes } from './helpers/career-maintenance-corpus.mjs';

const require = createRequire(import.meta.url);
const worker = require('../lib/career-worker-setup.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-worker-setup-'));
process.env.JOBHUNTER_STORE_ROOT = root;
const { modules } = loadCompiledModules({ downloads: 'routes/career-download-routes.js', store: 'routes/career-user-store.js' });
const router = createRouter();
modules.downloads.registerCareerDownloadRoutes(router);
after(() => fs.rmSync(root, { recursive: true, force: true }));

const ORIGIN = 'https://swarm.example.test', TOKEN = 'dev_' + 'k'.repeat(40);
const config = (over = {}) => ({ version: 1, kernelUrl: ORIGIN, nodeId: 'node-a1', deviceToken: TOKEN, botId: 'cb000000-0000-0000-0000-000000000004',
  owner: 'owner-1', tenant: 'tenant-1', ...over });

async function call(sub, method, pathname, body) {
  const found = router.find(method, pathname);
  assert.ok(found, `${method} ${pathname} is registered`);
  const out = { status: 200, headers: {}, body: null };
  const res = { status(c) { out.status = c; return res; }, setHeader(n, v) { out.headers[n.toLowerCase()] = v; return res; },
    json(v) { out.body = v; return res; }, send(v) { out.body = v; return res; } };
  await found.handler({ oidc: { user: { sub } }, body: body || {}, query: {}, params: found.params, headers: { origin: ORIGIN } }, res);
  return out;
}

test('the configuration is answered to its owner only, from a link with no secret, never cached, and the credential leaves on hand-over', async () => {
  assert.deepEqual((await call('avery', 'GET', '/worker-setup')).body, { pending: null });
  const kept = await call('avery', 'POST', '/worker-setup', { config: config() });
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  assert.deepEqual(kept.body, { ok: true, nodeId: 'node-a1', url: '/api/career-hunter/worker-setup/config' }, 'the link names no secret');
  assert.ok(!JSON.stringify(kept.body).includes(TOKEN));
  const file = await call('avery', 'GET', '/worker-setup/config');
  assert.equal(file.status, 200);
  assert.equal(file.headers['content-disposition'], 'attachment; filename="career-browser-worker.json"');
  assert.equal(file.headers['cache-control'], 'private, no-store');
  assert.deepEqual(JSON.parse(file.body.toString('utf8')), config(), 'exactly the configuration the installer reads');
  assert.equal((await call('blake', 'GET', '/worker-setup/config')).status, 404, 'another person never reads it');
  const pending = (await call('avery', 'GET', '/worker-setup')).body.pending;
  assert.deepEqual([pending.nodeId, pending.handed], ['node-a1', false]);
  assert.ok(!JSON.stringify(pending).includes(TOKEN), 'the pending registration never carries the credential');
  assert.equal((await call('avery', 'POST', '/worker-setup/handed')).body.ok, true);
  assert.equal((await call('avery', 'GET', '/worker-setup/config')).status, 404, 'not after the hand-over');
  const stored = fs.readFileSync(path.join(modules.store.userPaths('avery').userDir, worker.FILE), 'utf8');
  assert.ok(!stored.includes(TOKEN), 'the credential left the store');
  assert.equal((await call('avery', 'GET', '/worker-setup')).body.pending.nodeId, 'node-a1', 'the registration stays known, for the next press to remove');
  await call('avery', 'POST', '/worker-setup/forget', { nodeId: 'node-a1' });
  assert.deepEqual((await call('avery', 'GET', '/worker-setup')).body, { pending: null });
});

test('only the exact configuration for this installation is kept, and no refusal carries the credential', async () => {
  for (const [bad, why] of [
    [config({ kernelUrl: 'https://elsewhere.example' }), /another installation/],
    [{ ...config(), extra: 'x' }, /fields it should not/],
    [config({ version: 2 }), /not version 1/],
    [config({ deviceToken: 'short' }), /no valid credential/],
    [config({ nodeId: '../x' }), /nodeId is not valid/],
  ]) {
    const refused = await call('casey', 'POST', '/worker-setup', { config: bad });
    assert.equal(refused.status, 400);
    assert.match(refused.body.error, why);
    assert.ok(!JSON.stringify(refused.body).includes(TOKEN));
  }
});

test('the configuration answers for three minutes only', () => {
  const dir = fs.mkdtempSync(path.join(root, 'clock-')), now = Date.now();
  worker.keep(fs, dir, config(), ORIGIN, now);
  assert.ok(worker.config(fs, dir, now + worker.ANSWERS_MS - 1000));
  assert.equal(worker.config(fs, dir, now + worker.ANSWERS_MS), null);
});

let corpus;
before(() => { corpus = buildCorpus(); });
after(() => corpus?.close());

test('one open repair brief is answered as its Markdown file to an administrator, and refused to a member', async () => {
  const { registered, call: list } = loadRoutes(corpus);
  const brief = (await list('/companies-admin/list')).body.sourceMaintenance.briefs[0];
  assert.ok(brief?.brief, 'the corpus holds an open brief');
  const [guard, handler] = registered.get('/companies-admin/briefs/:id/download');
  const ask = (sub, id) => new Promise((resolve) => {
    const out = { status: 200, headers: {}, passed: false };
    const res = { setHeader(n, v) { out.headers[n.toLowerCase()] = v; }, status(c) { out.status = c; return res; },
      json(v) { out.body = v; resolve(out); }, send(v) { out.body = v; resolve(out); } };
    guard({ sub, params: { id: String(id) }, query: {}, accepts: () => 'json' }, res, () => { out.passed = true; handler({ sub, params: { id: String(id) }, query: {} }, res); });
  });
  process.env.CAREER_HUNTER_ADMIN_SUBS = 'fixture-admin';
  try {
    const got = await ask('fixture-admin', brief.id);
    assert.equal(got.status, 200);
    assert.equal(got.headers['content-type'], 'application/octet-stream');
    assert.match(got.headers['content-disposition'], /^attachment; filename="brief-[A-Za-z0-9_-]+-[A-Za-z0-9_-]+\.md"$/);
    assert.equal(got.body.toString('utf8'), brief.brief, 'exactly the saved brief');
    const member = await ask('ordinary-member', brief.id);
    assert.deepEqual([member.status, member.passed], [403, false]);
    assert.equal((await ask('fixture-admin', 999999)).status, 404);
  } finally { delete process.env.CAREER_HUNTER_ADMIN_SUBS; }
});
