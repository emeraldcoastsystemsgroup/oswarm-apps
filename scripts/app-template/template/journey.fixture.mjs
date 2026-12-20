import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createPlantHandlers } from '../routes/handlers.mjs';
import { createPlantService } from '../routes/model.mjs';
import { html } from '../routes/surface.mjs';

const root = mkdtempSync(path.join(os.tmpdir(), 'plant-journey-'));
after(() => rmSync(root, { recursive: true, force: true }));
const alice = { id: 'synthetic-alice', tenant: 'synthetic-home', kind: 'person', state: 'active' };
const bob = { ...alice, id: 'synthetic-bob' };
const otherTenant = { ...alice, tenant: 'synthetic-other-home' };
const fernId = '11111111-1111-4111-8111-111111111111';
const mintId = '22222222-2222-4222-8222-222222222222';
const orchidId = '33333333-3333-4333-8333-333333333333';
let now = '2030-03-01';

// This is a file-backed stand-in for the admitted host API, not an installed-kernel isolation proof.
function fixtureContext(actor) {
  const file = path.join(root, Buffer.from(JSON.stringify([actor.tenant, actor.id])).toString('hex') + '.json');
  const read = () => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  return { store: {
    async query(collection) {
      assert.ok(['plants', 'waterings'].includes(collection));
      return Object.values(read()[collection] || {});
    },
    async put(collection, id, body) {
      assert.ok(['plants', 'waterings'].includes(collection));
      const state = read();
      state[collection] ||= {};
      state[collection][id] = structuredClone(body);
      writeFileSync(file, JSON.stringify(state), { mode: 0o600 });
    },
  } };
}
async function invoke(handlers, operation, principal, body, query = {}) {
  const response = { statusCode: 200, headers: {},
    status(code) { this.statusCode = code; return this; },
    setHeader(key, value) { this.headers[key] = value; },
    json(value) { this.body = value; return this; },
    type(value) { this.contentType = value; return this; },
    send(value) { this.body = value; return this; },
  };
  await handlers[operation]({ principal, body, query }, response);
  return response;
}
const options = { today: () => now, id: () => fernId };

test('add, Watered today, due boundary, append log and reopen preserve the actual saved plant', async () => {
  const ids = [fernId, mintId, orchidId];
  const handlers = createPlantHandlers(fixtureContext(alice), { ...options, id: () => ids.shift() });
  const added = await invoke(handlers, 'add', alice, { name: 'Fern', intervalDays: 3 });
  assert.equal(added.statusCode, 201);
  assert.equal(added.body.id, fernId);
  let state = (await invoke(handlers, 'list', alice)).body;
  assert.equal(state.plants[0].due, true);
  assert.equal(state.plants[0].lastWateredOn, null);
  assert.equal((await invoke(handlers, 'add', alice, { name: 'Mint', intervalDays: 5 })).statusCode, 201);
  assert.equal((await invoke(handlers, 'add', alice, {
    name: 'Orchid', intervalDays: 10, lastWateredOn: '2030-02-27',
  })).statusCode, 201);
  await invoke(handlers, 'water', alice, { plantId: fernId });
  await invoke(handlers, 'water', alice, { plantId: fernId });
  // Construct a new handler and reopen a freshly read file-backed store; no application state is reused.
  const reopened = createPlantHandlers(fixtureContext(alice), options);
  state = (await invoke(reopened, 'list', alice)).body;
  assert.deepEqual(state.plants.map(plant => plant.name), ['Fern', 'Mint', 'Orchid']);
  assert.deepEqual(state.plants[0].wateredOn, ['2030-03-01']);
  assert.equal(state.plants[0].dueOn, '2030-03-04');
  now = '2030-03-03';
  assert.deepEqual((await invoke(reopened, 'due', alice)).body.plants.map(plant => plant.id), [mintId]);
  now = '2030-03-04';
  assert.deepEqual((await invoke(reopened, 'due', alice)).body.plants.map(plant => plant.id), [fernId, mintId]);
  await invoke(reopened, 'water', alice, { plantId: fernId });
  state = (await invoke(createPlantHandlers(fixtureContext(alice), options), 'list', alice)).body;
  assert.deepEqual(state.plants[0].wateredOn, ['2030-03-01', '2030-03-04']);
  assert.equal(state.plants[0].due, false);
  assert.equal(state.plants[0].dueOn, '2030-03-07');
});

test('separate admitted people and tenants cannot list or water the saved plant', async () => {
  const owner = { ...alice, id: 'synthetic-isolation-owner' };
  const otherPerson = { ...bob, id: 'synthetic-isolation-other' };
  const sameIdOtherTenant = { ...otherTenant, id: owner.id };
  await createPlantService(fixtureContext(owner), options).add(owner, { name: 'Fern' });
  for (const actor of [otherPerson, sameIdOtherTenant]) {
    const handlers = createPlantHandlers(fixtureContext(actor), options);
    assert.deepEqual((await invoke(handlers, 'list', actor)).body.plants, []);
    assert.equal((await invoke(handlers, 'water', actor, { plantId: fernId })).statusCode, 404);
  }
  const handlers = createPlantHandlers(fixtureContext(otherPerson), { ...options, id: () => mintId });
  await invoke(handlers, 'add', otherPerson, { name: 'Mint' });
  assert.equal((await invoke(handlers, 'list', otherPerson)).body.plants[0].name, 'Mint');
  assert.deepEqual((await createPlantService(fixtureContext(owner), options).list(owner)).plants.map(p => p.name), ['Fern']);
});

test('a saved initial watering date follows calendar days across a leap day', async () => {
  const owner = { ...alice, id: 'synthetic-calendar-owner' };
  const fixed = { today: () => '2032-02-29', id: () => fernId };
  const service = createPlantService(fixtureContext(owner), fixed);
  await service.add(owner, { name: 'Orchid', intervalDays: 2, lastWateredOn: '2032-02-28' });
  const plant = (await service.list(owner)).plants[0];
  assert.equal(plant.dueOn, '2032-03-01');
  assert.equal(plant.due, false);
  assert.deepEqual(plant.wateredOn, ['2032-02-28']);
});

test('owner selectors, non-person callers, bad dates and malformed writes fail without changing data', async () => {
  const handlers = createPlantHandlers(fixtureContext(alice), options);
  const before = await createPlantService(fixtureContext(alice), options).list(alice);
  for (const principal of [null, { ...alice, kind: 'service' }, { ...alice, state: 'disabled' }]) {
    assert.equal((await invoke(handlers, 'list', principal)).statusCode, 403);
    assert.equal((await invoke(handlers, 'add', principal, { name: 'Hidden' })).statusCode, 403);
    assert.equal((await invoke(handlers, 'app', principal)).statusCode, 403);
  }
  for (const body of [
    { name: 'Hidden', owner: bob.id }, { name: '' }, { name: 'Hidden', intervalDays: 0 },
    { name: 'Hidden', intervalDays: 1.5 }, { name: 'Hidden', intervalDays: null },
    { name: 'Hidden', lastWateredOn: null }, { name: 'Hidden', lastWateredOn: '2030-02-30' },
    { name: 'Hidden', lastWateredOn: '2031-01-01' },
  ]) assert.equal((await invoke(handlers, 'add', alice, body)).statusCode, 400);
  assert.equal((await invoke(handlers, 'list', alice, undefined, { owner: bob.id })).statusCode, 400);
  assert.equal((await invoke(handlers, 'water', alice, { plantId: fernId, owner: bob.id })).statusCode, 400);
  assert.equal((await invoke(handlers, 'water', alice, { plantId: { toString: 'invalid' } })).statusCode, 400);
  assert.deepEqual(await createPlantService(fixtureContext(alice), options).list(alice), before);
});

test('foreign records are excluded even by a misbound fixture; host refusal stays unavailable', async () => {
  const owner = { ...alice, id: 'synthetic-misbound-owner' };
  await createPlantService(fixtureContext(owner), options).add(owner, { name: 'Fern' });
  const misbound = createPlantHandlers(fixtureContext(owner), options);
  assert.deepEqual((await invoke(misbound, 'list', bob)).body.plants, []);
  assert.equal((await invoke(misbound, 'water', bob, { plantId: fernId })).statusCode, 404);
  let writes = 0;
  const unavailable = createPlantHandlers({ store: {
    async query() { throw new Error('fixture store refusal'); },
    async put() { writes += 1; throw new Error('fixture store refusal'); },
  } }, options);
  assert.equal((await invoke(unavailable, 'list', alice)).statusCode, 503);
  assert.equal((await invoke(unavailable, 'water', alice, { plantId: fernId })).statusCode, 503);
  assert.equal((await invoke(unavailable, 'add', alice, { name: 'Not saved' })).statusCode, 503);
  assert.equal(writes, 1);
  assert.throws(() => createPlantHandlers({}), /private store required/);
});

test('the admitted app serves the one-screen journey and its script parses without HTML interpolation of records', async () => {
  const response = await invoke(createPlantHandlers(fixtureContext(alice), options), 'app', alice);
  assert.equal(response.body, html);
  assert.match(html, /Add plant/);
  assert.match(html, /Watered today/);
  assert.match(html, /Watering log/);
  assert.match(html, /credentials: 'same-origin'/);
  assert.doesNotMatch(html, /innerHTML|localStorage|sessionStorage|createObjectURL/);
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  assert.equal(response.headers['Cache-Control'], 'private, no-store');
});
