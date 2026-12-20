'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const { csvCell, foldIcalLine, passesToCsv, passesToIcs } = require(path.join(PKG, 'routes/pass-export.js'));

const SAMPLE_PRED = {
  satnum: 25544,
  satName: 'ISS (ZARYA)',
  startUtcMs: Date.parse('2026-12-19T12:00:00Z'),
  horizonHours: 24,
  elevationMaskDeg: 10,
  passes: [
    {
      riseUtcMs: Date.parse('2026-12-19T14:10:00Z'),
      culminationUtcMs: Date.parse('2026-12-19T14:15:30Z'),
      setUtcMs: Date.parse('2026-12-19T14:21:00Z'),
      durationS: 660,
      maxElevationDeg: 58.4,
      riseAzimuthDeg: 215.2,
      setAzimuthDeg: 42.8,
    },
  ],
};

function loadSatRoutes() {
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    if (req === '@/shared/middleware/authz') return { hasValidServiceSecret: () => true };
    if (req === '@/features/sat-ops') {
      return {
        CatalogError: class extends Error {},
        PropagationError: class extends Error {},
        SatCommandError: class extends Error {},
        TleParseError: class extends Error {},
        TLE_MAX_CHARS: 512,
        SatFleet: class { async list() { return []; } },
        TleCatalog: class { async list() { return [{ satId: 'ISS-CAT', tleRaw: '1 25544U\n2 25544' }]; } },
        parseTle: (raw) => ({ raw, satnum: 25544 }),
        computePassWindows: async () => SAMPLE_PRED,
        computeOrbitTrack: async () => ({ points: [] }),
        screenConjunctions: async () => ({ events: [] }),
      };
    }
    if (req === 'express') {
      return {
        Router() {
          const routes = new Map();
          const add = (m) => (p, h) => routes.set(`${m} ${p}`, h);
          return { routes, get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE') };
        },
      };
    }
    return orig.apply(this, arguments);
  };
  try {
    const modPath = path.join(PKG, 'routes/sat-routes.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath).createSatRoutes;
  } finally { Module._load = orig; }
}

async function invoke(router, key, body = {}, opts = {}) {
  const handler = router.routes.get(key);
  assert.ok(handler, `missing route ${key}`);
  const headers = {};
  const method = opts.method || key.split(' ')[0];
  return await new Promise((resolve) => {
    const res = {
      statusCode: 200,
      setHeader(k, v) { headers[String(k).toLowerCase()] = v; return this; },
      status(c) { this.statusCode = c; return this; },
      json(payload) { resolve({ status: this.statusCode, headers, body: payload }); },
      send(payload) { resolve({ status: this.statusCode, headers, body: payload }); },
      end() { resolve({ status: this.statusCode, headers, body: '' }); },
    };
    Promise.resolve(handler({ method, body, params: {}, query: opts.query || {}, headers: {} }, res)).catch((err) => resolve({ status: 500, headers, err }));
  });
}

test('passesToCsv and passesToIcs format formula-safe CSV and RFC 5545 CRLF iCalendar schedules', () => {
  assert.equal(csvCell('=ISS'), "'=ISS");
  assert.equal(csvCell('  =ISS'), "'  =ISS");
  const folded = foldIcalLine('SUMMARY:' + 'A'.repeat(100));
  for (const seg of folded.split('\r\n')) assert.ok(Buffer.byteLength(seg, 'utf8') <= 75);

  const csv = passesToCsv(SAMPLE_PRED, { satId: '=ISS-25544', station: { latDeg: 30.4, lonDeg: -86.86, altKm: 0.02 }, elevationMaskDeg: 10 });
  const rows = csv.trim().split('\r\n');
  assert.match(rows[0], /^pass_no,sat_id,satnum,rise_utc,culmination_utc,set_utc/);
  assert.match(rows[1], /^1,'=ISS-25544,25544,2026-12-19T14:10:00\.000Z,2026-12-19T14:15:30\.000Z,2026-12-19T14:21:00\.000Z,660\.0,58\.40,215\.2,42\.8,30\.4000,-86\.8600,0\.020,10\.0$/);

  const ics = passesToIcs(SAMPLE_PRED, { satId: 'ISS-25544', station: { latDeg: 30.4, lonDeg: -86.86, altKm: 0.02 }, nowIso: '2026-12-19T12:00:00Z' });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.match(ics, /PRODID:-\/\/Open Swarm\/\/Sat Ops\/\/EN/);
  assert.match(ics, /DTSTART:20261219T141000Z\r\nDTEND:20261219T142100Z/);
  assert.match(ics, /SUMMARY:ISS-25544 Pass #1 \(max 58\.4 deg\)/);
  assert.match(ics, /@sat-ops\.oswarm\.ai/);
});

test('POST /passes/export.csv and POST /passes/export.ics validate inputs and emit attachment schedules', async () => {
  const createSatRoutes = loadSatRoutes();
  const router = createSatRoutes({});
  assert.equal((await invoke(router, 'POST /passes/export.csv', {})).status, 400);
  assert.equal((await invoke(router, 'POST /passes/export.ics', { tle: '1 25544U\n2 25544', startUtc: '2026-12-19T12:00:00' })).status, 400);

  const body = { satId: 'ISS', tle: '1 25544U\n2 25544', station: { latDeg: 30.4, lonDeg: -86.86, altKm: 0.02 }, elevationMaskDeg: 10, horizonHours: 24 };
  const csvRes = await invoke(router, 'POST /passes/export.csv', body);
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers['content-type'], /^text\/csv/i);
  assert.match(csvRes.headers['content-disposition'], /sat-passes-ISS\.csv/);
  assert.match(csvRes.body, /2026-12-19T14:10:00\.000Z/);

  const icsRes = await invoke(router, 'POST /passes/export.ics', body);
  assert.equal(icsRes.status, 200);
  assert.match(icsRes.headers['content-type'], /^text\/calendar/i);
  assert.match(icsRes.headers['content-disposition'], /sat-passes-ISS\.ics/);
  assert.match(icsRes.body, /BEGIN:VEVENT/);
  assert.match(icsRes.body, /DTSTART:20261219T141000Z/);
});

test('GET/HEAD /passes/export.csv and /passes/export.ics serve native attachments with inline or catalog TLE', async () => {
  const createSatRoutes = loadSatRoutes();
  const router = createSatRoutes({});
  const q = { satId: 'ISS', tle: '1 25544U\n2 25544', latDeg: '30.4', lonDeg: '-86.86', altKm: '0.02', elevationMaskDeg: '10', horizonHours: '24', startUtc: '2026-12-19T12:00:00Z' };

  const headCsv = await invoke(router, 'GET /passes/export.csv', {}, { method: 'HEAD', query: q });
  assert.equal(headCsv.status, 200);
  assert.equal(headCsv.body, '');
  assert.equal(headCsv.headers['cache-control'], 'private, no-store');
  assert.equal(headCsv.headers['x-content-type-options'], 'nosniff');
  assert.equal(headCsv.headers['x-sat-ops-passes'], '1');
  assert.match(headCsv.headers['content-disposition'], /sat-passes-ISS\.csv/);

  const getCsv = await invoke(router, 'GET /passes/export.csv', {}, { query: { ...q, satId: 'ISS-CAT', tle: '' } });
  assert.equal(getCsv.status, 200);
  assert.match(getCsv.headers['content-disposition'], /sat-passes-ISS-CAT\.csv/);
  assert.match(getCsv.body, /2026-12-19T14:10:00\.000Z/);

  const getIcs = await invoke(router, 'GET /passes/export.ics', {}, { query: q });
  assert.equal(getIcs.status, 200);
  assert.match(getIcs.headers['content-type'], /^text\/calendar/i);
  assert.match(getIcs.body, /BEGIN:VEVENT/);

  assert.equal((await invoke(router, 'GET /passes/export.csv', {}, { query: { latDeg: '30.4', lonDeg: '-86.86', altKm: '0.02' } })).status, 400);
});
