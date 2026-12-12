/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.7: a posting carrying the German-language gender marker
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.16: Syntax's Košice (Slovakia) posting, approved on 2026-12-11, is abroad; Budapest and "Remote, HU" are Hungary; "Saskatoon, SK" is never Slovakia (red before: Košice read as no country).
 * ("(m/f/d)", "(m/w/d)" and their orders) is abroad for a person outside Germany, Austria and Switzerland, whatever
 * town it names ("Weinheim / Remote" was approved on 2026-12-11), and Apply for me leaves it out with that reason.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const place = require('../lib/career-job-country.js'), forMe = require('../lib/career-apply-for-me.js');
const US = place.countryOf({ country: 'United States' }), GERMANY = place.countryOf({ country: 'Germany' });

test('the German-language gender marker places a posting abroad for a person in the United States', () => {
  const syntax = { title: 'Solution Architect (m/f/d) SAP Public Cloud', location: 'Weinheim / Remote' };
  assert.deepEqual(place.abroad(syntax, US), { place: 'Germany, Austria or Switzerland', country: 'Germany, Austria or Switzerland' });
  for (const title of ['Backend Engineer (m/w/d)', 'Data Engineer (w/m/d)', 'Architect ( f / m / d )', 'Lead (m/w/x)'])
    assert.ok(place.abroad({ title, location: 'Remote' }, US), title);
});

test('the marker never moves a posting that names the United States, and is home for a person in Germany', () => {
  assert.equal(place.abroad({ title: 'Solution Architect (m/f/d)', location: 'Remote, United States' }, US), null);
  assert.equal(place.abroad({ title: 'Solution Architect (m/f/d)', location: 'Austin, TX' }, US), null);
  assert.equal(place.abroad({ title: 'Solution Architect (m/f/d)', location: 'Weinheim / Remote' }, GERMANY), null);
  assert.equal(place.abroad({ title: 'Software Engineer (Java/SQL)', location: 'Remote' }, US), null);
  assert.equal(place.abroad({ title: 'Engineer (L/M/S tiers)', location: 'Remote' }, US), null);
});

test('Apply for me leaves the marked posting out with the reason in words', () => {
  const job = { id: 1, company: 'Syntax', title: 'Solution Architect (m/f/d) SAP Public Cloud', status: 'generated', active: 1,
    ai_fit_score: 90, posted_date: new Date().toISOString().slice(0, 10), location: 'Weinheim / Remote', workplaceType: 'remote',
    distanceMiles: null, url: 'https://careers.example.com/job/1', site: { id: 'employer', name: 'Employer site' } };
  const out = forMe.choose({ jobs: [job], applied: [], queued: [], ended: new Set(), setting: forMe.read({ apply_for_me: { on: true } }),
    rules: { home: { near: 'Springfield, IL', radiusMiles: 50, includeRemote: true }, remoteOnly: false, country: US } });
  assert.deepEqual(out.picked ?? out.chosen ?? [], []);
  const left = (out.left || []).find((one) => (one.postingId ?? one.id) === 1);
  assert.ok(left, JSON.stringify(out));
  assert.match(left.why, /Germany, Austria or Switzerland/);
});

test('a location part that is another country’s two-letter code places the job there; a US state abbreviation never does', () => {
  assert.deepEqual(place.abroad({ title: 'Presales DevOps Architect', location: 'Remote Home, GB' }, US), { place: 'the United Kingdom', country: 'the United Kingdom' });
  assert.deepEqual(place.abroad({ title: 'Engineer', location: 'Sligo, IE' }, US), { place: 'Ireland', country: 'Ireland' });
  assert.equal(place.abroad({ title: 'Program Manager', location: 'Fort Walton Beach, FL, US, 32548' }, US), null);
  for (const location of ['Sacramento, CA', 'Indianapolis, IN', 'Dover, DE', 'Boise, ID', 'Denver, CO', 'Chicago, IL', 'Remote, PA'])
    assert.equal(place.abroad({ title: 'Engineer', location }, US), null, location);
  assert.equal(place.abroad({ title: 'Engineer', location: 'London, gb' }, US)?.country, 'the United Kingdom');
  assert.equal(place.abroad({ title: 'Engineer', location: 'Remote Home, GB' }, place.countryOf({ country: 'United Kingdom' })), null);
});

test('Slovakia and the other European countries are abroad by name and city; SK alone is never Slovakia', () => {
  const abroad = place.abroad;
  assert.equal(abroad({ location: 'Košice, Košice - okolie, SK / Remote', title: 'Senior Platform Engineer' }, US)?.country, 'Slovakia');
  assert.equal(abroad({ location: 'Budapest, Hungary', title: 'Engineer' }, US)?.country, 'Hungary');
  assert.equal(abroad({ location: 'Remote, HU', title: 'Engineer' }, US)?.country, 'Hungary');
  assert.equal(abroad({ location: 'Saskatoon, SK', title: 'Engineer' }, US)?.country === 'Slovakia', false, 'SK is Saskatchewan too');
});

