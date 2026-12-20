'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function makeRouter() {
  const r = { routes: [] };
  for (const m of ['get', 'post', 'put', 'patch', 'delete', 'use']) {
    r[m] = (p, ...fns) => { r.routes.push({ method: m, path: p, fns }); };
  }
  return r;
}

const origLoad = Module._load;
Module._load = function load(req, parent, isMain) {
  if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
  if (req === 'express') return { Router: makeRouter };
  return origLoad.call(this, req, parent, isMain);
};

const { csvCell, harvestSeriesToCsv, bladeStationsToCsv } = require(path.join(ROOT, 'routes', 'physics-export-csv.js'));
const { createHarvestRoutes } = require(path.join(ROOT, 'routes', 'harvest-routes.js'));
const { createRotorRoutes } = require(path.join(ROOT, 'routes', 'rotor-routes.js'));
const { referenceTidalRotor, referenceTidalFlow } = require(path.join(ROOT, 'routes', 'engine', 'rotor-design', 'index.js'));
const { DEFAULT_SOIL } = require(path.join(ROOT, 'routes', 'engine', 'ground', 'index.js'));
const { STRONG_CHANNEL_SITE } = require(path.join(ROOT, 'routes', 'engine', 'marine', 'index.js'));
Module._load = origLoad;

function runChain(fns, req) {
  const headers = {};
  const res = {
    statusCode: 200,
    headers,
    body: undefined,
    setHeader(k, v) { headers[k.toLowerCase()] = String(v); },
    status(c) { res.statusCode = c; return res; },
    json(b) { res.body = b; return res; },
    send(b) { res.body = b; return res; },
    end() { res.body = ''; return res; },
  };
  let idx = 0;
  function next() {
    const fn = fns[idx++];
    if (fn) fn(req, res, next);
  }
  next();
  return res;
}

function findRoute(router, method, routePath) {
  const hit = router.routes.find((r) => r.method === method && r.path === routePath);
  assert.ok(hit, `expected ${method.toUpperCase()} ${routePath} to be registered`);
  return hit;
}

function sampleGroundBody() {
  return {
    domain: 'ground',
    options: { durationHours: 240, stepSeconds: 3600, sampleEveryMinutes: 360 },
    config: {
      soil: DEFAULT_SOIL,
      pairs: [{
        name: 'deep annual pair', hotDepthM: 0.6, coldDepthM: 3.0,
        module: { collectorAreaM2: 0.25, moduleResistanceKW: 9.6, ztBar: 0.9, ratedPowerW: 0.01, cutInPowerW: 2e-5 },
      }],
      loads: [{ name: 'sensor node', watts: 0.00025, dutyCycle: 1 }],
      storage: { capacityWh: 0.1, initialSocFraction: 0.6, roundTripEfficiency: 0.9, usableDepthOfDischarge: 0.8 },
    },
  };
}

function sampleMarineBody() {
  return {
    domain: 'marine',
    options: { durationHours: 48, stepSeconds: 600, sampleEveryMinutes: 60 },
    config: {
      site: STRONG_CHANNEL_SITE,
      turbine: { sweptAreaM2: 0.07, powerCoefficient: 0.35, drivetrainEfficiency: 0.85, cutInSpeedMs: 0.3, ratedPowerW: 500 },
      loads: [{ name: 'buoy', watts: 5, dutyCycle: 1 }],
      storage: { capacityWh: 200, initialSocFraction: 0.6, roundTripEfficiency: 0.9, usableDepthOfDischarge: 0.8 },
    },
  };
}

test('csvCell neutralizes spreadsheet formulas on strings while preserving negative numbers', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('-1+2'), "'-1+2");
  assert.equal(csvCell('@evil'), "'@evil");
  assert.equal(csvCell('hello, "world"'), '"hello, ""world"""');
  assert.equal(csvCell(-4.25), '-4.25');
  assert.equal(csvCell(0.00025), '0.00025');
  assert.equal(csvCell(-0), '0');
  assert.equal(csvCell(NaN), '');
});

test('harvestSeriesToCsv and bladeStationsToCsv format RFC 4180 CRLF CSV tables accurately', () => {
  const hCsv = harvestSeriesToCsv([
    { tHours: 0, harvestW: 0.0005, drawW: 0.00025, socWh: 0.06, socFraction: 0.6 },
    { tHours: 6, harvestW: 0.0001, drawW: 0.00025, socWh: 0.0591, socFraction: 0.591 },
  ]);
  assert.ok(hCsv.endsWith('\r\n'));
  const hLines = hCsv.trim().split('\r\n');
  assert.equal(hLines[0], 't_hours,harvest_w,draw_w,net_w,soc_wh,soc_pct');
  assert.equal(hLines.length, 3);
  assert.equal(hLines[1], '0,0.0005,0.00025,0.00025,0.06,60');

  const blade = referenceTidalRotor();
  const bCsv = bladeStationsToCsv(blade, {
    thrustN: 10, torqueNm: 1, powerW: 50, cp: 0.35, ct: 0.7, tipSpeedRatio: 5, allConverged: true,
    elements: [{
      radiusM: blade.tipRadiusM * 0.5, a: 0.31, aPrime: 0.02, phiDeg: 14.5, alphaDeg: 6.2,
      reynolds: 85000, cl: 1.02, cd: 0.034, dThrustN: 1.2, dTorqueNm: 0.14, converged: true,
    }],
  });
  const bLines = bCsv.trim().split('\r\n');
  assert.equal(bLines[0], 'element_no,r_frac,radius_m,chord_m,alpha_deg,phi_deg,cl,cd,cl_cd,reynolds,a,a_prime,d_thrust_n,d_torque_nm,converged');
  assert.equal(bLines.length, 2);
  assert.ok(bLines[1].endsWith(',true'));
});

test('POST /harvest/export.csv streams ground & marine CSV, validates inputs, and enforces requiresAuth', () => {
  const router = createHarvestRoutes({ appPackageDir: ROOT });
  const exportRoute = findRoute(router, 'post', '/export.csv');

  const groundRes = runChain(exportRoute.fns, { method: 'POST', body: sampleGroundBody() });
  assert.equal(groundRes.statusCode, 200);
  assert.equal(groundRes.headers['content-type'], 'text/csv; charset=utf-8');
  assert.equal(groundRes.headers['content-disposition'], 'attachment; filename="ocean-harvest-ground.csv"');
  assert.equal(groundRes.headers['cache-control'], 'private, no-store');
  assert.equal(groundRes.headers['x-content-type-options'], 'nosniff');
  const groundLines = groundRes.body.trim().split('\r\n');
  assert.equal(groundLines[0], 't_hours,harvest_w,draw_w,net_w,soc_wh,soc_pct');
  assert.ok(groundLines.length > 20, `expected >20 ground CSV rows, got ${groundLines.length}`);

  const marineRes = runChain(exportRoute.fns, { method: 'POST', body: sampleMarineBody() });
  assert.equal(marineRes.statusCode, 200);
  assert.equal(marineRes.headers['content-disposition'], 'attachment; filename="ocean-harvest-marine.csv"');
  assert.ok(marineRes.body.trim().split('\r\n').length > 20);

  const badRes = runChain(exportRoute.fns, { method: 'POST', body: { domain: 'orbital' } });
  assert.equal(badRes.statusCode, 400);
  assert.equal(badRes.body.error, 'invalid_harvest_request');

  const guarded = createHarvestRoutes({
    appPackageDir: ROOT,
    requiresAuth: (_req, res) => res.status(401).json({ error: 'unauthorized' }),
  });
  const unauthRes = runChain(findRoute(guarded, 'post', '/export.csv').fns, { method: 'POST', body: sampleGroundBody() });
  assert.equal(unauthRes.statusCode, 401);
});

test('POST /rotor/export-csv streams solved BEMT stations CSV, validates inputs, and enforces requiresAuth', () => {
  const router = createRotorRoutes({ appPackageDir: ROOT });
  const exportRoute = findRoute(router, 'post', '/export-csv');
  const blade = referenceTidalRotor();
  const flow = referenceTidalFlow(blade);

  const okRes = runChain(exportRoute.fns, { method: 'POST', body: { blade, flow, options: { elementCount: 24, panelStations: 40 } } });
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.headers['content-type'], 'text/csv; charset=utf-8');
  assert.match(okRes.headers['content-disposition'], /^attachment; filename="ocean-blade-R\d+mm-B\d+-stations\.csv"$/);
  assert.equal(okRes.headers['cache-control'], 'private, no-store');
  assert.equal(okRes.headers['x-content-type-options'], 'nosniff');
  const lines = okRes.body.trim().split('\r\n');
  assert.equal(lines[0], 'element_no,r_frac,radius_m,chord_m,alpha_deg,phi_deg,cl,cd,cl_cd,reynolds,a,a_prime,d_thrust_n,d_torque_nm,converged');
  assert.equal(lines.length, 25, '1 header + 24 solved annular elements');

  const badRes = runChain(exportRoute.fns, { method: 'POST', body: { blade, flow: { ...flow, freeStreamMs: 0 } } });
  assert.equal(badRes.statusCode, 400);
  assert.equal(badRes.body.error, 'invalid_rotor_request');

  const guarded = createRotorRoutes({
    appPackageDir: ROOT,
    requiresAuth: (_req, res) => res.status(401).json({ error: 'unauthorized' }),
  });
  const unauthRes = runChain(findRoute(guarded, 'post', '/export-csv').fns, { method: 'POST', body: { blade, flow } });
  assert.equal(unauthRes.statusCode, 401);
});

test('GET/HEAD /harvest/export.csv and /rotor/export-csv serve validated native attachments', () => {
  const harvestRouter = createHarvestRoutes({ appPackageDir: ROOT });
  const harvestGet = findRoute(harvestRouter, 'get', '/export.csv');
  const harvestQuery = {
    siteId: 'temperate-continental', soilId: 'reference-loam', wiring: 'dual',
    collectorAreaM2: '0.25', rTegKW: '9.6', shallowHotM: '0.05', shallowColdM: '0.35',
    deepHotM: '0.6', deepColdM: '3', cutInMw: '0.02', loadMw: '0.25', capacityWh: '0.1',
  };
  const hHead = runChain(harvestGet.fns, { method: 'HEAD', query: harvestQuery });
  assert.equal(hHead.statusCode, 200);
  assert.equal(hHead.body, '');
  assert.equal(hHead.headers['content-type'], 'text/csv; charset=utf-8');
  assert.equal(hHead.headers['content-disposition'], 'attachment; filename="ocean-harvest-ground.csv"');
  assert.ok(Number(hHead.headers['x-ocean-lab-rows']) > 100);
  const hGet = runChain(harvestGet.fns, { method: 'GET', query: harvestQuery });
  assert.equal(hGet.statusCode, 200);
  assert.match(hGet.body, /^t_hours,harvest_w,draw_w,net_w,soc_wh,soc_pct\r\n/);
  assert.equal(runChain(harvestGet.fns, { method: 'GET', query: { ...harvestQuery, siteId: 'mars' } }).statusCode, 400);

  const rotorRouter = createRotorRoutes({ appPackageDir: ROOT });
  const rotorGet = findRoute(rotorRouter, 'get', '/export-csv');
  const bladeQuery = {
    tipRadiusM: '0.15', hubFrac: '0.25', bladeCount: '3', rootChordM: '0.042', tipChordM: '0.017',
    rootTwistDeg: '26', tipTwistDeg: '2.5', twistLaw: 'hyperbolic', pitchDeg: '0', naca: '4412',
    rootThickness: '0.2', speed: '1.2', lambda: '5',
  };
  const rHead = runChain(rotorGet.fns, { method: 'HEAD', query: bladeQuery });
  assert.equal(rHead.statusCode, 200);
  assert.equal(rHead.body, '');
  assert.equal(rHead.headers['content-disposition'], 'attachment; filename="ocean-blade-R150mm-B3-stations.csv"');
  assert.equal(rHead.headers['x-ocean-lab-rows'], '48');
  const rGet = runChain(rotorGet.fns, { method: 'GET', query: bladeQuery });
  assert.equal(rGet.statusCode, 200);
  assert.equal(rGet.body.trim().split('\r\n').length, 49);
  assert.equal(runChain(rotorGet.fns, { method: 'GET', query: { ...bladeQuery, tipRadiusM: '99' } }).statusCode, 400);
});
