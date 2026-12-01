/* CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | 1.9.11: with no ctx.logger (the native kernel's route ctx has none) the line goes to the bridge's shared logger, @/shared/logger. */
/* CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Guard the tick's step timing (1.9.9): every tick logs exactly one info line, `operations_tick_steps`, naming each step's milliseconds in order from the sources read to the last phone message, also when every step fails and when the sources read itself throws; a logger that throws never changes the tick's result. Production 2026-11-30 ran Roger's tick 41-62 s a minute and the bridge kept only the first and last 50 statements, so no step could be named as the cost. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { processingTick, reportSteps } = require('../routes/processing-tick.js');

/** A store that refuses every statement, the way a lost connection does. */
const refusing = () => ({ query: async () => { throw Object.assign(Error('store unavailable'), { code: '08006' }); }, connect: async () => { throw Object.assign(Error('store unavailable'), { code: '08006' }); } });
const capture = () => { const lines = []; return { lines, logger: { info: (fields, message) => lines.push({ fields, message }) } }; };

test('a tick whose every step fails still logs each step with its milliseconds, once', async () => {
  const { lines, logger } = capture();
  const tick = await processingTick({ pool: refusing(), logger }, null, 'owner-1', async () => []);
  assert.ok(tick.failed > 0, 'the failing steps are counted');
  assert.equal(lines.length, 1);
  const [{ fields, message }] = lines;
  assert.equal(message, 'Operations processing tick steps');
  assert.equal(fields.event, 'operations_tick_steps');
  assert.ok(Number.isInteger(fields.totalMs) && fields.totalMs >= 0);
  const steps = fields.steps.split(', ').map((entry) => entry.replace(/ \d+$/, ''));
  assert.equal(steps[0], 'sources');
  for (const name of ['the silence watch', 'the phone message', 'phone mark']) assert.ok(steps.includes(name), name + ' is timed');
  assert.ok(fields.steps.split(', ').every((entry) => /^[a-z][a-z ]* \d+$/.test(entry)), fields.steps);
});

test('a sources read that throws still logs what was timed before the tick fails', async () => {
  const { lines, logger } = capture();
  await assert.rejects(processingTick({ pool: refusing(), logger }, null, 'owner-1', async () => { throw Error('sources unavailable'); }), /sources unavailable/);
  assert.equal(lines.length, 1);
  assert.match(lines[0].fields.steps, /^sources \d+$/);
});

test('a logger that throws, or none, never changes the tick', async () => {
  const quiet = await processingTick({ pool: refusing() }, null, 'owner-1', async () => []);
  const loud = await processingTick({ pool: refusing(), logger: { info: () => { throw Error('log rail down'); } } }, null, 'owner-1', async () => []);
  assert.equal(loud.failed, quiet.failed);
  assert.doesNotThrow(() => reportSteps({ logger: { info: () => { throw Error('down'); } } }, [['sources', 1]], Date.now()));
});

test('with no ctx.logger the line goes to the native bridge\'s shared logger', async () => {
  const Module = require('node:module'), load = Module._load, lines = [];
  Module._load = function (request, ...rest) {
    if (request === '@/shared/logger') return { createChildLogger: (fields) => ({ info: (f, m) => lines.push({ fields: { ...fields, ...f }, message: m }) }) };
    return load.call(this, request, ...rest);
  };
  try {
    const fresh = require.resolve('../routes/processing-tick.js');
    delete require.cache[fresh];
    const { processingTick: tick } = require('../routes/processing-tick.js');
    await tick({ pool: refusing() }, null, 'owner-1', async () => []);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].fields.module, 'operations-tick');
    assert.equal(lines[0].fields.event, 'operations_tick_steps');
    assert.match(lines[0].fields.steps, /^sources \d+, the silence watch \d+/);
  } finally { Module._load = load; delete require.cache[require.resolve('../routes/processing-tick.js')]; }
});
