'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PKG = path.resolve(__dirname, '..');
const { PART_LIST, parsePartListQuery, partMatchScore, partSummary, selectParts } = require(path.join(PKG, 'routes', 'part-list.js'));
/** The kernel's bound on what one application reply shows a model (oshald package_api_tools.rs MAX_OBSERVATION). */
const KERNEL_OBSERVATION_BYTES = 64 * 1024;
const observation = (body) => JSON.stringify({ status: 200, body });

const feature = (i) => ({ id: `f${i}-0000-4000-8000-000000000000`, type: 'boss', label: `Feature ${i}`, enabled: true, params: { axis: 'z', diameter: 10, from: 33, height: 20, x: -18, y: 0 } });
function part(i, title, extra = {}) {
  const features = Array.from({ length: 11 }, (_, n) => feature(n));
  return {
    model_id: `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`, owner_sub: 'owner', title,
    base: { kind: 'cylinder', diameter: 50, height: 5 }, features, revision: 1, state: 'built',
    report: { extentsMm: { size: [50.0000002, 50.0000002, 106.0000001], min: [-25, -25, 0], max: [25, 25, 106] }, volumeMm3: 88914.849, massG: 110.254, valid: true, faces: 61, edges: 155, vertices: 96, surfaceAreaMm2: 14713.721, centerOfMassMm: [0, -0.4, 36.1], densityGcm3: 1.24 },
    feature_status: features.map((f, index) => ({ id: f.id, index, ms: 40, ok: true })), failure_reason: null,
    source: {}, settings: {}, created_at: `2026-12-${String(1 + (i % 18)).padStart(2, '0')}T00:00:00Z`, updated_at: `2026-12-18T${String(i % 24).padStart(2, '0')}:00:00Z`, ...extra,
  };
}
/** 37 parts, newest first as the store reads them; Santa is the newest. */
const PARTS = [part(0, 'Santa Claus'), part(1, 'Untitled part'), ...Array.from({ length: 35 }, (_, i) => part(i + 2, i % 3 ? `Bracket ${i}` : 'Centre plate (top and bottom)'))];

test('no parameters answers every part, full, as before', () => {
  const query = parsePartListQuery({});
  assert.deepEqual(query, { q: '', summary: false, limit: null, offset: 0 });
  const { page, total, nextOffset } = selectParts(PARTS, query);
  assert.equal(page.length, 37); assert.equal(total, 37); assert.equal(nextOffset, null);
});

test("a typo'd name finds the part first; the start of an id finds that part alone", () => {
  for (const q of ['sant clause', 'Santa', 'SANTA CLAUS', 'claus']) {
    const { page } = selectParts(PARTS, parsePartListQuery({ q, view: 'summary' }));
    assert.equal(page[0].title, 'Santa Claus', q);
  }
  assert.equal(partMatchScore({ model_id: 'x', title: 'Centre plate' }, 'center plate') > 0, true, 'centre/center are one swap apart');
  const brackets = [{ model_id: 'b17', title: 'Bracket 17' }, { model_id: 'b7', title: 'Bracket 7' }, { model_id: 'c', title: 'Cover' }];
  assert.deepEqual(selectParts(brackets, parsePartListQuery({ q: 'brakcet 7' })).page.map((m) => m.model_id), ['b7', 'b17'], 'a swapped pair still matches; the exact word wins');
  assert.equal(partMatchScore({ model_id: 'x', title: 'Untitled part' }, 'santa'), 0);
  const byId = selectParts(PARTS, parsePartListQuery({ q: PARTS[5].model_id.slice(0, 8), view: 'summary' }));
  assert.deepEqual(byId.page.map((m) => m.model_id), [PARTS[5].model_id]);
  assert.equal(selectParts(PARTS, parsePartListQuery({ q: 'gearbox housing' })).total, 0);
});

test('a summary page carries total and nextOffset; the next page continues it', () => {
  const first = selectParts(PARTS, parsePartListQuery({ view: 'summary' }));
  assert.equal(first.page.length, PART_LIST.defaultSummaryLimit); assert.equal(first.total, 37); assert.equal(first.nextOffset, 25);
  const second = selectParts(PARTS, parsePartListQuery({ view: 'summary', offset: '25' }));
  assert.equal(second.page.length, 12); assert.equal(second.nextOffset, null);
  assert.equal(second.page[0].model_id, PARTS[25].model_id);
});

test('bad values are refused with the reason', () => {
  for (const raw of [{ limit: '0' }, { view: 'summary', limit: '51' }, { limit: 'ten' }, { offset: '-1' }, { q: ['a', 'b'] }, { view: 'everything' }, { q: 'x'.repeat(121) }]) {
    assert.throws(() => parsePartListQuery(raw), RangeError, JSON.stringify(raw).slice(0, 60));
  }
});

test('a summary row names what tells parts apart, in plain numbers', () => {
  const row = partSummary(PARTS[0]);
  assert.deepEqual(row, { model_id: PARTS[0].model_id, title: 'Santa Claus', state: 'built', revision: 1, base_kind: 'cylinder', feature_count: 11,
    size_mm: [50, 50, 106], volume_mm3: 88915, mass_g: 110.3, valid: true, failure_reason: null, created_at: PARTS[0].created_at, updated_at: PARTS[0].updated_at });
});

test("the old whole list overflowed the kernel's observation; the largest summary page fits it", () => {
  const whole = observation({ models: PARTS });
  assert.ok(whole.length > KERNEL_OBSERVATION_BYTES, `37 whole parts are ${whole.length} bytes`);
  const long = Array.from({ length: 80 }, (_, i) => part(i, `${'Long descriptive part name '.repeat(8).slice(0, 199)}${i}`, { failure_reason: 'x'.repeat(2000) }));
  const query = parsePartListQuery({ view: 'summary', limit: String(PART_LIST.maxSummaryLimit) });
  const { page, total, nextOffset } = selectParts(long, query);
  const body = observation({ models: page.map(partSummary), total, offset: 0, limit: query.limit, nextOffset, q: null, more: '30 more part(s): read again with offset 50, or search by name with q.' });
  assert.ok(body.length < KERNEL_OBSERVATION_BYTES, `a full summary page of 200-character names is ${body.length} bytes`);
});

function loadPageParts() {
  const AppView = { active: () => true }; // an audience view is active, so the full studio does not boot
  const window = { AppView };
  vm.runInNewContext(fs.readFileSync(path.join(PKG, 'tools', 'cad-studio.js'), 'utf8'), { window, AppView, document: {}, location: { search: '' }, URLSearchParams, Date, Map, Number, String });
  return window.CadStudioParts;
}

test('after a turn the screen picks the part the concierge made or changed, never the open one', () => {
  const { partChangedByTurn } = loadPageParts();
  const before = new Map([['untitled', '2026-12-19T00:16:32Z'], ['old', '2026-11-30T00:00:00Z']]);
  const made = [{ model_id: 'santa', title: 'Santa Claus', updated_at: '2026-12-19T00:18:25Z' }, { model_id: 'untitled', updated_at: '2026-12-19T00:16:32Z' }, { model_id: 'old', updated_at: '2026-11-30T00:00:00Z' }];
  assert.equal(partChangedByTurn(before, made, 'untitled').model_id, 'santa', 'a part the turn made');
  const changed = [{ model_id: 'untitled', updated_at: '2026-12-19T00:16:32Z' }, { model_id: 'old', updated_at: '2026-12-19T01:00:00Z' }];
  assert.equal(partChangedByTurn(before, changed, 'untitled').model_id, 'old', 'a listed part the turn changed');
  assert.equal(partChangedByTurn(before, [{ model_id: 'untitled', updated_at: '2026-12-19T02:00:00Z' }, made[2]], 'untitled'), null, 'only the open part changed');
  assert.equal(partChangedByTurn(before, made.slice(1), 'untitled'), null, 'nothing changed');
  assert.equal(partChangedByTurn(new Map(), [made[0]], undefined).model_id, 'santa', 'no part was open');
});
