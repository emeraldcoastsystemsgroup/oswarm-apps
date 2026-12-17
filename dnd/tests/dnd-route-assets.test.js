
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { createDndRoutes } = require('../routes/dnd-routes');

const root = path.join(__dirname, '..');
const scripts = [
  'spellcasting.js', 'engine.js', 'leads.js', 'cutaway-beats.js', 'table-runtime.js', 'table-voice.js', 'table-dice.js', 'table-presentation.js', 'table-turns.js', 'table-combat-narration.js', 'table-automation.js',
  'table-outcomes.js', 'table-cutaway-beats.js', 'table-story.js', 'table-character-sheet.js', 'table-seats.js', 'table-playback.js', 'table-immersive.js', 'table-dock.js', 'table-screens.js',
];

/** @description Invoke a public asset route and wait for its callback response. */
function request(router, url) {
  return new Promise((resolve, reject) => {
    const headers = {};
    const res = {
      statusCode: 0,
      setHeader(name, value) { headers[String(name).toLowerCase()] = value; },
      end(value) { resolve({ status: this.statusCode, headers, body: String(value || '') }); },
    };
    Promise.resolve(router({ method: 'GET', url }, res,
      () => reject(new Error('route unexpectedly fell through')))).catch(reject);
  });
}

test('every tabletop script is served as uncached JavaScript', async () => {
  const router = createDndRoutes({ appPackageDir: root });
  for (const file of scripts) {
    const response = await request(router, `/${file}`);
    assert.equal(response.status, 200, file);
    assert.match(response.headers['content-type'], /^application\/javascript/, file);
    assert.equal(response.headers['cache-control'], 'no-store', file);
    assert.ok(response.body.length > 100, `${file} must not be empty`);
  }
});

test('table inlines the same classic scripts in exact dependency order', async () => {
  const router = createDndRoutes({ appPackageDir: root });
  const response = await request(router, '/table');
  assert.equal(response.status, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  let previous = -1;
  for (const file of scripts) {
    const marker = `data-dnd-source="${file}"`;
    const index = response.body.indexOf(marker);
    assert.ok(index > previous, `${file} must follow its dependency`);
    assert.ok(response.body.includes(fs.readFileSync(path.join(root, 'ui', file), 'utf8')), `${file} source must remain intact`);
    assert.doesNotMatch(response.body, new RegExp(`<script src="/api/dnd/${file.replace('.', '\\.')}"`));
    previous = index;
  }
});

test('served tactical automation keeps rules local and delegates only prose', async () => {
  const router = createDndRoutes({ appPackageDir: root });
  const response = await request(router, '/table-automation.js');
  assert.equal(response.status, 200);
  assert.doesNotMatch(response.body, /dmResolve\s*\(|api\s*\(\s*['"]\/dm['"]/);
  assert.match(response.body, /presentCombatDie\(outcome\.text, null, outcome\.rollEvent\)/);
  assert.match(response.body, /await presentPhase\(spoken\.text, tacticalReadMs\(spoken\.text\), false, null, tacticalDeadlineMs\(spoken\.text\)\)/);
  assert.match(response.body, /requestDungeonMasterCombatNarration\(current, outcome\)/);
  assert.doesNotMatch(response.body, /api\(['"]\/chat['"]/);
});
