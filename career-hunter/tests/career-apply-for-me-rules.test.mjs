/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0 (the coordinator, 2026-11-28: TEKsystems postings whose address is the feed's placeholder, https://www.ats.com?jobId=...): a posting with no real online application is left out, "This posting has no online application.": an address on the placeholder host, a bare home page with no job in it, and the employer's own home page as its source recorded it; a job page on the employer's own site, one under that home page and one whose only path is a query naming the job are kept.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0, Apply for me: the rules that choose the next jobs (lib/career-apply-for-me.js choose, lib/career-job-country.js abroad), the outside apply-all driver's approve_more, company_counts, co_key and abroad and plan_targets.py's order, now Career's for any person, over made-up jobs and people. Proved: the order is best fit first and the newest posting first among equal fits (its first-seen day when it gives no date); the Matching rules keep remote jobs and jobs within the person's distance of home and leave out, each in words, one past it, one with no place, one when matching is remote only or the area local only, and one whose posting says it needs a move; a role naming a place in another country than the person's is left out (London, Toronto, EMEA, Bengaluru for a person in the United States; a US job for a person in Canada), never a US place with a foreign name (Dublin, OH; Paris, TX; Melbourne, FL) or a job that also names the person's country; the same employer with the same title is one job, the best fit kept and the others the same job as it, or as one sent or waiting; at most N applications to one employer counting the ones sent and waiting, with "Anduril" and "Anduril Industries" one employer, the best fits filling it; a Workday or BrassRing job waits for its account until that site is marked ready; a closed posting, one applied, one removed, one waiting in Fill in several and one ended in this run are not chosen; and the setting is off by default, refuses anything outside its choices, and switching it on starts a new run.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const forMe = require('../lib/career-apply-for-me.js'), place = require('../lib/career-job-country.js');
const US = place.countryOf({ country: 'United States' }), CANADA = place.countryOf({ country: 'Canada' });
const HOME = { near: 'Springfield, IL', radiusMiles: 50, includeRemote: true };
const RULES = { home: HOME, remoteOnly: false, country: US };
const ON = forMe.read({ apply_for_me: { on: true } });
/** A made-up saved job: remote, prepared, on a Greenhouse board, posted on `day`. */
const job = (id, company, title, fit, day, more = {}) => ({ id, company, title, status: 'generated', active: 1, ai_fit_score: fit, posted_date: day,
  location: 'Remote', workplaceType: 'remote', distanceMiles: null, url: `https://job-boards.greenhouse.io/sample/jobs/${id}`, site: { id: 'greenhouse', name: 'Greenhouse' }, ...more });
const choose = (jobs, more = {}) => forMe.choose({ jobs, applied: [], queued: [], ended: new Set(), setting: ON, rules: RULES, ...more });
const ids = (list) => list.map((one) => one.id ?? one.postingId);
const reasons = (left) => Object.fromEntries(left.map((one) => [one.postingId, one.why]));

test('the setting is off by default, keeps its choices only, and switching it on starts a new run', () => {
  assert.deepEqual(forMe.read({}), { on: false, perEmployer: 2, ready: { workday: false, brassring: false }, since: null });
  assert.deepEqual(forMe.read({ apply_for_me: { on: 'yes', per_employer: 40, ready: { workday: 'on', taleo: true } } }), { on: false, perEmployer: 2, ready: { workday: false, brassring: false }, since: null });
  const on = forMe.change(forMe.read({}), { on: true }, Date.parse('2026-11-28T15:00:00Z'));
  assert.deepEqual(on, { on: true, per_employer: 2, ready: { workday: false, brassring: false }, since: '2026-11-28T15:00:00.000Z' });
  const kept = forMe.read({ apply_for_me: on });
  assert.equal(forMe.change(kept, { perEmployer: 3 }).since, '2026-11-28T15:00:00.000Z', 'a change while it is on keeps its run');
  assert.equal(forMe.change(kept, { on: true }, Date.parse('2026-11-29T15:00:00Z')).since, '2026-11-28T15:00:00.000Z', 'on again while on is the same run');
  const off = forMe.read({ apply_for_me: forMe.change(kept, { on: false }) });
  assert.equal(forMe.change(off, { on: true }, Date.parse('2026-11-30T15:00:00Z')).since, '2026-11-30T15:00:00.000Z', 'off and on again is a new run');
  assert.deepEqual(forMe.change(kept, { ready: { brassring: true } }).ready, { workday: false, brassring: true });
  for (const bad of [{}, { on: 1 }, { perEmployer: 0 }, { perEmployer: 11 }, { perEmployer: 2.5 }, { ready: { taleo: true } }, { ready: { workday: 'yes' } }, { submit: true }])
    assert.throws(() => forMe.change(kept, bad), /Apply for me|employer|Workday|on or off/, JSON.stringify(bad));
});

test('best fit first; among equal fits the newest posting first, by its first-seen day when it gives no date', () => {
  const { picked } = choose([job(1, 'A', 'Office Manager', 80, '2026-11-20'), job(2, 'B', 'Office Manager', 90, '2026-10-01'), job(3, 'C', 'Office Manager', 90, '2026-11-25'),
    job(4, 'D', 'Office Manager', 90, null, { first_seen_at: '2026-11-27T10:00:00Z' }), job(5, 'E', 'Office Manager', null, '2026-11-28'), job(6, 'F', 'Office Manager', 90, '2026-11-25')]);
  assert.deepEqual(ids(picked), [4, 3, 6, 2, 1, 5], 'an equal fit and day keep the job id order; a job with no fit is last');
});

test('the Matching rules: remote, or within the person\'s distance of home, never one that would mean moving', () => {
  const jobs = [job(1, 'A', 'Clerk', 90, '2026-11-20'), job(2, 'B', 'Clerk', 90, '2026-11-20', { workplaceType: 'onsite', location: 'Springfield, IL', distanceMiles: 12 }),
    job(3, 'C', 'Clerk', 90, '2026-11-20', { workplaceType: 'hybrid', location: 'Denver, CO', distanceMiles: 812.4 }), job(4, 'D', 'Clerk', 90, '2026-11-20', { workplaceType: null, location: null }),
    job(5, 'E', 'Clerk (relocation required)', 90, '2026-11-20')];
  let { picked, left } = choose(jobs);
  assert.deepEqual(ids(picked), [1, 2]);
  assert.deepEqual(reasons(left), {
    3: 'It is 812 miles from Springfield, IL, past the 50 miles of your Matching area, so it would mean moving.',
    4: 'It is not remote, and its posting does not say where it is, so Career cannot tell it is within your Matching area.',
    5: 'Its posting says the job needs you to move, and Career applies only where you would not have to.' });
  ({ picked, left } = choose(jobs, { rules: { ...RULES, remoteOnly: true } }));
  assert.deepEqual(ids(picked), [1]);
  assert.equal(reasons(left)[2], 'It is not remote, and your matching takes remote jobs only.');
  ({ picked, left } = choose(jobs, { rules: { ...RULES, home: { ...HOME, includeRemote: false } } }));
  assert.deepEqual(ids(picked), [2]);
  assert.equal(reasons(left)[1], 'It is remote, and your Matching area takes local jobs only.');
  ({ picked, left } = choose(jobs, { rules: { ...RULES, home: null } }));
  assert.deepEqual(ids(picked), [1]);
  assert.equal(reasons(left)[2], 'It is not remote, and your Matching area has no home, so Career cannot tell how far it is from you.');
});

test('a role in another country than the person\'s is left out with the reason in words, for any country', () => {
  const jobs = [job(1, 'A', 'Clerk', 90, '2026-11-20', { location: 'London, UK' }), job(2, 'B', 'Clerk', 90, '2026-11-20', { location: 'Toronto, ON' }),
    job(3, 'C', 'Clerk, EMEA', 90, '2026-11-20'), job(4, 'D', 'Clerk', 90, '2026-11-20', { location: 'Bengaluru, IN' }),
    job(5, 'E', 'Clerk', 90, '2026-11-20', { location: 'Dublin, OH' }), job(6, 'F', 'Clerk', 90, '2026-11-20', { location: 'Paris, TX' }),
    job(7, 'G', 'Clerk', 90, '2026-11-20', { location: 'Melbourne, FL' }), job(8, 'H', 'Clerk', 90, '2026-11-20', { location: 'Remote (US or Canada)' }),
    job(9, 'I', 'Clerk', 90, '2026-11-20', { location: 'Remote - US' })];
  let { picked, left } = choose(jobs);
  assert.deepEqual(ids(picked), [5, 6, 7, 8, 9]);
  assert.deepEqual(reasons(left), {
    1: 'Outside your rules: the role is in London (London, UK), not the United States.',
    2: 'Outside your rules: the role is in Toronto (Toronto, ON), not the United States.',
    3: 'Outside your rules: the role is in EMEA (Remote), not the United States.',
    4: 'Outside your rules: the role is in Bengaluru (Bengaluru, IN), not the United States.' });
  ({ picked, left } = choose(jobs, { rules: { ...RULES, country: CANADA } }));
  assert.deepEqual(ids(picked), [2, 8]);
  assert.equal(reasons(left)[9], 'Outside your rules: the role is in the United States (Remote - US), not Canada.');
  assert.equal(reasons(left)[6], 'Outside your rules: the role is in Paris, TX (Paris, TX), not Canada.');
  assert.deepEqual(ids(choose(jobs, { rules: { ...RULES, country: null } }).picked), ids(jobs), 'a person whose country is not known has nothing left out for it');
  assert.deepEqual(place.countryOf({ stateAbbrev: 'FL' }), US, 'a record with a US state and no country');
  assert.deepEqual(place.countryOf({ home: HOME }), US, 'a Matching area is a US place');
  assert.equal(place.countryOf({}), null);
});

test('the same employer with the same title is one job: the best fit is kept and the others are the same job as it', () => {
  const { picked, left } = forMe.choose({ jobs: [job(1, 'Twice Co', 'Office Manager', 80, '2026-11-20'), job(2, 'Twice Co.', 'Office manager', 90, '2026-11-20'),
    job(3, 'Sent Co', 'Clerk', 90, '2026-11-20'), job(4, 'Waiting Co', 'Clerk', 90, '2026-11-20'), job(5, 'Twice Co', 'Office Lead', 70, '2026-11-20')],
    applied: [{ id: 30, company: 'Sent Co Inc', title: 'Clerk' }], queued: [{ postingId: 40, company: 'Waiting Co', title: 'Clerk' }], ended: new Set(), setting: forMe.read({ apply_for_me: { on: true, per_employer: 5 } }), rules: RULES });
  assert.deepEqual(ids(picked), [2, 5]);
  assert.deepEqual(reasons(left), {
    1: 'The same job as Office manager at Twice Co. (job 2), which Career applies to instead.',
    3: 'The same job as Clerk at Sent Co Inc (job 30), which you already applied to.',
    4: 'The same job as Clerk at Waiting Co (job 40), which is already in Fill in several.' });
});

test('at most N applications to one employer, counting the ones sent and waiting, with its names folded; the best fits fill it', () => {
  assert.equal(forMe.employerKey('Anduril'), forMe.employerKey('Anduril Industries'));
  assert.equal(forMe.employerKey('Anduril, Inc.'), 'anduril');
  assert.equal(forMe.employerKey('The Home Depot'), forMe.employerKey('Home Depot'));
  assert.equal(forMe.employerKey('CACI International Inc'), forMe.employerKey('CACI'));
  assert.notEqual(forMe.employerKey('Anduril'), forMe.employerKey('Andersen'));
  const jobs = [job(1, 'Anduril', 'Clerk A', 70, '2026-11-20'), job(2, 'Anduril Industries', 'Clerk B', 95, '2026-11-20'), job(3, 'Anduril, Inc.', 'Clerk C', 90, '2026-11-20'),
    job(4, 'Home Depot', 'Clerk', 85, '2026-11-20'), job(5, 'The Home Depot', 'Lead', 80, '2026-11-20')];
  let { picked, left } = choose(jobs);
  assert.deepEqual(ids(picked), [2, 3, 4, 5], 'the two best fits at Anduril');
  assert.equal(reasons(left)[1], 'Career applies to at most 2 jobs at Anduril, and these fill it: Clerk B (chosen first), Clerk C (chosen first).');
  ({ picked, left } = choose(jobs, { applied: [{ id: 50, company: 'Anduril Industries Inc', title: 'Old Clerk' }], queued: [{ postingId: 60, company: 'The Home Depot', title: 'Cashier' }] }));
  assert.deepEqual(ids(picked), [2, 4], 'one sent at Anduril and one waiting at Home Depot count');
  assert.equal(reasons(left)[5], 'Career applies to at most 2 jobs at The Home Depot, and these fill it: Cashier (waiting in Fill in several), Clerk (chosen first).');
  ({ picked } = choose(jobs, { setting: forMe.read({ apply_for_me: { on: true, per_employer: 1 } }) }));
  assert.deepEqual(ids(picked), [2, 4]);
});

test('a site that needs the person\'s own account waits until they mark it ready; a closed, applied, removed, queued or ended job is not chosen', () => {
  const jobs = [job(1, 'W', 'Clerk', 90, '2026-11-20', { site: { id: 'workday', name: 'Workday' } }), job(2, 'B', 'Clerk', 90, '2026-11-20', { site: { id: 'brassring', name: 'IBM Kenexa BrassRing' } }),
    job(3, 'C', 'Clerk', 90, '2026-11-20', { active: 0 }), job(4, 'D', 'Clerk', 90, '2026-11-20', { status: 'applied' }), job(5, 'E', 'Clerk', 90, '2026-11-20', { status: 'dismissed' }),
    job(6, 'F', 'Clerk', 90, '2026-11-20'), job(7, 'G', 'Clerk', 90, '2026-11-20'), job(8, 'H', 'Clerk', 90, '2026-11-20')];
  let { picked, left } = choose(jobs, { queued: [{ postingId: 6, company: 'F', title: 'Clerk' }], ended: new Set([7]) });
  assert.deepEqual(ids(picked), [8]);
  assert.deepEqual(left.map(({ postingId, code, why }) => [postingId, code, why]), [[1, 'account', 'Needs your account on Workday.'], [2, 'account', 'Needs your account on BrassRing.'],
    [3, 'closed', 'The employer’s posting is no longer open.']]);
  assert.equal(left[0].next, 'Set up your account on Workday, then switch on “My Workday account is ready” under Apply for me on Saved answers.');
  ({ picked } = choose(jobs, { setting: forMe.read({ apply_for_me: { on: true, ready: { workday: true } } }) }));
  assert.deepEqual(ids(picked), [1, 6, 7, 8], 'Workday marked ready; BrassRing still waits');
});

test('a posting with no real online application is left out: a placeholder address, a bare home page, or the employer\'s own home page', () => {
  const jobs = [job(1, 'TEKsystems', 'Clerk', 99, '2026-11-20', { url: 'https://www.ats.com?jobId=4815162342' }),
    job(2, 'TEKsystems', 'Analyst', 98, '2026-11-20', { url: 'https://www.teksystems.com/' }),
    job(3, 'Sample Corp', 'Clerk', 97, '2026-11-20', { url: 'https://samplecorp.example.org/en/', companyHomepage: 'https://www.samplecorp.example.org/en' }),
    job(4, 'Sample Corp', 'Analyst', 96, '2026-11-20', { url: 'https://samplecorp.example.org/en/careers/jobs/4', companyHomepage: 'https://www.samplecorp.example.org/en' }),
    job(5, 'Query Co', 'Clerk', 95, '2026-11-20', { url: 'https://careers.query.example.org/?jobId=5' }), job(6, 'No Address Co', 'Clerk', 94, '2026-11-20', { url: '' }),
    job(7, 'Lever Co', 'Clerk', 93, '2026-11-20', { url: 'https://jobs.lever.co/sample/7' })];
  const { picked, left } = choose(jobs);
  assert.deepEqual(ids(picked), [4, 5, 7]);
  assert.deepEqual(left.map(({ postingId, code, why }) => [postingId, code, why]), [1, 2, 3, 6].map((id) => [id, 'no-application', 'This posting has no online application.']));
  assert.deepEqual(forMe.PLACEHOLDER_HOSTS, ['ats.com']);
});
