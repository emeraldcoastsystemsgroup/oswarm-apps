import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const require = createRequire(import.meta.url);
const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const smsModel = require(join(pkgDir, 'routes', 'marketing-sms-model.js'));
const audModel = require(join(pkgDir, 'routes', 'marketing-audience-model.js'));

const CONTACT_A = '11111111-1111-4111-8111-111111111111';
const PHONE_A = '+14155550199';
const PHONE_HASH_A = audModel.hashAddress(PHONE_A);
const WEBHOOK_URL = 'https://alerts.example.test/api/marketing/audience/sms/inbound';
const TEST_TOKEN = 'test-webhook-signing-token-0123456789';

function makeRouter() {
  const routes = [];
  const add = (method) => (routePath, ...handlers) => {
    routes.push({ method, path: routePath, handler: handlers[handlers.length - 1] });
  };
  return { routes, get: add('GET'), post: add('POST'), put: add('PUT'), patch: add('PATCH'), delete: add('DELETE') };
}

function loadCompiledModule(relPath) {
  const full = join(pkgDir, relPath);
  const src = readFileSync(full, 'utf8');
  const mod = { exports: {} };
  const stubs = {
    express: { Router: () => makeRouter() },
    '@/shared/logger': { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
    '@/shared/services/database': {
      runRuntimeSchemaBootstrap: async () => {},
      buildOwnerRlsPolicyStatements: () => [],
    },
    '@/app/connectors/runtime': { loadConnectorSpec: () => null },
    '@/app/routes/connectors-routes': { getValidAccessToken: async () => null },
    '@/app/routes/connector-tenancy': { resolveConnectionRow: async () => null },
  };
  const cache = new Map();
  const reqStub = (id) => {
    if (id in stubs) return stubs[id];
    if (id.startsWith('./')) {
      const target = join(dirname(full), id.endsWith('.js') ? id : `${id}.js`);
      if (!cache.has(target)) cache.set(target, loadCompiledModule(target.slice(pkgDir.length + 1)));
      return cache.get(target);
    }
    return require(id);
  };
  new Function('require', 'module', 'exports', '__filename', '__dirname', src)(
    reqStub, mod, mod.exports, full, dirname(full),
  );
  return mod.exports;
}

function makeRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (obj) => { res.body = obj; return res; };
  return res;
}

function createFakeInboundPool() {
  const contacts = [{ contact_id: CONTACT_A, owner_sub: 'owner-a', phone_e164: PHONE_A, phone_hash: PHONE_HASH_A }];
  const suppressions = [];
  const consents = [{ owner_sub: 'owner-a', contact_id: CONTACT_A, channel: 'sms', status: 'confirmed', evidence: {} }];
  const queue = [{ sms_id: 'q-1', owner_sub: 'owner-a', contact_id: CONTACT_A, status: 'held_quiet_hours', gate_reason: 'quiet_hours_hold' }];
  const inboundEvents = [];

  const query = async (sql, params = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.includes('FROM oshal_marketing_contacts WHERE owner_sub = $1 AND phone_hash = $2')) {
      return { rows: contacts.filter((c) => c.owner_sub === params[0] && c.phone_hash === params[1]) };
    }
    if (q.includes('FROM oshal_marketing_contacts WHERE contact_id = $1 AND owner_sub = $2')) {
      return { rows: contacts.filter((c) => c.contact_id === params[0] && c.owner_sub === params[1]) };
    }
    if (q.startsWith('INSERT INTO oshal_marketing_suppressions')) {
      if (!suppressions.some((s) => s.owner_sub === params[0] && s.address_hash === params[1])) {
        suppressions.push({ owner_sub: params[0], channel: 'sms', address_hash: params[1] });
      }
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith('DELETE FROM oshal_marketing_suppressions')) {
      const before = suppressions.length;
      for (let i = suppressions.length - 1; i >= 0; i -= 1) {
        if (suppressions[i].owner_sub === params[0] && suppressions[i].address_hash === params[1]) suppressions.splice(i, 1);
      }
      return { rows: [], rowCount: before - suppressions.length };
    }
    return queryConsentQueueAndEvents({ consents, queue, inboundEvents }, q, params);
  };
  return { query, suppressions, consents, queue, inboundEvents };
}

function queryConsentQueueAndEvents(store, q, params) {
  if (q.startsWith('UPDATE oshal_marketing_consents')) {
    let n = 0;
    for (const c of store.consents) {
      if (c.owner_sub === params[0] && c.contact_id === params[1] && c.status !== 'revoked') { c.status = 'revoked'; n += 1; }
    }
    return { rows: [], rowCount: n };
  }
  if (q.startsWith('INSERT INTO oshal_marketing_consents')) {
    store.consents.push({ owner_sub: params[0], contact_id: params[1], channel: 'sms', status: 'confirmed', evidence: JSON.parse(params[2]) });
    return { rows: [], rowCount: 1 };
  }
  if (q.startsWith('UPDATE oshal_marketing_sms_queue')) {
    let n = 0;
    for (const item of store.queue) {
      if (item.owner_sub === params[0] && item.contact_id === params[1] && item.status === 'held_quiet_hours') { item.status = 'cancelled'; n += 1; }
    }
    return { rows: [], rowCount: n };
  }
  if (q.startsWith('INSERT INTO oshal_marketing_sms_inbound_events')) {
    const row = {
      event_id: randomUUID(), owner_sub: params[0], phone_hash: params[1], keyword: params[2],
      action: params[3], signature_verified: params[4], suppressed: params[5],
      revoked_consents: params[6], cancelled_queue_items: params[7], reply_text: params[8],
      created_at: new Date().toISOString(),
    };
    store.inboundEvents.unshift(row);
    return { rows: [row], rowCount: 1 };
  }
  if (q.includes('FROM oshal_marketing_sms_inbound_events')) {
    return { rows: store.inboundEvents.filter((e) => e.owner_sub === params[0]) };
  }
  return { rows: [], rowCount: 0 };
}

test('pure model: Twilio X-Twilio-Signature HMAC-SHA1 verification fails closed and TwiML escapes XML safely', () => {
  const params = { From: PHONE_A, Body: 'STOP' };
  const sig = smsModel.computeTwilioSignature(TEST_TOKEN, WEBHOOK_URL, params);
  assert.equal(smsModel.verifyTwilioSignature({ authToken: TEST_TOKEN, signature: sig, webhookUrl: WEBHOOK_URL, params }).ok, true);
  assert.equal(smsModel.verifyTwilioSignature({ authToken: TEST_TOKEN, signature: 'forged-sig', webhookUrl: WEBHOOK_URL, params }).ok, false);
  assert.equal(smsModel.verifyTwilioSignature({ authToken: TEST_TOKEN, signature: sig, webhookUrl: 'https://other.example.test/hook', params }).ok, false);
  assert.equal(smsModel.verifyTwilioSignature({ authToken: TEST_TOKEN, signature: sig, webhookUrl: WEBHOOK_URL, params: { From: PHONE_A, Body: 'START' } }).ok, false);
  assert.equal(smsModel.verifyTwilioSignature({ authToken: '', signature: sig, webhookUrl: WEBHOOK_URL, params }).reason, 'missing_auth_token');

  const startRes = smsModel.classifyInboundSmsKeyword('unstop!', 'Acme Alerts');
  assert.equal(startRes.action, 'start');
  assert.equal(startRes.keyword, 'UNSTOP');
  assert.equal(startRes.resubscribe, true);
  assert.match(startRes.replyText, /re-subscribed/);

  const xml = smsModel.buildTwimlReply('Tom & Jerry <Alert> "OK"');
  assert.equal(xml, '<?xml version="1.0" encoding="UTF-8"?><Response><Message>Tom &amp; Jerry &lt;Alert&gt; &quot;OK&quot;</Message></Response>');
  assert.equal(smsModel.buildTwimlReply(null), '<?xml version="1.0" encoding="UTF-8"?><Response/>');
});

test('compiled inbound SMS routes: forged signature refused 401 with zero writes; signed STOP/HELP/START update compliance & audit log', async () => {
  const sms = loadCompiledModule('routes/marketing-sms.js');
  const pool = createFakeInboundPool();
  const ctx = { pool };

  const forgedRes = makeRes();
  await sms.processInboundSmsWebhook(ctx, 'owner-a', {
    headers: { 'x-twilio-signature': 'not-valid' },
    body: { From: PHONE_A, Body: 'STOP', webhookUrl: WEBHOOK_URL, authToken: TEST_TOKEN },
  }, forgedRes);
  assert.equal(forgedRes.statusCode, 401);
  assert.equal(forgedRes.body.error, 'invalid_twilio_signature');
  assert.equal(pool.suppressions.length, 0, 'forged webhook writes zero suppressions');
  assert.equal(pool.inboundEvents.length, 0, 'forged webhook writes zero audit rows');

  const stopParams = { From: PHONE_A, Body: 'STOP' };
  const stopSig = smsModel.computeTwilioSignature(TEST_TOKEN, WEBHOOK_URL, stopParams);
  const stopRes = makeRes();
  await sms.processInboundSmsWebhook(ctx, 'owner-a', {
    headers: { 'x-twilio-signature': stopSig },
    body: { ...stopParams, webhookUrl: WEBHOOK_URL, authToken: TEST_TOKEN },
  }, stopRes);
  assert.equal(stopRes.statusCode, 200);
  assert.equal(stopRes.body.signatureVerified, true);
  assert.equal(stopRes.body.suppressed, true);
  assert.equal(stopRes.body.revokedConsents, 1);
  assert.equal(stopRes.body.cancelledQueueItems, 1);
  assert.match(stopRes.body.twiml, /<Response><Message>.*unsubscribed.*<\/Message><\/Response>/);

  const helpParams = { From: PHONE_A, Body: 'help' };
  const helpSig = smsModel.computeTwilioSignature(TEST_TOKEN, WEBHOOK_URL, helpParams);
  const helpRes = makeRes();
  await sms.processInboundSmsWebhook(ctx, 'owner-a', {
    headers: { 'x-twilio-signature': helpSig },
    body: { ...helpParams, webhookUrl: WEBHOOK_URL, authToken: TEST_TOKEN },
  }, helpRes);
  assert.equal(helpRes.statusCode, 200);
  assert.equal(helpRes.body.action, 'help');
  assert.equal(pool.suppressions.length, 1, 'HELP keeps prior suppression state untouched');

  const startParams = { From: PHONE_A, Body: 'START' };
  const startSig = smsModel.computeTwilioSignature(TEST_TOKEN, WEBHOOK_URL, startParams);
  const startRes = makeRes();
  await sms.processInboundSmsWebhook(ctx, 'owner-a', {
    headers: { 'x-twilio-signature': startSig },
    body: { ...startParams, webhookUrl: WEBHOOK_URL, authToken: TEST_TOKEN },
  }, startRes);
  assert.equal(startRes.statusCode, 200);
  assert.equal(startRes.body.action, 'start');
  assert.equal(startRes.body.resubscribed, true);
  assert.equal(startRes.body.clearedSuppressions, 1);
  assert.equal(startRes.body.resubscribedContacts, 1);
  assert.equal(pool.suppressions.length, 0, 'START cleared SMS suppression cleanly');

  const listA = makeRes();
  await sms.listInboundSmsEvents(ctx, 'owner-a', {}, listA);
  assert.equal(listA.body.total, 3);
  assert.deepEqual(listA.body.counts, { stop: 1, help: 1, start: 1, none: 0 });

  const listB = makeRes();
  await sms.listInboundSmsEvents(ctx, 'owner-b', {}, listB);
  assert.equal(listB.body.total, 0, 'foreign owner sees zero inbound SMS events');
});
