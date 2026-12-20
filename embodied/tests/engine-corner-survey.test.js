'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const { E, runUntilSettled, explored, surfaceAtHeight } = require('./helpers');

const PKG = path.resolve(__dirname, '..');

function loadEmbodiedRoutes() {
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
        } else if (typeof p === 'function') {
          stack.push({ method: 'USE', path: '', fns: [p] });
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
    if (request === '@/shared/security/explicit-write-confirmation') {
      return {
        hasExplicitWriteConfirmation: (b) => b?.confirm === true,
        confirmationRequiredPayload: (action, description) => ({ error: 'confirmation_required', action, description }),
      };
    }
    if (request === '@/shared/artifact-exchange') {
      return { redeemArtifactViaRelay: async () => ({ ok: false, status: 404, error: 'not_found' }) };
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes/embodied-routes.js'))];
    return require(path.join(PKG, 'routes/embodied-routes.js'));
  } finally {
    Module._load = origLoad;
  }
}

test('B10: surfaceWallAdjacency flags wall-adjacent elevated surfaces (<= 15 cm) and leaves island and floor unflagged', () => {
  const sim = explored(12);
  const basin = surfaceAtHeight(sim, 0.72);
  const floor = surfaceAtHeight(sim, 0.0);
  const island = sim.world.surfaces.find((s) => Math.abs(s.z - 0.90) < 0.03 && s.centroid[1] < 2.6 && s.areaM2 > 0.5);
  const counterRight = sim.world.surfaces.find((s) => Math.abs(s.z - 0.90) < 0.03 && s.centroid[1] > 3.2 && s.areaM2 > 0.8);

  assert.ok(basin && floor && island && counterRight, 'all four kitchen surfaces discovered');
  assert.equal(basin.nearWall, true);
  assert.deepEqual(basin.wallEdges, ['north']);
  assert.ok(basin.wallGapM !== null && basin.wallGapM <= E.WALL_ADJACENCY_M);

  assert.equal(counterRight.nearWall, true);
  assert.ok(counterRight.wallEdges.includes('north'), 'counter-right touches north wall');
  assert.ok(counterRight.wallEdges.includes('east'), 'counter-right also sits within 15 cm of tall fridge side');

  assert.equal(island.nearWall, false, 'freestanding island is far from walls');
  assert.deepEqual(island.wallEdges, []);
  assert.equal(island.wallGapM, null);

  assert.equal(floor.nearWall, false, 'floor is never flagged as an elevated wall-adjacent surface');
  assert.deepEqual(floor.wallEdges, []);
  assert.equal(floor.wallGapM, null);
});

test('B10: planClearSurface prepends a two-standoff low close look for uninspected wall-adjacent surfaces and skips repeating once closeLookDone is true', () => {
  const sim = explored(12);
  const basin = surfaceAtHeight(sim, 0.72);
  const counter = surfaceAtHeight(sim, 0.90);
  assert.equal(basin.nearWall, true);
  assert.equal(basin.closeLookDone, false);

  const firstClear = E.planClearSurface(sim, basin.id, counter.id);
  const closeDrives = firstClear.steps.filter((s) => s.kind === 'base.drive' && /close-look standoff/.test(s.label));
  assert.equal(closeDrives.length, 2, 'automatically schedules two close-look standoffs before picking');
  const st1 = closeDrives[0].legs[closeDrives[0].legs.length - 1];
  const st2 = closeDrives[1].legs[closeDrives[1].legs.length - 1];
  assert.ok(Math.hypot(st2.x - st1.x, st2.y - st1.y) >= E.CLOSE_LOOK_MIN_SEPARATION_M);
  assert.ok(firstClear.summary.some((line) => /two standoffs/i.test(line)));

  // Now run standalone planSurfaceSurvey -> marks closeLookDone = true
  const survey = E.planSurfaceSurvey(sim, basin.id);
  const ctl = new E.ControlAuthority(sim, () => {});
  ctl.execute(survey, 'operator');
  assert.equal(runUntilSettled(ctl, sim), 'done', ctl.executor.failure ?? '');
  assert.equal(sim.world.surface(basin.id).closeLookDone, true);

  // Drafting clear-surface AFTER close-look avoids repeating the two-standoff survey
  const secondClear = E.planClearSurface(sim, basin.id, counter.id);
  assert.equal(secondClear.steps.filter((s) => s.kind === 'base.drive' && /close-look standoff/.test(s.label)).length, 0);
  const v = E.validatePlan(sim, secondClear);
  assert.equal(v.ok, true, `clear-surface after survey rehearses cleanly: ${v.issues.join('; ')}`);
});

test('B10: HTTP /capabilities lists survey-surface and POST /tasks/draft validates and rehearses it', async () => {
  const { createEmbodiedRoutes } = loadEmbodiedRoutes();
  const tasks = [];
  const pool = {
    async query(sql, params) {
      if (/INSERT INTO embodied_task\b/i.test(sql)) {
        const row = {
          task_id: `draft-${tasks.length + 1}`,
          owner_sub: params[0],
          task: params[1],
          title: params[2],
          status: 'draft',
          plan: JSON.parse(params[3]),
          rehearsal: JSON.parse(params[4]),
          current_step: -1,
          failure: null,
          created_at: '2026-12-19T00:00:00.000Z',
          updated_at: '2026-12-19T00:00:00.000Z',
        };
        tasks.push(row);
        return { rows: [row] };
      }
      return { rows: [] };
    },
  };
  let clock = 1_700_000_000_000;
  const router = createEmbodiedRoutes({ pool, appPackageDir: PKG }, { now: () => clock, noTimer: true });
  const dispatch = async (method, routePath, body = {}) => {
    const req = { method, path: routePath, params: {}, query: {}, body, oidc: { user: { sub: 'alice' } } };
    const res = { statusCode: 200, payload: null, headersSent: false, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; this.headersSent = true; } };
    for (const layer of router.stack) {
      if (layer.method === 'USE') { await layer.fns[0](req, res, () => {}); if (res.headersSent) break; }
      if (layer.method === method && layer.path === routePath) {
        for (const fn of layer.fns) { await fn(req, res, () => {}); if (res.headersSent) break; }
        break;
      }
    }
    return res;
  };

  const caps = await dispatch('GET', '/capabilities');
  assert.equal(caps.statusCode, 200);
  assert.ok(caps.payload.tasks.includes('survey-surface'), 'capabilities.tasks lists survey-surface');
  assert.ok(caps.payload.taskNotes['survey-surface'], 'capabilities.taskNotes documents survey-surface');

  // Before explore, drafting survey-surface on an unknown id fails cleanly with 422
  const refused = await dispatch('POST', '/tasks/draft', { task: 'survey-surface', surface: 'surf-999' });
  assert.equal(refused.statusCode, 422);
  assert.equal(refused.payload.error, 'plan_refused');
});
