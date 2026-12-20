'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const Module = require('node:module');
const E = require('../routes/engine');

const PKG = path.resolve(__dirname, '..');

function loadRelayRoutes() {
  const routerFactory = () => {
    const stack = [];
    const r = {
      stack,
      param: () => r,
      use: (p, sub) => {
        if (typeof p === 'string' && sub?.stack) {
          for (const layer of sub.stack) stack.push({ ...layer, path: p + layer.path });
        } else if (p?.stack) {
          for (const layer of p.stack) stack.push(layer);
        }
        return r;
      },
    };
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      r[m] = (p, ...fns) => { stack.push({ method: m.toUpperCase(), path: p, fns }); return r; };
    }
    return r;
  };
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return { Router: routerFactory };
    if (request === '@/shared/logger') {
      return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes/drone-relay-routes.js'))];
    return require(path.join(PKG, 'routes/drone-relay-routes.js'));
  } finally {
    Module._load = origLoad;
  }
}

test('B2: ESP-NOW fragmentation enforces <= 250 B frames, rejects bad CRC, and reassembles out-of-order + duplicate fragments', () => {
  const secret = 'test-shared-secret-key-0123456789';
  const env = E.signEnvelope({
    id: 'cmd-frag-1', kind: 'command', src: 'base', dst: 'tip',
    route: ['base', 'r1', 'r2', 'tip'], hop: 0, ttl: 6, ts: 1700000000,
    payload: { action: 'survey', waypoints: Array.from({ length: 18 }, (_, i) => ({ x: i * 10, y: i * 5, z: 35 })) },
  }, secret);
  const rawBytes = Buffer.from(JSON.stringify(env), 'utf8');
  assert.ok(rawBytes.length > 500, `signed envelope exceeds 250 B (${rawBytes.length} B)`);

  const frags = E.fragmentPayload(rawBytes, 42);
  assert.equal(frags.length, E.fragmentCountForBytes(rawBytes.length));
  assert.ok(frags.length >= 3, `split into >= 3 fragments (got ${frags.length})`);
  for (const f of frags) assert.ok(f.length <= E.ESP_NOW_MAX_PAYLOAD_BYTES, `frame <= 250 B (got ${f.length})`);

  // Corrupt one byte -> parseFragment refuses CRC mismatch
  const bad = new Uint8Array(frags[0]);
  bad[bad.length - 1] ^= 0xff;
  assert.equal(E.parseFragment(bad), null, 'corrupted fragment rejected by CRC-8');

  // Deliver reversed + duplicate + corrupted frame into FragmentReassembler
  const re = new E.FragmentReassembler(5000);
  assert.equal(re.push('r1', bad, -72, 1000), null);
  const reversed = frags.slice().reverse();
  let completed = null;
  for (let i = 0; i < reversed.length; i += 1) {
    const out = re.push('r1', reversed[i], -70 - i, 1000 + i * 10);
    if (i === 0) assert.equal(re.push('r1', reversed[0], -70, 1005), null, 'duplicate fragment ignored');
    if (out) completed = out;
  }
  assert.ok(completed, 'reassembled after all unique fragments arrive');
  assert.deepEqual(Buffer.from(completed.payload), rawBytes);
  const decoded = JSON.parse(Buffer.from(completed.payload).toString('utf8'));
  assert.equal(E.verifyEnvelope(decoded, secret), true, 'signed RelayEnvelope MAC verifies cleanly after ESP-NOW reassembly');

  // Oversized payload > 32 fragments refused with SpecError
  assert.throws(() => E.fragmentPayload(new Uint8Array(E.MAX_FRAGMENTED_BYTES + 1), 1), E.SpecError);
});

test('B2: two back-to-back EspNowSerialAdapter instances exchange fragmented signed envelopes and measure probe RSSI/loss/RTT', async () => {
  const secret = 'pair-secret-key-9876543210';
  const env = E.signEnvelope({
    id: 'cmd-wire-1', kind: 'command', src: 'base', dst: 'tip',
    route: ['base', 'r1', 'tip'], hop: 0, ttl: 5, ts: 1700000100,
    payload: { note: 'P'.repeat(540) },
  }, secret);
  const wire = E.createSimulatedEspNowPair('base', 'r1', {
    rssiDbm: -74, latencyMs: 2, reverseFragmentOrder: true, duplicateFirstFragment: true, dropPingSeqs: [2],
  });
  const baseAdapter = E.createEspNowSerialAdapter(wire.a);
  const r1Adapter = E.createEspNowSerialAdapter(wire.b);
  try {
    const received = new Promise((resolve) => {
      const off = r1Adapter.onReceive((frame) => { off(); resolve(frame); });
    });
    await baseAdapter.send('r1', Buffer.from(JSON.stringify(env), 'utf8'));
    const frame = await received;
    assert.equal(frame.peerId, 'base');
    assert.equal(frame.rssiDbm, -74);
    assert.ok(wire.wireFrames.length >= 3 && wire.wireFrames.every((f) => f.length <= 250));
    const parsed = JSON.parse(Buffer.from(frame.payload).toString('utf8'));
    assert.equal(E.verifyEnvelope(parsed, secret), true);

    const probe = await baseAdapter.probe('r1', { count: 4, timeoutMs: 40 });
    assert.equal(probe.transportId, 'esp-now');
    assert.equal(probe.peerId, 'r1');
    assert.equal(probe.sent, 4);
    assert.equal(probe.received, 3, 'seq 2 dropped cleanly -> 3/4 received');
    assert.equal(probe.lossRate, 0.25);
    assert.equal(probe.rssiMeanDbm, -74);
    assert.equal(probe.measured, true);
    assert.ok(probe.rttMeanMs >= 0);
  } finally {
    await baseAdapter.close();
    await r1Adapter.close();
  }
});

test('B2 routes: GET /capabilities publishes linkTransport limits and POST /probe-compare compares bench RSSI vs catalog budget', async () => {
  const { createDroneRelayRoutes } = loadRelayRoutes();
  const router = createDroneRelayRoutes({ pool: { async query() { return { rows: [] }; } }, appPackageDir: PKG });
  const run = async (method, routePath, body = {}) => {
    const layer = router.stack.find((l) => l.method === method && l.path === routePath);
    assert.ok(layer, `${method} ${routePath} registered`);
    const res = { statusCode: 200, payload: null, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; }, setHeader() {} };
    const req = { method, path: routePath, params: {}, query: {}, body, oidc: { user: { sub: 'alice' } } };
    for (const fn of layer.fns) await fn(req, res, () => {});
    return { status: res.statusCode, body: res.payload };
  };

  const caps = await run('GET', '/capabilities');
  assert.equal(caps.status, 200);
  assert.equal(caps.body.linkTransport.espNowMaxPayloadBytes, 250);
  assert.equal(caps.body.linkTransport.measuredCatalogPending, true);

  const cmp = await run('POST', '/probe-compare', {
    transport: 'esp-now', distanceM: 150, measuredRssiDbm: -72, requiredMarginDb: 10, pathLossExponent: 2.2, lossRate: 0.02, rttMeanMs: 14,
  });
  assert.equal(cmp.status, 200);
  assert.equal(cmp.body.comparison.transportId, 'esp-now');
  assert.equal(cmp.body.comparison.measuredRssiDbm, -72);
  assert.equal(cmp.body.comparison.effectiveMarginDb, 14);
  assert.equal(cmp.body.comparison.meetsRequiredMargin, true);
  assert.ok(typeof cmp.body.comparison.fittedExponent === 'number' && cmp.body.comparison.fittedExponent > 1.5);
  assert.match(cmp.body.comparison.note, /datasheet-based until physical hardware bench/i);

  const bad = await run('POST', '/probe-compare', { transport: 'esp-now', distanceM: 150, measuredRssiDbm: -200 });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.field, 'measuredRssiDbm');
});
