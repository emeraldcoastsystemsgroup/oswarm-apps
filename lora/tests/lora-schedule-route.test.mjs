/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                    | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com   | Add route-level HTTP tests for the mounted /api/lora/schedule service router (createLoraScheduleRoutes) alongside manifest schedule wiring and zero-side-effect refusal assertions.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TOOLCHAIN = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(ROOT, '..', 'scripts', 'toolchain'));
const requireTool = createRequire(path.join(TOOLCHAIN, 'package.json'));
const express = requireTool('express');
const yaml = requireTool('js-yaml');

function loadCompiledBotLoraRoutes() {
  const prevLoad = Module._load;
  Module._load = function resolveCoreModule(name, parent, ...rest) {
    if (name === 'express') return express;
    if (name === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    if (name === '@/shared/services/database') return { runRuntimeSchemaBootstrap: async () => undefined };
    if (name === '@/shared/middleware/authz') return { getCaller: () => ({ sub: null }), getTrustedServiceUserSub: () => null };
    if (name === '@/shared/services/database/request-identity') {
      return { runWithRequestIdentity: (_id, fn) => fn(), runWithSystemIdentity: (fn) => fn(), getCurrentRequestIdentity: () => null };
    }
    if (name === '@/app/routes/remote-client-routes') {
      return { remoteClientRegistry: { listClients: () => [], enqueueTask: () => { throw new Error('unexpected worker dispatch'); } } };
    }
    return prevLoad.call(this, name, parent, ...rest);
  };
  try {
    return createRequire(import.meta.url)('../routes/bot-lora-routes.js');
  } finally {
    Module._load = prevLoad;
  }
}

const botLoraRoutes = loadCompiledBotLoraRoutes();
const manifest = yaml.load(fs.readFileSync(path.join(ROOT, 'oshal-app.yaml'), 'utf8'));

async function withScheduleServer(ctx, run) {
  const app = express();
  app.use(express.json());
  app.use('/api/lora/schedule', botLoraRoutes.createLoraScheduleRoutes(ctx));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('manifest wires /api/lora/schedule to createLoraScheduleRoutes and lora-autonomous-overnight to runLoraOvernightSchedule', () => {
  const route = manifest.routes.find((r) => r.mountPath === '/api/lora/schedule');
  assert.ok(route, '/api/lora/schedule route declared');
  assert.equal(route.module, 'routes/bot-lora-routes.js');
  assert.equal(route.factory, 'createLoraScheduleRoutes');
  assert.equal(route.auth, 'service');
  assert.equal(route.requiresContext, true);

  const schedule = manifest.schedules.find((s) => s.id === 'lora-autonomous-overnight');
  assert.ok(schedule, 'lora-autonomous-overnight schedule declared');
  assert.equal(schedule.target, 'service-route');
  assert.equal(schedule.runsAs, 'system');
  assert.equal(schedule.route, '/api/lora/schedule');
  assert.equal(schedule.handler, 'runLoraOvernightSchedule');
  assert.deepEqual(schedule.body, {});

  assert.equal(typeof botLoraRoutes.createLoraScheduleRoutes, 'function');
  assert.equal(typeof botLoraRoutes.runLoraOvernightSchedule, 'function');
});

test('POST /api/lora/schedule refuses direct HTTP invocation with 404 scheduler_only and zero side effects', async () => {
  const ctx = {
    pool: { query: () => { throw new Error('schedule HTTP route must not query SQL'); } },
    ticketService: { createTicket: () => { throw new Error('schedule HTTP route must not open tickets'); } },
  };
  await withScheduleServer(ctx, async (baseUrl) => {
    const plain = await fetch(`${baseUrl}/api/lora/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(plain.status, 404);
    assert.deepEqual(await plain.json(), { error: 'scheduler_only' });

    const triggered = await fetch(`${baseUrl}/api/lora/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-oshal-trigger': 'schedule', 'x-oshal-run-id': 'run-1' },
      body: JSON.stringify({ subject: 'cyclops' }),
    });
    assert.equal(triggered.status, 404);
    assert.deepEqual(await triggered.json(), { error: 'scheduler_only' });
  });
});

test('non-POST methods and subpaths on /api/lora/schedule are refused with 404 without touching SQL or tickets', async () => {
  const ctx = {
    pool: { query: () => { throw new Error('unexpected SQL query'); } },
    ticketService: { createTicket: () => { throw new Error('unexpected ticket create'); } },
  };
  await withScheduleServer(ctx, async (baseUrl) => {
    for (const [method, suffix] of [
      ['GET', ''],
      ['PUT', ''],
      ['DELETE', ''],
      ['POST', '/run'],
    ]) {
      const res = await fetch(`${baseUrl}/api/lora/schedule${suffix}`, { method });
      assert.equal(res.status, 404, `${method} /api/lora/schedule${suffix} must return 404`);
    }
  });
});

test('runLoraOvernightSchedule settles cleanly with zero autonomous characters without opening tickets or dispatching', async () => {
  const queries = [];
  const ctx = {
    pool: {
      query: async (sql) => {
        queries.push(sql);
        return { rows: [] };
      },
    },
    ticketService: { createTicket: () => { throw new Error('no ticket expected when zero characters are autonomous'); } },
  };
  const result = await botLoraRoutes.runLoraOvernightSchedule(ctx, {
    scheduleId: 'lora-autonomous-overnight',
    scheduledAtIso: '2026-11-28T02:00:00.000Z',
    body: {},
  });
  assert.equal(queries.length, 1);
  assert.match(queries[0], /WHERE autonomous IS TRUE AND owner_sub IS NOT NULL/);
  assert.deepEqual(result, { summary: 'LoRA overnight schedule: 0 started, 0 skipped or not ready.' });
});
