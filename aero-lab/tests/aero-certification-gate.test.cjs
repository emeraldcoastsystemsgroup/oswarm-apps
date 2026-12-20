'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));

function loadBuildCert() {
  const orig = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return express;
    return orig.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes/build-certification.js'))];
    return require(path.join(PKG, 'routes/build-certification.js'));
  } finally {
    Module._load = orig;
  }
}

const HYBRID_SNAPSHOT = {
  design_vector: { buoyancy_fraction: 0.8 },
  evaluation: {
    hybrid: { volume_m3: 1.369 },
    build: {
      massAllUpKg: 1.9981,
      massBreakdown: [
        { label: 'Airframe', kg: 1.12 },
        { label: 'Battery', kg: 0.3182 },
        { label: 'Avionics', kg: 0.5599 },
      ],
    },
  },
};

const FIXED_WING_SNAPSHOT = {
  design_vector: { buoyancy_fraction: 0.0 },
  evaluation: {
    build: {
      massAllUpKg: 1.5,
      massBreakdown: [
        { label: 'Wing', kg: 1.0 },
        { label: 'Battery', kg: 0.5 },
      ],
    },
  },
};

const GOOD_HYBRID_EVIDENCE = {
  pressure: { relief: 'vented_ballonet', relief_setpoint_Pa: 180 },
  material: { film: 'lldpe_38um', areal_density_kg_m2: 0.035, he_permeability_25C_mol_m_s_Pa: 1.46e-15 },
  purity: { helium_purity_frac: 0.99995 },
  mass: { weighed: [{ label: 'Airframe', mass_g: 1120 }, { label: 'Battery', mass_g: 318.2 }, { label: 'Avionics', mass_g: 559.9 }] },
};

test('physical build-certification constants match engine/build_certification.py, buoyancy.py, and hull.py verbatim', () => {
  const mod = loadBuildCert();
  const pyCert = fs.readFileSync(path.join(PKG, 'engine/build_certification.py'), 'utf8');
  const pyBuoy = fs.readFileSync(path.join(PKG, 'engine/aerosim/vehicle/buoyancy.py'), 'utf8');
  const pyHull = fs.readFileSync(path.join(PKG, 'engine/aerosim/vehicle/hull.py'), 'utf8');

  assert.match(pyCert, new RegExp(`SCHEMA = "${mod.BUILD_CERT_SCHEMA}"`));
  assert.match(pyCert, new RegExp(`LEDGER_FILM = "${mod.LEDGER_FILM}"`));
  assert.match(pyCert, new RegExp(`HELIUM_PURITY_MIN_FRAC = ${mod.HELIUM_PURITY_MIN_FRAC}`));
  assert.match(pyCert, new RegExp(`FILM_AREAL_DENSITY_BAND_FRAC = 0\\.10`));
  assert.match(pyCert, new RegExp(`FILM_PERMEABILITY_ALLOWANCE_FRAC = 0\\.20`));
  assert.match(pyCert, new RegExp(`MASS_TOTAL_BAND_FRAC = 0\\.02`));
  assert.match(pyCert, new RegExp(`MASS_LINE_BAND_FRAC = 0\\.10`));
  assert.match(pyCert, new RegExp(`MASS_LINE_FLOOR_G = 5\\.0`));
  assert.match(pyBuoy, new RegExp(`BALLOON_FILM_AREAL_DENSITY_KG_M2: float = ${mod.LEDGER_FILM_AREAL_DENSITY_KG_M2}`));
  assert.match(pyBuoy, /"lldpe_38um": 1\.46e-15/);
  assert.match(pyHull, new RegExp(`HYBRID_PEAK_SUPERPRESSURE_PA: float = ${mod.HYBRID_PEAK_SUPERPRESSURE_PA}\\.0`));
  assert.match(pyHull, new RegExp(`VENT_SETPOINT_PA: float = ${mod.VENT_SETPOINT_PA}\\.0`));
});

test('reconcileBuildEvidence fails closed on missing evidence, party helium, bad relief/film, and +274g mass overrun, and certifies only when all applicable classes match', () => {
  const { reconcileBuildEvidence } = loadBuildCert();

  // Default null evidence is never certified
  const empty = reconcileBuildEvidence(HYBRID_SNAPSHOT, null);
  assert.equal(empty.certified, false);
  assert.equal(empty.status, 'not certified');
  assert.equal(empty.mismatches.length, 4);

  // Party helium (80%) refused
  const partyHe = reconcileBuildEvidence(HYBRID_SNAPSHOT, { ...GOOD_HYBRID_EVIDENCE, purity: { helium_purity_frac: 0.8 } });
  assert.equal(partyHe.certified, false);
  assert.ok(partyHe.mismatches.some((m) => m.code === 'helium_purity_below_minimum'));

  // Unvented sealed hull or under-rated superpressure refused
  const unvented = reconcileBuildEvidence(HYBRID_SNAPSHOT, { ...GOOD_HYBRID_EVIDENCE, pressure: { relief: 'none' } });
  assert.ok(unvented.mismatches.some((m) => m.code === 'relief_missing'));
  const lowSp = reconcileBuildEvidence(HYBRID_SNAPSHOT, { ...GOOD_HYBRID_EVIDENCE, pressure: { relief: 'superpressure_structure', rated_superpressure_Pa: 9000 } });
  assert.ok(lowSp.mismatches.some((m) => m.code === 'superpressure_rating_below_peak'));

  // Wrong film refused
  const badFilm = reconcileBuildEvidence(HYBRID_SNAPSHOT, { ...GOOD_HYBRID_EVIDENCE, material: { film: 'mylar_38um', areal_density_kg_m2: 0.0528, he_permeability_25C_mol_m_s_Pa: 1e-16 } });
  assert.ok(badFilm.mismatches.some((m) => m.code === 'film_mismatch'));

  // Real parts +274.3 g heavier refused
  const heavy = reconcileBuildEvidence(HYBRID_SNAPSHOT, {
    ...GOOD_HYBRID_EVIDENCE,
    mass: { weighed: [{ label: 'Airframe', mass_g: 1394.3 }, { label: 'Battery', mass_g: 318.2 }, { label: 'Avionics', mass_g: 559.9 }] },
  });
  assert.equal(heavy.certified, false);
  assert.ok(heavy.mismatches.some((m) => m.code === 'mass_total_out_of_band'));
  assert.ok(heavy.mismatches.some((m) => m.code === 'mass_line_out_of_band'));

  // All 4 hybrid classes reconciled -> certified
  const passHybrid = reconcileBuildEvidence(HYBRID_SNAPSHOT, GOOD_HYBRID_EVIDENCE);
  assert.equal(passHybrid.certified, true);
  assert.equal(passHybrid.status, 'certified');
  assert.deepEqual(passHybrid.mismatches, []);
  assert.deepEqual(passHybrid.classes, { pressure: 'reconciled', material: 'reconciled', purity: 'reconciled', mass: 'reconciled' });

  // Fixed-wing marks pressure/material/purity not-applicable and requires only mass
  const passFw = reconcileBuildEvidence(FIXED_WING_SNAPSHOT, {
    mass: { weighed: [{ label: 'Wing', mass_g: 1000 }, { label: 'Battery', mass_g: 500 }] },
  });
  assert.equal(passFw.certified, true);
  assert.deepEqual(passFw.classes, { pressure: 'not-applicable', material: 'not-applicable', purity: 'not-applicable', mass: 'reconciled' });
});

test('HTTP routes serve POST /certify, GET /build-certification/spec, and POST /build-certification/reconcile cleanly', async (t) => {
  const { createCertificationRoutes } = loadBuildCert();
  const calls = [];
  const adapter = {
    async request(cmd, args) {
      calls.push({ cmd, args });
      return {
        schema: 'aero-lab.reference-certification/1',
        fingerprint: '7cb4ddce5d711136',
        presets: [
          { key: 'tier1', name: 'Tier-1', outcome: 'fail', reasons: ['negative_airframe_mass'] },
          { key: 'fixedwing', name: 'Fixed-wing', outcome: 'fail', reasons: ['soc_not_persistent'] },
        ],
      };
    },
  };
  const app = express();
  app.use(express.json());
  app.use('/api/aero-lab', createCertificationRoutes({ adapter, engineErrorTo: (res, err) => res.status(503).json({ error: String(err) }) }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}/api/aero-lab`;

  const spec = await (await fetch(`${base}/build-certification/spec`)).json();
  assert.equal(spec.schema, 'aero-lab.build-certification/1');
  assert.equal(spec.thresholds.heliumPurityMinFrac, 0.99995);

  const cert = await (await fetch(`${base}/certify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'certify');
  assert.equal(cert.presets.length, 2);
  assert.equal(cert.presets[0].reasons[0], 'negative_airframe_mass');

  const badSnap = await fetch(`${base}/build-certification/reconcile`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ snapshot: {}, evidence: {} }),
  });
  assert.equal(badSnap.status, 400);

  const okGate = await (await fetch(`${base}/build-certification/reconcile`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ snapshot: HYBRID_SNAPSHOT, evidence: GOOD_HYBRID_EVIDENCE }),
  })).json();
  assert.equal(okGate.certified, true);
  assert.equal(okGate.requirements.length, 4);
});
