'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'tools/drone-ops.html'), 'utf8');
const MANIFEST = fs.readFileSync(path.join(ROOT, 'oshal-app.yaml'), 'utf8');
const SUB = 'synthetic-operator';

const HOME = { lat: 30.4, lon: -86.6, alt: 0 };
const FENCE = { maxRadiusM: 500, minAltM: 2, maxAltM: 120 };

/** Extract a top-level function definition from drone-ops.html by matching braces. */
function extractFn(name) {
  const start = HTML.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'function present: ' + name);
  let depth = 0;
  for (let i = HTML.indexOf('{', start); i < HTML.length; i += 1) {
    if (HTML[i] === '{') depth += 1;
    if (HTML[i] === '}' && --depth === 0) return HTML.slice(start, i + 1);
  }
  throw new Error('unbalanced braces in ' + name);
}

/** Load compiled drone-routes.js with deterministic fleet stubs recording SQL inserts & executions. */
function loadMissionRoutes({ separationErrors = [] } = {}) {
  const routes = []; const router = {};
  const seen = { inserts: [], executed: 0 };
  ['get', 'post', 'put', 'patch', 'delete', 'use'].forEach((m) => {
    router[m] = (p, ...fns) => { routes.push({ method: m, path: p, handler: fns[fns.length - 1] }); };
  });
  class StubDroneService {
    get fence() { return FENCE; }
    listFleet() { return [{ droneId: 'alpha', online: true, telemetry: { home: HOME } }, { droneId: 'bravo', online: true, telemetry: { home: HOME } }]; }
    getState(id) {
      if (!['alpha', 'bravo'].includes(id)) throw new Error('unknown drone ' + id);
      return { droneId: id, telemetry: { home: HOME } };
    }
    async startFleetMission() { seen.executed += 1; }
  }
  const stubs = {
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/shared/services/database': { runRuntimeSchemaBootstrap: () => Promise.resolve(), buildOwnerRlsPolicyStatements: () => [] },
    '@/shared/middleware/authz': { getTrustedServiceUserSub: () => null, hasValidServiceSecret: () => false },
    '@/app/routes/concierge-envelope': { extractEnvelopeJson: () => null, sayOr: (v, d) => v || d },
    '@/app/routes/concierge-store': { ConciergeStore: class {} },
    '@/features/location': { locatedDevice: async () => null },
    '@/features/drone': {
      DroneService: StubDroneService, FleetShowRunner: class {}, DroneValidationError: class extends Error {}, DroneCommandError: class extends Error {},
      DEFAULT_DRONE_ID: 'alpha',
      isFleetMissionShape: (b) => Boolean(b && typeof b === 'object' && Array.isArray(b.assignments)),
      normalizeFleetMissionDraft: (b) => {
        if (!b || !b.name || !Array.isArray(b.assignments) || !b.assignments.length) return { plan: null, errors: ['empty fleet mission'] };
        return { plan: { name: String(b.name), assignments: b.assignments.map((a) => ({ droneId: a.droneId, plan: a.plan || { name: b.name, waypoints: a.waypoints || [] } })) }, errors: [] };
      },
      validateMission: (plan) => (plan.waypoints && plan.waypoints.length ? [] : ['no waypoints']),
      validateFleetSeparation: () => separationErrors,
    },
  };
  const req = (name) => {
    if (name === 'express') return { Router: () => router };
    if (name === './drone-missions-export') return require(path.join(ROOT, 'routes', 'drone-missions-export.js'));
    if (['path', 'fs', 'crypto'].includes(name)) return require(name);
    assert.ok(Object.prototype.hasOwnProperty.call(stubs, name), 'unexpected import: ' + name);
    return stubs[name];
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', '__dirname', fs.readFileSync(path.join(ROOT, 'routes/drone-routes.js'), 'utf8'))(req, mod, mod.exports, path.join(ROOT, 'routes'));
  const pool = {
    query: async (text, values) => {
      if (/INSERT INTO drone_missions/.test(text)) {
        seen.inserts.push({ text, values });
        return { rows: [{ mission_id: 'm-1', user_sub: values[0], name: values[1], plan: JSON.parse(values[2]), source: values[3] || 'manual', status: values[4] || 'ready' }] };
      }
      return { rows: [] };
    },
  };
  mod.exports.createDroneRoutes({ pool, appPackageDir: ROOT });
  return { routes, seen };
}

async function postMission(routes, body) {
  const found = routes.filter((r) => r.method === 'post' && r.path === '/missions');
  assert.equal(found.length, 1);
  const res = { statusCode: 200, body: undefined, setHeader() {}, status(s) { this.statusCode = s; return this; }, json(b) { this.body = b; } };
  await found[0].handler({ oidc: { user: { sub: SUB }, isAuthenticated: () => true }, params: {}, query: {}, body, path: '/missions' }, res);
  return res;
}

const VALID_FLEET_DRAFT = {
  name: 'East ridge — relay formation',
  assignments: [
    { droneId: 'alpha', plan: { name: 'r1', waypoints: [{ lat: 30.4, lon: -86.59792, alt: 40, holdSeconds: 180 }], speedMps: 10, rtlAfterMission: true } },
    { droneId: 'bravo', plan: { name: 'tip', waypoints: [{ lat: 30.4, lon: -86.59584, alt: 30, holdSeconds: 120 }], speedMps: 10, rtlAfterMission: true } },
  ],
};

test('POST /missions saves Drone Relay fleet drafts as status draft and source drone-relay without executing', async () => {
  const { routes, seen } = loadMissionRoutes();
  const res = await postMission(routes, { ...VALID_FLEET_DRAFT, status: 'draft', source: 'drone-relay' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.mission.status, 'draft');
  assert.equal(res.body.mission.source, 'drone-relay');
  assert.equal(seen.inserts.length, 1);
  assert.deepEqual(seen.inserts[0].values.slice(3), ['drone-relay', 'draft']);
  assert.equal(seen.executed, 0, 'saving a draft never executes a flight');
});

test('POST /missions preserves default ready/manual metadata and coerces untrusted status/source values', async () => {
  const { routes } = loadMissionRoutes();
  const def = await postMission(routes, VALID_FLEET_DRAFT);
  assert.equal(def.statusCode, 200);
  assert.deepEqual([def.body.mission.source, def.body.mission.status], ['manual', 'ready']);
  const spoofed = await postMission(routes, { ...VALID_FLEET_DRAFT, status: 'flown', source: 'untrusted' });
  assert.equal(spoofed.statusCode, 200);
  assert.deepEqual([spoofed.body.mission.source, spoofed.body.mission.status], ['manual', 'ready']);
});

test('POST /missions still rejects unseparated or unknown-drone relay drafts with 422 and writes nothing', async () => {
  const { routes, seen } = loadMissionRoutes({ separationErrors: ['alpha and bravo overlap horizontally'] });
  const bad = await postMission(routes, { ...VALID_FLEET_DRAFT, status: 'draft', source: 'drone-relay' });
  assert.equal(bad.statusCode, 422);
  assert.match(bad.body.errors.join(' '), /overlap/);
  assert.equal(seen.inserts.length, 0);
  assert.equal(seen.executed, 0);
});

test('manifest declares symmetric receive-fleet-draft receiver and send-corridor-to-relay offer', () => {
  assert.match(MANIFEST, /id: receive-fleet-draft/);
  assert.match(MANIFEST, /contextType: fleet-mission-draft/);
  assert.match(MANIFEST, /surface: drone-ops/);
  assert.match(MANIFEST, /id: send-corridor-to-relay/);
  assert.match(MANIFEST, /targetApp: drone-relay/);
  assert.match(MANIFEST, /targetAction: plan-corridor/);
  assert.match(MANIFEST, /contextType: relay-corridor/);
});

test('buildRelayCorridor converts drawn lat/lon waypoints into exact local East/North metres from home', () => {
  const mLon = 111320 * Math.cos((HOME.lat * Math.PI) / 180);
  const drafts = { alpha: [{ lat: HOME.lat, lon: HOME.lon + 250 / mLon, alt: 30 }, { lat: HOME.lat + 150 / 111320, lon: HOME.lon + 250 / mLon, alt: 40 }] };
  const ctx = { drafts, selDrone: 'alpha', home: HOME, M_PER_DEG_LAT: 111320, $: () => ({ value: 'Ridge survey' }), Math, Number };
  const out = JSON.parse(JSON.stringify(vm.runInNewContext(extractFn('buildRelayCorridor') + '\nbuildRelayCorridor();', ctx)));
  assert.equal(out.title, 'Ridge survey');
  assert.deepEqual(out.corridor, [{ x: 0, y: 0 }, { x: 250, y: 0 }, { x: 250, y: 150 }]);
});

test('parseIncomingFleetDraft accepts valid formations and rejects malformed, oversized, or out-of-bounds payloads', () => {
  const src = 'const RELAY_DRONE_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/i;\n' + extractFn('parseIncomingFleetDraft');
  const parse = (raw) => JSON.parse(JSON.stringify(vm.runInNewContext(src + '\nparseIncomingFleetDraft(input);', { input: raw, Number, Array, JSON })));
  const ok = parse(JSON.stringify(VALID_FLEET_DRAFT));
  assert.equal(ok.name, VALID_FLEET_DRAFT.name);
  assert.equal(ok.assignments.length, 2);
  assert.equal(ok.assignments[0].plan.waypoints[0].holdSeconds, 180);
  assert.equal(parse('not-json'), null);
  assert.equal(parse({ name: 'bad', assignments: [{ droneId: '../evil', plan: { waypoints: [{ lat: 30, lon: -86, alt: 40 }] } }] }), null);
  assert.equal(parse({ name: 'pole', assignments: [{ droneId: 'alpha', plan: { waypoints: [{ lat: 89, lon: 0, alt: 40 }] } }] }), null);
  assert.equal(parse({ name: 'huge', assignments: Array.from({ length: 9 }, (_, i) => ({ droneId: 'd' + i, plan: { waypoints: [{ lat: 30, lon: -86, alt: 30 }] } })) }), null);
});
