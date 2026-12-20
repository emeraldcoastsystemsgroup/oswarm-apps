import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, '..');
const model = require(join(pkgDir, 'routes', 'marketing-email-events-model.js'));
const audModel = require(join(pkgDir, 'routes', 'marketing-audience-model.js'));

function loadCompiledEmailEvents() {
  const cache = new Map();
  const makeRouter = () => {
    const routes = [];
    const add = (method) => (p, ...h) => routes.push({ method, path: p, handler: h[h.length - 1] });
    return { routes, get: add('GET'), post: add('POST'), put: add('PUT'), patch: add('PATCH'), delete: add('DELETE') };
  };
  const stubs = {
    express: { Router: makeRouter },
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/shared/services/database': { runRuntimeSchemaBootstrap: async () => {}, buildOwnerRlsPolicyStatements: () => [] },
    '@/shared/security/explicit-write-confirmation': { hasExplicitWriteConfirmation: () => false, confirmationRequiredPayload: () => ({ error: 'confirmation_required' }) },
    '@/app/connectors/runtime': {},
    '@/app/security/auth-middleware': { getSessionUserSub: (req) => req?.oidc?.user?.sub || null },
  };
  const load = (rel) => {
    const full = join(pkgDir, rel);
    if (cache.has(full)) return cache.get(full);
    const mod = { exports: {} };
    cache.set(full, mod.exports);
    const src = fs.readFileSync(full, 'utf8');
    const req = (id) => {
      if (id in stubs) return stubs[id];
      if (id.startsWith('./')) {
        const t = join(dirname(full), id.endsWith('.js') ? id : `${id}.js`);
        return load(t.slice(pkgDir.length + 1));
      }
      return require(id);
    };
    new Function('require', 'module', 'exports', '__filename', '__dirname', src)(req, mod, mod.exports, full, dirname(full));
    cache.set(full, mod.exports);
    return mod.exports;
  };
  return { makeRouter, mod: load('routes/marketing-email-events.js') };
}

function makeFakePool() {
  const state = {
    writes: 0,
    deliveries: [{ delivery_id: '11111111-1111-4111-8111-111111111111', owner_sub: 'owner-a', provider_ref: 're_msg_1', status: 'queued', clicked_at: null, bounced_at: null, complained_at: null }],
    contacts: [{ contact_id: '22222222-2222-4222-8222-222222222222', owner_sub: 'owner-a', email_hash: audModel.hashAddress('alex@example.com'), status: 'active' }],
    consents: [{ consent_id: '33333333-3333-4333-8333-333333333333', owner_sub: 'owner-a', contact_id: '22222222-2222-4222-8222-222222222222', channel: 'email', status: 'confirmed' }],
    suppressions: [],
    events: [],
  };
  const pool = {
    state,
    async query(sql, params = []) {
      const s = String(sql);
      if (/^(INSERT|UPDATE|DELETE)/.test(s.trim())) state.writes += 1;
      if (/FROM oshal_marketing_email_events\s+WHERE owner_sub = \$1 AND provider_event_id = \$2/.test(s)) {
        return { rows: state.events.filter((e) => e.owner_sub === params[0] && e.provider_event_id === params[1]) };
      }
      if (/FROM oshal_marketing_email_events\s+WHERE owner_sub = \$1/.test(s)) {
        return { rows: state.events.filter((e) => e.owner_sub === params[0]) };
      }
      if (/FROM oshal_marketing_deliveries WHERE owner_sub = \$1 AND provider_ref = \$2/.test(s)) {
        return { rows: state.deliveries.filter((d) => d.owner_sub === params[0] && d.provider_ref === params[1]) };
      }
      if (/UPDATE oshal_marketing_deliveries SET clicked_at/.test(s)) {
        state.deliveries.filter((d) => d.owner_sub === params[0] && d.delivery_id === params[1]).forEach((d) => { d.clicked_at = params[2]; });
        return { rows: [] };
      }
      if (/UPDATE oshal_marketing_deliveries SET bounced_at/.test(s)) {
        state.deliveries.filter((d) => d.owner_sub === params[0] && d.delivery_id === params[1]).forEach((d) => { d.bounced_at = params[2]; });
        return { rows: [] };
      }
      if (/UPDATE oshal_marketing_deliveries SET complained_at/.test(s)) {
        state.deliveries.filter((d) => d.owner_sub === params[0] && d.delivery_id === params[1]).forEach((d) => { d.complained_at = params[2]; });
        return { rows: [] };
      }
      if (/UPDATE oshal_marketing_deliveries SET status = 'sent'/.test(s)) {
        state.deliveries.filter((d) => d.owner_sub === params[0] && d.delivery_id === params[1]).forEach((d) => { d.status = 'sent'; });
        return { rows: [] };
      }
      if (/INSERT INTO oshal_marketing_suppressions/.test(s)) {
        const rec = { suppression_id: `supp-${state.suppressions.length + 1}`, owner_sub: params[0], address_hash: params[1], reason: params[2] };
        state.suppressions.push(rec);
        return { rows: [rec] };
      }
      if (/FROM oshal_marketing_contacts WHERE owner_sub = \$1 AND email_hash = \$2/.test(s)) {
        return { rows: state.contacts.filter((c) => c.owner_sub === params[0] && c.email_hash === params[1]) };
      }
      if (/UPDATE oshal_marketing_consents/.test(s)) {
        const hit = state.consents.filter((c) => c.owner_sub === params[0] && c.contact_id === params[1] && c.status !== 'revoked');
        hit.forEach((c) => { c.status = 'revoked'; });
        return { rows: hit };
      }
      if (/UPDATE oshal_marketing_contacts SET status = 'suppressed'/.test(s)) {
        state.contacts.filter((c) => c.owner_sub === params[0] && c.email_hash === params[1]).forEach((c) => { c.status = 'suppressed'; });
        return { rows: [] };
      }
      if (/INSERT INTO oshal_marketing_email_events/.test(s)) {
        const row = {
          event_id: `evt-${state.events.length + 1}`, owner_sub: params[0], delivery_id: params[1],
          provider: params[2], provider_event_id: params[3], event_type: params[4], bounce_type: params[5],
          recipient_hash: params[6], signature_verified: params[7], suppressed: params[8],
          revoked_consents: params[9], raw_reason: params[10], occurred_at: params[11],
        };
        state.events.unshift(row);
        return { rows: [row] };
      }
      return { rows: [] };
    },
  };
  return pool;
}

async function call(router, method, path, { sub = 'owner-a', body = {}, headers = {} } = {}) {
  const entry = router.routes.find((r) => r.method === method && r.path === path);
  assert.ok(entry, `registered ${method} ${path}`);
  const res = { statusCode: 200, body: undefined, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  await entry.handler({ method, path, params: {}, query: {}, body, headers, oidc: sub ? { user: { sub } } : null }, res);
  return res;
}

test('pure Svix HMAC-SHA256 verifier fails closed on forged/expired signatures and classifies hard vs soft bounce', () => {
  const secret = 'whsec_' + Buffer.from('super-secret-signing-key-32bytes').toString('base64');
  const nowSec = 1790000000;
  const rawBody = JSON.stringify({ type: 'email.bounced', data: { to: ['alex@example.com'], bounce: { type: 'hard' } } });
  const sig = model.computeSvixSignature(secret, 'msg_01', nowSec, rawBody);

  assert.equal(model.verifySvixSignature({ secret, svixId: 'msg_01', svixTimestamp: String(nowSec), svixSignature: sig, rawBody, nowSec }).ok, true);
  assert.equal(model.verifySvixSignature({ secret, svixId: 'msg_01', svixTimestamp: String(nowSec), svixSignature: 'v1,forged', rawBody, nowSec }).ok, false);
  assert.equal(model.verifySvixSignature({ secret, svixId: 'msg_01', svixTimestamp: String(nowSec - 600), svixSignature: sig, rawBody, nowSec }).reason, 'timestamp_out_of_tolerance');
  assert.equal(model.verifySvixSignature({ secret: '', svixId: 'msg_01', svixTimestamp: String(nowSec), svixSignature: sig, rawBody, nowSec }).reason, 'missing_secret');

  const hard = model.parseResendWebhookPayload({ type: 'email.bounced', data: { to: ['Alex@Example.com'], bounce: { type: 'Permanent' } } });
  assert.equal(hard.ok, true);
  assert.equal(hard.event.bounceType, 'hard');
  assert.equal(hard.event.shouldSuppress, true);

  const soft = model.parseResendWebhookPayload({ type: 'email.bounced', data: { to: ['alex@example.com'], bounce: { type: 'Transient mailbox full' } } });
  assert.equal(soft.ok, true);
  assert.equal(soft.event.bounceType, 'soft');
  assert.equal(soft.event.shouldSuppress, false);

  const complaint = model.parseResendWebhookPayload({ type: 'email.complained', data: { to: ['alex@example.com'] } });
  assert.equal(complaint.ok && complaint.event.shouldSuppress, true);
});

test('compiled email-webhook refuses forged signatures (401, zero writes) and suppresses hard bounce + complaint idempotently', async () => {
  const { makeRouter, mod } = loadCompiledEmailEvents();
  const router = makeRouter();
  const pool = makeFakePool();
  mod.registerEmailEventRoutes(router, { pool });

  const secret = 'whsec_' + Buffer.from('unit-test-resend-webhook-key-01').toString('base64');
  const prevSecret = process.env.MARKETING_EMAIL_WEBHOOK_SECRET;
  process.env.MARKETING_EMAIL_WEBHOOK_SECRET = secret;
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const bounceRaw = JSON.stringify({ type: 'email.bounced', data: { email_id: 're_msg_1', to: ['alex@example.com'], bounce: { type: 'hard', message: '550 user unknown' } } });

    // Forged signature -> 401 with ZERO DB writes
    const forged = await call(router, 'POST', '/deliveries/email-webhook', {
      body: { rawBody: bounceRaw },
      headers: { 'svix-id': 'msg_bad', 'svix-timestamp': String(nowSec), 'svix-signature': 'v1,tampered' },
    });
    assert.equal(forged.statusCode, 401);
    assert.equal(forged.body.error, 'invalid_webhook_signature');
    assert.equal(pool.state.writes, 0, 'forged webhook must perform zero writes');

    // Valid signed delivered event updates delivery row without suppressing
    const delivRaw = JSON.stringify({ type: 'email.delivered', data: { email_id: 're_msg_1', to: ['alex@example.com'] } });
    const delivRes = await call(router, 'POST', '/deliveries/email-webhook', {
      body: { rawBody: delivRaw },
      headers: { 'svix-id': 'msg_deliv', 'svix-timestamp': String(nowSec), 'svix-signature': model.computeSvixSignature(secret, 'msg_deliv', nowSec, delivRaw) },
    });
    assert.equal(delivRes.statusCode, 200);
    assert.equal(delivRes.body.suppressed, false);
    assert.equal(pool.state.deliveries[0].status, 'sent');

    // Valid signed hard bounce creates suppression, revokes consent, marks bounced_at
    const bounceRes = await call(router, 'POST', '/deliveries/email-webhook', {
      body: { rawBody: bounceRaw },
      headers: { 'svix-id': 'msg_bounce_1', 'svix-timestamp': String(nowSec), 'svix-signature': model.computeSvixSignature(secret, 'msg_bounce_1', nowSec, bounceRaw) },
    });
    assert.equal(bounceRes.statusCode, 200);
    assert.equal(bounceRes.body.suppressed, true);
    assert.equal(bounceRes.body.revokedConsents, 1);
    assert.equal(pool.state.suppressions.length, 1);
    assert.ok(pool.state.deliveries[0].bounced_at);

    // Replay of identical svix-id is idempotent
    const dupRes = await call(router, 'POST', '/deliveries/email-webhook', {
      body: { rawBody: bounceRaw },
      headers: { 'svix-id': 'msg_bounce_1', 'svix-timestamp': String(nowSec), 'svix-signature': model.computeSvixSignature(secret, 'msg_bounce_1', nowSec, bounceRaw) },
    });
    assert.equal(dupRes.statusCode, 200);
    assert.equal(dupRes.body.duplicate, true);
    assert.equal(pool.state.suppressions.length, 1, 'duplicate webhook does not double-suppress');

    // Signed complaint creates suppression too
    const compRaw = JSON.stringify({ type: 'email.complained', data: { email_id: 're_msg_1', to: ['other@example.com'] } });
    const compRes = await call(router, 'POST', '/deliveries/email-webhook', {
      body: { rawBody: compRaw },
      headers: { 'svix-id': 'msg_comp_1', 'svix-timestamp': String(nowSec), 'svix-signature': model.computeSvixSignature(secret, 'msg_comp_1', nowSec, compRaw) },
    });
    assert.equal(compRes.statusCode, 200);
    assert.equal(compRes.body.suppressed, true);
    assert.equal(pool.state.suppressions.length, 2);

    // Owner-scoped list isolates owner-b
    const ownList = await call(router, 'GET', '/deliveries/email-events', { sub: 'owner-a' });
    assert.equal(ownList.body.counts.bounced, 1);
    assert.equal(ownList.body.counts.complained, 1);
    assert.equal(ownList.body.counts.delivered, 1);
    assert.equal(ownList.body.counts.suppressed, 2);
    const foreign = await call(router, 'GET', '/deliveries/email-events', { sub: 'owner-b' });
    assert.equal(foreign.body.events.length, 0);
  } finally {
    if (prevSecret === undefined) delete process.env.MARKETING_EMAIL_WEBHOOK_SECRET;
    else process.env.MARKETING_EMAIL_WEBHOOK_SECRET = prevSecret;
  }
});
