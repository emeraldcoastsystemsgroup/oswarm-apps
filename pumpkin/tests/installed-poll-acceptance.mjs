#!/usr/bin/env node
/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise native Pumpkin pairing, poll relay, Stop and saved-line persistence without a projector/provider; clean the exact fixture row and verify idle room expiry.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CASE_ID = 'pumpkin:installed-poll-relay';
const wait = ms => new Promise(done => setTimeout(done, ms));

function client(base, token) {
  return async (method, path, body) => {
    const url = new URL(path, base); assert.equal(url.origin, new URL(base).origin);
    const response = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };
}

async function requireBody(call, method, path, body, status = 200) {
  const response = await call(method, path, body);
  assert.equal(response.status, status, method + ' ' + path + ' returned ' + response.status);
  return response.body;
}

async function relay(call, resources, directory) {
  const registered = await requireBody(call, 'POST', '/api/pumpkin/rooms/register', { label: resources.label });
  assert.equal(registered.transport, 'poll');
  assert.ok(registered.room && typeof registered.token === 'string' && registered.token.length > 10);
  Object.assign(resources, { room: registered.room, pairing: registered.token });
  await writeFile(join(directory, 'recovery.private.json'), JSON.stringify(resources), { mode: 0o600 });
  const query = '/api/pumpkin/rooms/poll?room=' + encodeURIComponent(resources.room) + '&client=' + resources.client;
  const initial = await requireBody(call, 'GET', query); assert.deepEqual(initial.events, []);
  await requireBody(call, 'POST', '/api/pumpkin/rooms/say',
    { room: resources.room, token: 'unpaired-media-review-token', text: resources.text }, 403);
  const delivered = await requireBody(call, 'POST', '/api/pumpkin/rooms/say',
    { room: resources.room, token: resources.pairing, text: resources.text });
  assert.equal(delivered.listeners, 1);
  await requireBody(call, 'POST', '/api/pumpkin/rooms/stop', { room: resources.room, token: resources.pairing });
  const received = await requireBody(call, 'GET', query + '&after=' + initial.cursor);
  assert.deepEqual(received.events.map(value => value.type), ['speak', 'stop']);
  assert.equal(received.events[0].say, resources.text); assert.equal(received.events[0].mimic, true);
  const rows = (await requireBody(call, 'GET', '/api/pumpkin/responses')).responses;
  const owned = rows.filter(value => value.say === resources.text);
  assert.equal(owned.length, 1); resources.response = owned[0].id;
  await writeFile(join(directory, 'recovery.private.json'), JSON.stringify(resources), { mode: 0o600 });
  assert.equal(owned[0].source, 'mimic');
  await requireBody(call, 'POST', '/api/pumpkin/rooms/stop',
    { room: resources.room, token: 'unpaired-media-review-token' }, 403);
  return { transport: registered.transport, wrongPairingStatus: 403, listeners: delivered.listeners,
    events: received.events, savedResponse: resources.response, savedSource: owned[0].source };
}

async function cleanup(call, resources) {
  const errors = [];
  try {
    const current = (await requireBody(call, 'GET', '/api/pumpkin/responses')).responses;
    const own = current.filter(value => value.say === resources.text);
    assert.ok(own.length <= 1);
    for (const row of own) {
      if (resources.response) assert.equal(row.id, resources.response);
      assert.equal((await requireBody(call, 'DELETE', '/api/pumpkin/responses/' + row.id)).deleted, true);
    }
    const remaining = (await requireBody(call, 'GET', '/api/pumpkin/responses')).responses;
    assert.equal(remaining.some(value => value.say === resources.text), false);
    for (const id of resources.baseline) assert.ok(remaining.some(value => value.id === id), 'baseline response remains');
  } catch { errors.push('exact synthetic response cleanup or baseline preservation'); }
  if (resources.room) {
    try {
      const deadline = Date.now() + 125000;
      for (;;) {
        const rooms = (await requireBody(call, 'GET', '/api/pumpkin/rooms')).rooms;
        if (!rooms.some(value => value.room === resources.room)) break;
        assert.ok(Date.now() < deadline, 'idle fixture room must expire');
        await wait(2000);
      }
      await requireBody(call, 'GET', '/api/pumpkin/rooms/poll?room=' + encodeURIComponent(resources.room) + '&client=' + resources.client, undefined, 409);
    } catch { errors.push('idle fixture room expiry'); }
  }
  return errors;
}

/**
 * @description Test native operator-scoped text relay without a projector, speech, model, physical device or new identity.
 * @param {object} options Same-origin base, existing authorized credential and private proof root.
 * @returns {Promise<object>} Real poll events, saved-response evidence and exact fixture cleanup.
 */
export async function runInstalledPumpkin({ base, token, output }) {
  const origin = new URL(base);
  assert.ok(origin.protocol === 'https:' || origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname));
  assert.ok(!origin.username && !origin.password && !origin.search && !origin.hash && origin.pathname === '/');
  base = origin.origin; assert.ok(token && output);
  await mkdir(output, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(resolve(output), 'pumpkin-installed-'));
  const call = client(base, token), id = randomUUID();
  const resources = { label: 'Media Review Pumpkin ' + id, text: 'Media Review Pumpkin relay ' + id, client: randomUUID(), baseline: [] };
  const result = { case: CASE_ID, state: 'fail', output: directory, cleanupErrors: [] };
  let admitted = false;
  try {
    const before = (await requireBody(call, 'GET', '/api/pumpkin/responses')).responses;
    assert.ok(before.length < 10, 'keep this fixture far below the forty-row unpinned retention bound');
    resources.baseline = before.map(value => value.id); admitted = true;
    assert.equal(before.some(value => value.say === resources.text), false);
    result.evidence = await relay(call, resources, directory);
  } catch (error) { result.failure = String(error.message).replaceAll(token, '[redacted]'); }
  if (admitted) result.cleanupErrors.push(...await cleanup(call, resources));
  if (!result.failure && !result.cleanupErrors.length) result.state = 'pass';
  if (!result.cleanupErrors.length) await unlink(join(directory, 'recovery.private.json')).catch(() => {});
  result.boundary = 'Actual native HTTP under existing operator authority. One unique room and synthetic saved line; the poll clients are the entire projector fixture. No actual projector browser, TTS, model/provider, physical output, service-secret bypass or person/role grant.';
  await writeFile(join(directory, 'result.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.ok(process.argv.includes('--execute'), 'Explicit --execute required.');
  const env = process.env;
  const result = await runInstalledPumpkin({ base: env.OSHAL_PUMPKIN_ACCEPTANCE_BASE_URL || 'http://127.0.0.1:38788',
    token: env.OSHAL_PUMPKIN_ACCEPTANCE_TOKEN, output: env.OSHAL_PUMPKIN_ACCEPTANCE_OUTPUT });
  process.stdout.write('RESULT ' + JSON.stringify(result) + '\n'); process.exitCode = result.state === 'pass' ? 0 : 1;
}
