import test from 'node:test';
import assert from 'node:assert/strict';
import { runInEngine } from './video-edit-engine.fixture.mjs';

test('the compiled upload inspector accepts and refuses real media under the runtime image\'s ffprobe', () => {
  const run = runInEngine('tests/video-editor-media.engine.mjs', { minimumTests: 7 });
  assert.equal(run.counts.pass, run.counts.tests);
  console.log(JSON.stringify({ engine: 'video-editor-media', image: run.image, container: run.container, inner: run.counts }));
});
