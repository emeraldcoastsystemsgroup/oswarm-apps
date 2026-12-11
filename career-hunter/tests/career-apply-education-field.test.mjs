/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.12 (Coinbase's Greenhouse Education block, 2026-12-11): a school the record keeps with no field takes the field its degree's words name (the words after the degree; Business Administration for an MBA), a degree that names none keeps none, and Greenhouse's Start date year and End date year take the school's years. Red before: every field read null, so Discipline came to him, and the year boxes were his too.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const packet = require('../lib/career-apply-packet.js');
const greenhouse = require('../lib/apply-profiles/greenhouse.json');

test('a school with no field takes the field its own degree names, and nothing else is guessed', () => {
  const schools = packet.education({ education: [
    { school: 'State University', degree: 'BS Computer Science & Computer Engineering', start: '1998', end: '2002' },
    { school: 'Example College', degree: 'MBA', start: '2004', end: '2006' },
    { school: 'Example Institute', degree: 'Bachelor of Science in Nursing' },
    { school: 'Example Academy', degree: 'Certificate' },
    { school: 'Kept University', degree: 'BS Physics', field: 'Applied Physics' },
  ] });
  assert.deepEqual(schools.map((one) => one.field), ['Computer Science & Computer Engineering', 'Business Administration', 'Nursing', null, 'Applied Physics']);
  assert.deepEqual(schools.map((one) => one.degree), ['BS Computer Science & Computer Engineering', 'MBA', 'Bachelor of Science in Nursing', 'Certificate', 'BS Physics'], 'the degree is kept as written');
});

test('Greenhouse’s education block takes the school’s years by their own labels, and no month label', () => {
  const fields = greenhouse.groups.find((group) => group.facts === 'education').fields;
  assert.equal(fields['Start date year'], 'start');
  assert.equal(fields['End date year'], 'end');
  assert.equal(fields.Discipline, 'field');
  assert.ok(!Object.keys(fields).some((label) => /month/i.test(label)), 'a month the record does not hold is never filled from a year');
});
