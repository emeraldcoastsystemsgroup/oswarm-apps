/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Check that the installed render client polls once at a time and does not repaint after cancellation.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Recover only the newest matching render and ignore a superseded lookup.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { RenderClient, renderStatus } from '../tools/render-client.mjs';

const receipt = (state = 'rendering') => ({
  id: randomUUID(), project: randomUUID(), revision: 1, documentSha256: 'a'.repeat(64),
  state, format: 'mp4', frames: 30, completedFrames: 2, maxSide: 320,
});
const response = render => ({ ok: true, json: async () => ({ render }) });

test('MEDIA-MOTION-RENDER-POLL-001 holds at most one automatic status read', async t => {
  const current = receipt(), changes = [];
  const client = new RenderClient(value => changes.push(value));
  client.record = current;
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const fetch = t.mock.method(globalThis, 'fetch', () => held);
  const first = client.poll();
  assert.equal(await client.poll(), undefined);
  assert.equal(await client.poll(), undefined);
  assert.equal(fetch.mock.callCount(), 1);
  release(response(current));
  await first;
  assert.deepEqual(changes, [current]);
  await client.poll();
  assert.equal(fetch.mock.callCount(), 2);
});

test('a status response started before cancel cannot repaint a cancelled render', async t => {
  const current = receipt(), client = new RenderClient();
  client.record = current;
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  t.mock.method(globalThis, 'fetch', path => path.endsWith('/cancel')
    ? Promise.resolve(response({ ...current, state: 'cancelled' })) : delayed);
  const status = client.status();
  assert.equal((await client.cancel()).state, 'cancelled');
  release(response(current));
  await status;
  assert.equal(client.record.state, 'cancelled');
});


test('a timeout at the smallest size directs the user to a shorter work area', () => {
  const timedOut = { ...receipt('failed'), error: 'motion_export_timeout' };
  assert.match(renderStatus(timedOut), /2 of 30 frames.*shorter work area/);
  assert.doesNotMatch(renderStatus(timedOut), /smaller output size/);
  assert.match(renderStatus({ ...timedOut, maxSide: 720 }), /smaller output size/);
});

test('restore reads the newest receipt for the exact saved project, revision and composition', async t => {
  const latest = { ...receipt(), compId: '9', revision: 7 };
  const changes = [];
  const client = new RenderClient(value => changes.push(value));
  const jobs = [
    { ...latest, project: randomUUID() },
    { ...latest, revision: 8 },
    { ...latest, compId: '10' },
    latest,
    { ...latest, id: randomUUID() },
  ];
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ jobs }) }));
  await client.restore(latest, () => true);
  await client.restore(latest, () => true);
  assert.equal(fetch.mock.callCount(), 1);
  const [path, options] = fetch.mock.calls[0].arguments;
  assert.equal(path, '/api/motion-studio/render-jobs');
  assert.equal(options.method ?? 'GET', 'GET');
  assert.deepEqual(changes, [latest]);
  assert.equal(client.record, latest);
});

test('an earlier lookup cannot repaint the receipt or release the current lookup', async t => {
  const first = { ...receipt(), compId: '9' };
  const next = { ...first, id: randomUUID(), revision: 2 };
  const replies = [];
  const changes = [];
  const client = new RenderClient(value => changes.push(value));
  const fetch = t.mock.method(globalThis, 'fetch', () => new Promise(resolve => replies.push(resolve)));
  const beforeNavigation = client.restore(first, () => true);
  const afterNavigation = client.restore(next, () => true);
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true);
  replies[0]({ ok: true, json: async () => ({ jobs: [first] }) });
  await beforeNavigation;
  assert.equal(client.restoring, true);
  assert.deepEqual(changes, []);
  replies[1]({ ok: true, json: async () => ({ jobs: [next] }) });
  await afterNavigation;
  assert.equal(client.restoring, false);
  assert.deepEqual(changes, [next]);
});
