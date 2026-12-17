'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'sat-ops.html'), 'utf8');

test('the register form starts empty under a label naming it as a new satellite', () => {
  const input = /<input id="catId"[^>]*>/.exec(html);
  assert.ok(input, 'the sat id field is on the page');
  assert.doesNotMatch(input[0], /\bvalue=/, 'no prefilled id reads as a satellite on screen');
  assert.match(html, /<label for="catId">New satellite id<\/label>/);
  assert.match(html, /<label for="catTle">two-line element set/);
});

test('Register TLE with the empty field still refuses and sends nothing', async () => {
  const start = html.indexOf("$('catAdd').onclick = async () => {");
  const end = html.indexOf('\n};', start) + 3;
  assert.ok(start > 0 && end > start);
  const els = { catAdd: {}, catId: { value: '' }, catTle: { value: '1 25544U ...\n2 25544 ...' } };
  const toasts = [], calls = [];
  new Function('$', 'toast', 'api', 'refreshCatalog', html.slice(start, end))((id) => els[id], (m, bad) => toasts.push([m, bad]), async (...a) => { calls.push(a); }, async () => {});
  await els.catAdd.onclick();
  assert.deepEqual(toasts, [['sat id and TLE are required', true]]);
  assert.equal(calls.length, 0);
});
