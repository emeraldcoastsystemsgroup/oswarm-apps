/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.13 (Coinbase's Greenhouse form, 2026-11-29 and 30: its Employment block's Company name, Title, Start date month and End date month waited on cards, and its End date year took the graduation year from the education rule): lib/career-apply-record-history.js on made-up people's person views, with Greenhouse's own box words (job-boards.greenhouse.io: Company name, Title, Start date month, Start date year, End date month, End date year, Current role) and the kernel's entry of each box (the section's words, the block's place, how many blocks, the block's boxes). Proved: three Employment blocks are filled block by block from the person's three roles, most recent first whatever the record's order, each box with the role's own words and dates (a month list's own option, a box's words); a role recorded by year alone leaves its month boxes to the person and fills its year boxes; a block past the record's roles leaves every box to the person, Current role too; the current role ticks Current role and leaves its end date to the person, and an ended role does not tick it; a location comes only from the role's own; oldest first only when the section says so; an Education block's first block takes the highest degree, its end year too, while an Employment block's End date year is the role's, never the graduation year; a later Education block is the person's; a block that is neither is left to the other rules; and an entry out of its closed shape is none. Red on 1.80.12: the file did not exist and a card's entry was refused.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 2: Samsara's Education block asked "Start date year" and the owner's record holds his degree's start): an Education block's first block takes the highest degree's start year too, and its start month only where the record holds one; a degree with no recorded start leaves both to the person. Red on 1.80.13, which left every start date to the person.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const history = require('../lib/career-apply-record-history.js');

/** Greenhouse's Employment block, word for word (job-boards.greenhouse.io, 2026-11-29). */
const BOXES = ['Company name', 'Title', 'Start date month', 'Start date year', 'End date month', 'End date year', 'Current role'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Pat: a made-up person with three roles, recorded oldest first, each with its months; two schools. */
const PAT = {
  roles: [
    { title: 'Junior Analyst', org: 'Northwind Traders', start: '2011-09', end: '2015-02' },
    { title: 'Program Director', org: 'Example Analytics Inc', start: '2020-03', end: null, location: 'Springfield, IL' },
    { title: 'Senior Analyst', org: 'Sample Freight LLC', start: '2015-03', end: '2020-02' },
  ],
  education: [{ school: 'Example College', degree: 'BS', field: 'Accounting', start: '2007', end: '2011-05' },
    { school: 'Sample State University', degree: 'Master of Science in Data Analytics', field: null, start: '2016', end: '2018-12' }],
};
/** Quinn: a made-up person whose oldest role is recorded by its years alone. */
const QUINN = {
  roles: [{ title: 'Office Manager', org: 'Example Freight Co', start: '2019-04', end: null },
    { title: 'Administrative Assistant', org: 'Contoso Clinic', start: '2012', end: '2015' }],
  education: [],
};
const entry = (at, of = 3, section = 'Employment', labels = BOXES) => ({ section, at, of, labels });
/** @description What one box of one block takes: the answer's words, 'theirs:<rule>' for the person's, or null for another rule's. */
function said(question, block, person, options = []) {
  const got = history.settle({ question, options, entry: block }, person);
  if (!got) return null;
  return got.none ? 'theirs:' + got.rule : got.value;
}

test('three Employment blocks are filled block by block from the person’s three roles, most recent first, each box with the role’s own words and dates', () => {
  const want = [
    ['Example Analytics Inc', 'Program Director', 'March', '2020', 'theirs:history-held-now', 'theirs:history-held-now', 'Yes'],
    ['Sample Freight LLC', 'Senior Analyst', 'March', '2015', 'February', '2020', 'No'],
    ['Northwind Traders', 'Junior Analyst', 'September', '2011', 'February', '2015', 'No'],
  ];
  for (const [at, values] of want.entries()) {
    BOXES.forEach((box, i) => assert.equal(said(box, entry(at + 1), PAT), values[i], `block ${at + 1}: ${box}`));
  }
  // A month list takes its own option; a list that words months its own way takes that option.
  assert.equal(said('Start date month', entry(2), PAT, MONTHS), 'March');
  assert.equal(said('End date month', entry(3), PAT, ['Jan', 'Feb', 'Mar']), 'Feb');
  assert.equal(said('Start date year', entry(1), PAT, ['2019', '2020', '2021']), '2020');
  assert.equal(said('End date month', entry(2), PAT, ['Spring', 'Summer']), 'theirs:history-not-recorded', 'no option says it: the person’s');
  // Each box's rule says where it came from.
  assert.equal(history.settle({ question: 'Company name', options: [], entry: entry(2) }, PAT).rule, 'history-employer');
  assert.equal(history.settle({ question: 'Start date month', options: [], entry: entry(2) }, PAT).rule, 'history-start-month');
});

test('a role recorded by its year alone leaves its month boxes to the person and fills its year boxes; no month is worked out', () => {
  assert.equal(said('Start date month', entry(2, 2), QUINN), 'theirs:history-not-recorded');
  assert.equal(said('End date month', entry(2, 2), QUINN), 'theirs:history-not-recorded');
  assert.equal(said('Start date month', entry(2, 2), QUINN, MONTHS), 'theirs:history-not-recorded', 'never January for a year alone');
  assert.equal(said('Start date year', entry(2, 2), QUINN), '2012');
  assert.equal(said('End date year', entry(2, 2), QUINN), '2015');
  assert.equal(said('Company name', entry(2, 2), QUINN), 'Contoso Clinic');
  assert.deepEqual(history.dateOf('2012'), { year: 2012, month: null });
  for (const odd of ['Summer 2015', '2015-13', '15/2015', 'around 2015']) assert.equal(history.dateOf(odd), null, odd + ' is no date the record holds');
});

test('a block past the record’s roles leaves every box to the person, Current role too', () => {
  for (const box of BOXES) assert.equal(said(box, entry(4, 4), PAT), 'theirs:history-no-role', box);
  for (const box of BOXES) assert.equal(said(box, entry(3, 3), QUINN), 'theirs:history-no-role', box);
});

test('the current role ticks Current role and leaves its end date to the person; an ended role does not tick it', () => {
  assert.equal(said('Current role', entry(1, 2), QUINN), 'Yes');
  assert.equal(said('I currently work here', entry(1, 2), QUINN), 'Yes');
  assert.equal(said('Current role', entry(2, 2), QUINN), 'No');
  assert.equal(said('End date month', entry(1, 2), QUINN), 'theirs:history-held-now');
  assert.equal(said('End date year', entry(1, 2), QUINN), 'theirs:history-held-now');
  const present = { roles: [{ title: 'Owner', org: 'Example Bakery', start: '2021-06', end: 'Present' }] };
  assert.equal(said('Current role', entry(1, 1), present), 'Yes', 'an end that says Present is held now');
  assert.equal(said('Current role', entry(1, 1), present, ['Yes', 'No']), 'Yes', 'a Yes and No list takes its Yes');
});

test('a location comes only from the role’s own; any other box of the block is the person’s', () => {
  assert.equal(said('Location', entry(1), PAT), 'Springfield, IL');
  assert.equal(said('Location', entry(2), PAT), 'theirs:history-not-recorded', 'the role records none');
  assert.equal(said('Reason for leaving', entry(2), PAT), 'theirs:history-not-a-role-box');
  assert.equal(said('Supervisor phone', entry(2), PAT), 'theirs:history-not-a-role-box');
});

test('roles go most recent first whatever the record’s order, and oldest first only when the section says so', () => {
  assert.deepEqual(history.ordered(PAT.roles).map((role) => role.title), ['Program Director', 'Senior Analyst', 'Junior Analyst']);
  const twoNow = [{ title: 'Advisor', org: 'B', start: '2018-01', end: null }, { title: 'Founder', org: 'A', start: '2020-01', end: '' }];
  assert.deepEqual(history.ordered(twoNow).map((role) => role.title), ['Founder', 'Advisor'], 'two roles held now: the later start first');
  const oldest = entry(1, 3, 'Employment history (starting with your earliest position)');
  assert.equal(said('Company name', oldest, PAT), 'Northwind Traders');
  assert.equal(said('Company name', entry(1, 3, 'Employment history (most recent first)'), PAT), 'Example Analytics Inc');
  assert.equal(said('Company name', entry(1, 3, 'List your jobs in reverse chronological order'), PAT), 'Example Analytics Inc');
});

test('an Education block’s first block takes the highest degree, its end and start too; an Employment block’s End date year is the role’s, never the graduation year', () => {
  const school = (at) => ({ section: 'Education', at, of: 2, labels: ['School', 'Degree', 'Discipline', 'End date month', 'End date year'] });
  assert.equal(said('School', school(1), PAT), 'Sample State University');
  assert.equal(said('Degree', school(1), PAT), 'Master of Science in Data Analytics');
  assert.equal(said('Discipline', school(1), PAT), 'Data Analytics');
  assert.equal(said('End date year', school(1), PAT), '2018');
  assert.equal(said('End date month', school(1), PAT), 'December');
  assert.equal(said('Start date year', school(1), PAT), '2016', 'the highest degree’s recorded start (1.80.13 left it to the person)');
  assert.equal(said('Start date month', school(1), PAT), 'theirs:history-not-recorded', 'a start recorded as a year alone leaves its month to the person');
  const undated = { ...PAT, education: [{ school: 'Sample State University', degree: 'Master of Science in Data Analytics', field: null, start: null, end: '2018-12' }] };
  assert.equal(said('Start date year', school(1), undated), 'theirs:history-not-recorded', 'no recorded start: the person’s');
  const monthly = { ...PAT, education: [{ school: 'Sample State University', degree: 'Master of Science in Data Analytics', field: null, start: '2016-09', end: '2018-12' }] };
  assert.equal(said('Start date month', school(1), monthly), 'September');
  assert.equal(said('School', school(2), PAT), 'theirs:history-later-school');
  // Coinbase: one End date year, in its Employment block.
  assert.equal(said('End date year', entry(3), PAT), '2015', 'the role’s end year, not 2018');
});

test('a block that is neither Employment nor Education is left to the other rules, and an entry out of its closed shape is none', () => {
  assert.equal(said('Name', { section: 'References', at: 1, of: 2, labels: ['Name', 'Phone', 'Relationship'] }, PAT), null);
  assert.equal(said('Company name', { section: '', at: 1, of: 1, labels: BOXES }, PAT), 'Example Analytics Inc', 'its boxes say Employment');
  assert.equal(said('School', { section: '', at: 1, of: 1, labels: ['School', 'Degree'] }, PAT), 'Sample State University', 'its boxes say Education');
  assert.deepEqual(history.entryOf({ section: 'Employment', at: 2, of: 3, labels: ['Company name', 'Title'] }), { section: 'Employment', at: 2, of: 3, labels: ['Company name', 'Title'] });
  assert.deepEqual(history.entryOf({ section: 'Employment', at: 1, of: 1 }), { section: 'Employment', at: 1, of: 1, labels: [] }, 'labels may be left out');
  for (const bad of [null, [], 'Employment', { section: 'Employment', at: 0, of: 1 }, { section: 'Employment', at: 3, of: 2 }, { section: 'Employment', at: 1, of: 51 },
    { section: 'Employment', at: 1.5, of: 2 }, { section: 7, at: 1, of: 1 }, { section: 'x'.repeat(301), at: 1, of: 1 }, { section: 'Employment', at: 1, of: 1, labels: 'Title' },
    { section: 'Employment', at: 1, of: 1, labels: Array(13).fill('Title') }, { section: 'Employment', at: 1, of: 1, value: 'Acme' }]) {
    assert.equal(history.entryOf(bad), null, JSON.stringify(bad));
  }
});
