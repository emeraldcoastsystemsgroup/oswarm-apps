/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | CAR-6 part 2 (Career 1.80.32): finding recruiters. Over the finder: the searches come from the person's own record and area (skills, the employers near them where they keep a job, the agencies near them, the latest title) and number at most 4; a result becomes a person only when its own title names someone in a recruiting role, in-house recruiters included; a LinkedIn profile address is kept as a link and never read, while another site's page is read once for an e-mail that carries the person's name; nobody already kept or repeated is added, and a run adds at most 20. Over the real compiled routes on a real per-person SQLite store and a real SQLite job list with a scripted kernel web search: Find recruiters now adds each person once with their role, place, profile link, where they were found and their intro note; the weekly run does nothing until the person turns it on; an installation without the search says so. In Chromium: New this week shows Find recruiters with the LinkedIn sentence, and Find recruiters now adds people shown with Open profile.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Deferred reads and searches preserve later edits to resume-link settings and weekly consent.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { createRouter, loadCompiledModules } from './helpers/career-route-harness.mjs';
import { DESKTOP, PHONE, openScreen, playwright } from './helpers/ux-page.mjs';

const require = createRequire(import.meta.url);
const finder = require('../lib/career-recruiter-find.js');

/** better-sqlite3's synchronous interface over node:sqlite, as the native bridge's sqlite_compat serves it. */
class SqliteAdapter {
  constructor(filename, options = {}) {
    this.db = new DatabaseSync(filename.startsWith('file:') ? new URL(filename) : filename, { readOnly: Boolean(options.readonly) });
  }
  exec(sql) { this.db.exec(sql); return this; }
  prepare(sql) {
    const statement = this.db.prepare(sql);
    return { get: (...a) => statement.get(...a), all: (...a) => statement.all(...a), run: (...a) => statement.run(...a) };
  }
  pragma(sql) { return this.prepare(`PRAGMA ${sql}`).all(); }
  close() { this.db.close(); }
}

const LINK = 'https://resume.example.test/jordan';
const RECORD = {
  profile: { name: 'Jordan Fixture', clearance: 'DoD Secret', web_presence: { resume: LINK } },
  roles: [
    { title: 'Director of Platform Engineering', org: 'Contoso Defense Systems', start: '2017-01', end: 'Present', skills: ['DevSecOps', 'Kubernetes', 'CI/CD'] },
    { title: 'Systems Developer', org: 'Northwind Traders', start: '2006-01', end: '2016-12' },
  ],
  skills: { Platform: { items: ['Terraform', 'AWS GovCloud'] } },
};
const AREA = { version: 1, near: 'Destin, FL', lat: 30.3935, lon: -86.4958, radiusMiles: 80, includeRemote: true };

/** What a search engine answers: LinkedIn profiles of recruiters and of others, a staffing firm's own page, noise. */
function results(query) {
  const all = [
    { title: 'Riley Fixture - Federal Technical Recruiter - Fabrikam Staffing | LinkedIn', url: 'https://www.linkedin.com/in/riley-fixture?trk=public', snippet: 'Location: Pensacola · 500+ connections' },
    { title: 'Morgan Fixture - Principal Sr. Talent Acquisition Specialist - Litware Avionics | LinkedIn', url: 'https://linkedin.com/in/morgan-fixture/', snippet: 'Fort Walton Beach, Florida, United States · Litware Avionics' },
    { title: 'Avery Fixture - Talent Partner - Northwind Systems | LinkedIn', url: 'https://www.linkedin.com/in/avery-fixture', snippet: '' },
    { title: 'Casey Fixture - Senior Software Engineer - Fabrikam Staffing | LinkedIn', url: 'https://www.linkedin.com/in/casey-fixture', snippet: '' },
    { title: 'Jamie Fixture - Technical Recruiter - Woodgrove Talent Solutions', url: 'https://woodgrove.example/team/jamie-fixture', snippet: 'Jamie places DevSecOps engineers in Florida.' },
    { title: 'Recruiting - Careers at Litware Avionics', url: 'https://litware.example/careers', snippet: 'Join our team' },
  ];
  return /Litware/.test(query) ? all.slice(0, 2) : all;
}

test('the searches come from the person\'s own record and area only, at most four', () => {
  const searches = finder.searchesOf({ careerDb: RECORD, area: AREA, employers: ['Litware Avionics', 'Adatum Research', 'Third Employer'], agencies: ['Fabrikam Staffing'] });
  assert.equal(searches.length, 4);
  assert.deepEqual(searches.map((s) => s.query), [
    'site:linkedin.com/in recruiter "DevSecOps" "Florida"',
    'site:linkedin.com/in recruiter "Kubernetes" "Florida"',
    'site:linkedin.com/in "talent acquisition" OR recruiter "Litware Avionics" "Destin"',
    'site:linkedin.com/in "talent acquisition" OR recruiter "Adatum Research" "Destin"',
  ]);
  const thin = finder.searchesOf({ careerDb: { roles: [{ title: 'Systems Developer', org: 'Northwind Traders', start: '2006-01' }] }, area: null, employers: [], agencies: [] });
  assert.deepEqual(thin.map((s) => s.query), ['site:linkedin.com/in recruiter "Systems Developer"'], 'no area: no place is invented');
  assert.deepEqual(finder.searchesOf({ careerDb: {}, area: AREA, employers: [], agencies: [] }), []);
});

test('a result is a person only when its title names someone who recruits, in-house recruiters included', () => {
  const [riley, morgan, avery, casey, jamie, careers] = results('').map(finder.personOf);
  assert.deepEqual(riley, { contact_name: 'Riley Fixture', contact_role: 'Federal Technical Recruiter', firm: 'Fabrikam Staffing', area: 'Pensacola',
    contact_link: 'https://www.linkedin.com/in/riley-fixture', found_url: 'https://www.linkedin.com/in/riley-fixture?trk=public' });
  assert.equal(morgan.firm, 'Litware Avionics');
  assert.equal(morgan.area, 'Fort Walton Beach, Florida');
  assert.equal(morgan.contact_link, 'https://www.linkedin.com/in/morgan-fixture');
  assert.equal(avery.contact_role, 'Talent Partner');
  assert.equal(casey, null, 'an engineer at a staffing firm is not a recruiter');
  assert.equal(jamie.contact_link, '', 'a firm\'s own page is not a profile link');
  assert.equal(careers, null, 'a careers page names nobody');
  assert.equal(finder.personOf({ title: 'Jordan Fixture - Recruiter at Contoso Defense', url: 'https://www.linkedin.com/in/x1' }).firm, 'Contoso Defense');
});

test('LinkedIn pages are never read, another site is read once for the person\'s own e-mail, and repeats and kept people are left out', async () => {
  const reads = [], searches = [];
  const web = {
    search: async (query) => { searches.push(query); return { results: results(query) }; },
    read: async ({ url }) => { reads.push(url); return { status: 200, content: 'Contact info@woodgrove.example or jamie.fixture@woodgrove.example' }; },
  };
  const kept = [{ firm: 'Northwind Systems', contact_name: 'Avery Fixture', contact_link: 'https://www.linkedin.com/in/avery-fixture' }];
  const plan = [{ query: 'q1', why: 'one' }, { query: 'q2 Litware', why: 'two' }, { query: 'q3', why: 'three' }, { query: 'q4', why: 'four' }, { query: 'q5', why: 'five' }];
  const run = await finder.find(web, plan, kept, Date.now(), Date.now);
  assert.deepEqual(run.found.map((p) => p.contact_name), ['Riley Fixture', 'Morgan Fixture', 'Jamie Fixture'], 'each person once; the kept one left out');
  assert.equal(run.searched, 4, 'at most four searches a run');
  assert.deepEqual(searches, ['q1', 'q2 Litware', 'q3', 'q4']);
  assert.deepEqual(reads, ['https://woodgrove.example/team/jamie-fixture'], 'only the non-LinkedIn page, once');
  assert.equal(run.found[2].contact_email, 'jamie.fixture@woodgrove.example', 'the address that carries the person\'s name, not the firm\'s');
  const many = { search: async () => ({ results: Array.from({ length: 30 }, (_, i) => ({ title: `Pat Fixture${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))} - Technical Recruiter - Fabrikam Staffing`, url: `https://www.linkedin.com/in/pat-${i}` })) }), read: null };
  assert.equal((await finder.find(many, plan, [], Date.now(), Date.now)).found.length, finder.LIMITS.entries, 'at most 20 a run');
  let clock = Date.now();
  const slow = { search: async () => { clock += 45000; return { results: results('') }; }, read: null };
  assert.equal((await finder.find(slow, plan, [], clock, () => clock)).searched, 1, 'no new search after 40 seconds');
});

// ---- the real compiled routes over a real per-person store and job list ----------------------------------------
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-recruiter-find-'));
process.env.JOBHUNTER_STORE_ROOT = root;
const { modules } = loadCompiledModules({ recruiters: 'routes/career-recruiter-routes.js', outreach: 'routes/career-recruiter-outreach-routes.js',
  store: 'routes/career-user-store.js' }, { 'better-sqlite3': SqliteAdapter });
const SUB = 'invented-seeker';
const { userDb, userDir, corpusDb } = modules.store.userPaths(SUB);
const queries = [];
const kernel = { web: {
  search: async (query) => { queries.push(query); return { ok: true, results: results(query) }; },
  read: async ({ url }) => (url === LINK ? { status: 200, title: 'Jordan Fixture', content: 'Director of Platform Engineering, Contoso Defense Systems' }
    : { status: 200, content: 'jamie.fixture@woodgrove.example' }),
} };
const withSearch = createRouter(), withoutSearch = createRouter();
for (const [router, ctx] of [[withSearch, kernel], [withoutSearch, {}]]) {
  modules.recruiters.registerCareerRecruiterRoutes(router);
  modules.outreach.registerCareerRecruiterOutreachRoutes(router, ctx);
}
before(() => {
  fs.mkdirSync(path.dirname(corpusDb), { recursive: true });
  const corpus = new DatabaseSync(corpusDb);
  corpus.exec(`CREATE TABLE companies (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE postings_corpus (id INTEGER PRIMARY KEY, company_id INTEGER, ats_job_id TEXT, title TEXT, url TEXT, location TEXT,
      city TEXT, state TEXT, lat REAL, lon REAL, remote INTEGER, active INTEGER, target_role INTEGER, first_seen_at TEXT, posted_date TEXT);
    INSERT INTO companies VALUES (1, 'Litware Avionics'), (2, 'Fabrikam Staffing');
    INSERT INTO postings_corpus (id, company_id, title, url, location, city, state, lat, lon, remote, active, target_role, first_seen_at)
      VALUES (11, 1, 'Platform Engineer', 'https://jobs.example.test/11', 'Fort Walton Beach, FL', 'Fort Walton Beach', 'FL', 30.4058, -86.6188, 0, 1, 1, datetime('now')),
             (12, 2, 'DevSecOps Engineer', 'https://jobs.example.test/12', 'Fort Walton Beach, FL', 'Fort Walton Beach', 'FL', 30.4058, -86.6188, 0, 1, 1, datetime('now'));`);
  corpus.close();
  fs.mkdirSync(userDir, { recursive: true });
  fs.writeFileSync(path.join(userDir, 'career_db.json'), JSON.stringify(RECORD));
  fs.writeFileSync(path.join(userDir, 'job-search-scope.json'), JSON.stringify(AREA));
  const db = new DatabaseSync(userDb);
  db.exec(modules.recruiters.engineUserSchema());
  db.exec(`CREATE TABLE IF NOT EXISTS user_signals (posting_id INTEGER PRIMARY KEY, status TEXT DEFAULT 'new');
    INSERT INTO user_signals (posting_id, status) VALUES (11, 'saved');
    INSERT INTO recruiter_firms (firm, contact_name, contact_link, status, sort_order, updated_at)
      VALUES ('Northwind Systems', 'Avery Fixture', 'https://www.linkedin.com/in/avery-fixture', 'To contact', 1, datetime('now'));`);
  db.close();
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

async function call(router, method, pathname, body = {}, subject = SUB) {
  const found = router.find(method, pathname);
  assert.ok(found, `${method} ${pathname} is registered`);
  const out = { code: 200, body: null };
  const res = { status(c) { out.code = c; return res; }, json(b) { out.body = b; return res; } };
  await found.handler({ oidc: { user: { sub: subject } }, body, query: {}, params: found.params, headers: {} }, res);
  return out;
}
const listed = async () => (await call(withSearch, 'GET', '/recruiters')).body.recruiters;

test('Find recruiters now adds each found person once, with role, place, profile link, where found and intro note', async () => {
  assert.equal((await call(withSearch, 'POST', '/recruiter-outreach/check')).body.check.state, 'ok');
  const run = await call(withSearch, 'POST', '/recruiter-find');
  assert.equal(run.code, 200, JSON.stringify(run.body));
  assert.equal(run.body.added, 3);
  assert.ok(queries.some((q) => q.includes('"Litware Avionics" "Destin"')), 'the employer near the person where they keep a job');
  assert.ok(queries.every((q) => !/Northwind Systems/.test(q)), 'only the record, the area, their jobs and the agencies near them');
  const rows = await listed();
  const morgan = rows.find((r) => r.contact_name === 'Morgan Fixture');
  assert.deepEqual([morgan.firm, morgan.contact_role, morgan.area, morgan.kind, morgan.source, morgan.contact_link],
    ['Litware Avionics', 'Principal Sr. Talent Acquisition Specialist', 'Fort Walton Beach, Florida', 'in-house', 'web-search', 'https://www.linkedin.com/in/morgan-fixture']);
  assert.match(morgan.source_label, /^Found \d{4}-\d{2}-\d{2}$/);
  assert.match(morgan.notes, /^Found by a web search: /);
  assert.match(morgan.intro_note, /^Hi Morgan,\n/);
  assert.ok(morgan.intro_note.length <= 300);
  assert.equal(rows.find((r) => r.contact_name === 'Riley Fixture').kind, 'agency');
  assert.equal(rows.find((r) => r.contact_name === 'Jamie Fixture').contact_email, 'jamie.fixture@woodgrove.example');
  assert.equal(rows.filter((r) => r.contact_name === 'Avery Fixture').length, 1, 'the one already kept is not added again');
  const again = await call(withSearch, 'POST', '/recruiter-find');
  assert.equal(again.body.added, 0, 'a second run adds nobody twice');
  assert.equal((await call(withSearch, 'GET', '/recruiter-outreach')).body.lastFind.added, 0);
});

test('the weekly run does nothing until the person turns it on, and an installation without the search says so', async () => {
  const before = (await listed()).length;
  const off = await call(withSearch, 'POST', '/recruiter-find', { scheduled: true });
  assert.deepEqual(off.body, { ok: true, skipped: 'off' });
  assert.equal((await call(withSearch, 'GET', '/recruiter-outreach')).body.findWeekly, false, 'off until turned on');
  assert.equal((await call(withSearch, 'POST', '/recruiter-outreach', { findWeekly: true })).code, 200);
  const on = await call(withSearch, 'POST', '/recruiter-find', { scheduled: true });
  assert.equal(on.body.scheduled, true);
  assert.equal((await listed()).length, before, 'everyone found is already in the list');
  const none = await call(withoutSearch, 'POST', '/recruiter-find');
  assert.equal(none.code, 409);
  assert.equal(none.body.unavailable, true);
  assert.match(none.body.error, /does not let Career search the web/);
  assert.equal((await call(withoutSearch, 'GET', '/recruiter-outreach')).body.careerSearches, false);
});

function deferredWebResult(value) {
  const entered = Promise.withResolvers(), released = Promise.withResolvers();
  return { entered: entered.promise, release: released.resolve, async result() {
    entered.resolve();
    await released.promise;
    return value;
  } };
}

function settingsFixture(subject, web) {
  const { userDb, userDir } = modules.store.userPaths(subject);
  fs.mkdirSync(userDir, { recursive: true });
  fs.writeFileSync(path.join(userDir, 'career_db.json'), JSON.stringify(RECORD));
  fs.writeFileSync(path.join(userDir, 'job-search-scope.json'), JSON.stringify(AREA));
  const db = new DatabaseSync(userDb);
  db.exec(modules.recruiters.engineUserSchema());
  db.close();
  const router = createRouter();
  modules.recruiters.registerCareerRecruiterRoutes(router);
  modules.outreach.registerCareerRecruiterOutreachRoutes(router, { web });
  return (method, route, body) => call(router, method, route, body, subject);
}

test('Finder keeps saved settings changed during a search and uses the current link check', { timeout: 8000 }, async () => {
  const slow = deferredWebResult({ ok: true, results: [] });
  const request = settingsFixture('settings-race-finder', { search: slow.result });
  const changedLink = 'https://resume.example.test/current';
  const before = await request('GET', '/recruiter-outreach');
  const travel = before.body.travelChoices[0];
  assert.equal((await request('POST', '/recruiter-outreach', { findWeekly: true })).code, 200);
  assert.equal((await request('POST', '/recruiter-outreach/check', { confirm: true })).body.check.state, 'ok');
  const pending = request('POST', '/recruiter-find');
  try {
    await Promise.race([slow.entered, pending.then(() => assert.fail('finder never reached the web search'))]);
    assert.equal((await request('POST', '/recruiter-outreach', { resumeLink: changedLink, travel, findWeekly: false })).code, 200);
  } finally { slow.release(); }
  const done = await pending;
  const current = (await request('GET', '/recruiter-outreach')).body;
  assert.equal(done.code, 200);
  assert.equal(current.resumeLinkSaved, changedLink);
  assert.equal(current.travelSaved, travel);
  assert.equal(current.findWeekly, false);
  assert.equal(current.check.state, 'stale');
  assert.equal(done.body.notes, false);
  assert.equal(current.lastFind.at, done.body.at);
});

test('a weekly Finder completion respects opt-out while search is pending', { timeout: 8000 }, async () => {
  const slow = deferredWebResult({ ok: true, results: results('all') });
  const request = settingsFixture('settings-race-weekly', { search: slow.result });
  assert.equal((await request('POST', '/recruiter-outreach', { findWeekly: true })).code, 200);
  const pending = request('POST', '/recruiter-find', { scheduled: true });
  try {
    await Promise.race([slow.entered, pending.then(() => assert.fail('weekly finder never reached the web search'))]);
    assert.equal((await request('POST', '/recruiter-outreach', { findWeekly: false })).code, 200);
  } finally { slow.release(); }
  assert.deepEqual((await pending).body, { ok: true, skipped: 'off' });
  assert.equal((await request('GET', '/recruiter-outreach')).body.findWeekly, false);
  assert.equal((await request('GET', '/recruiters')).body.recruiters.length, 0);
});

test('a deferred résumé check preserves newer link and consent settings', { timeout: 8000 }, async () => {
  const slow = deferredWebResult({ status: 200, content: 'Director of Platform Engineering, Contoso Defense Systems' });
  const request = settingsFixture('settings-race-link-check', { read: slow.result });
  const changedLink = 'https://resume.example.test/updated';
  assert.equal((await request('POST', '/recruiter-outreach', { findWeekly: true })).code, 200);
  const pending = request('POST', '/recruiter-outreach/check');
  try {
    await Promise.race([slow.entered, pending.then(() => assert.fail('résumé check never reached the page read'))]);
    assert.equal((await request('POST', '/recruiter-outreach', { resumeLink: changedLink, findWeekly: false })).code, 200);
  } finally { slow.release(); }
  const done = await pending;
  const current = (await request('GET', '/recruiter-outreach')).body;
  assert.equal(current.resumeLinkSaved, changedLink);
  assert.equal(current.findWeekly, false);
  assert.equal(current.check.state, 'unchecked');
  assert.equal(done.code, 409);
});

// ---- the page in Chromium -----------------------------------------------------------------------------------------
let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });
const API = '/api/career-hunter';
function callNow(method, pathname, body = {}) {
  const found = withSearch.find(method, pathname);
  if (!found) return { status: 404, json: { error: 'not registered' } };
  const out = { status: 200, json: null };
  const res = { status(c) { out.status = c; return res; }, json(b) { out.json = b; return res; } };
  found.handler({ oidc: { user: { sub: SUB } }, body: body || {}, query: {}, params: found.params, headers: {} }, res);
  return out;
}
const api = ({ method, url, body }) => (url.pathname.startsWith(API + '/recruiter') ? callNow(method, url.pathname.slice(API.length), body) : { json: {} });

for (const [device, size] of [['phone', PHONE], ['desktop', DESKTOP]]) {
  test(`New this week offers Find recruiters, says what it never does in LinkedIn, and shows who it found, on ${device}`, { timeout: 20000 }, async () => {
    const db = new DatabaseSync(userDb);
    db.exec("DELETE FROM recruiter_firms WHERE source = 'web-search'");
    db.close();
    const screen = await openScreen(browser, 'career-recruiters.html', api, size, '?view=new', API + '/recruiters-ui');
    try {
      const page = screen.page;
      await page.route('**/api/career-hunter/recruiter-find', async (route) => {
        const out = await call(withSearch, 'POST', '/recruiter-find');
        await route.fulfill({ status: out.code, contentType: 'application/json', body: JSON.stringify(out.body) });
      });
      const card = page.locator('#findCard');
      await card.waitFor();
      assert.match(await card.innerText(), /never searches, connects or sends inside LinkedIn/);
      await page.getByRole('button', { name: 'Find recruiters now' }).click();
      await page.locator('#findMsg').filter({ hasText: '3 new recruiters added to Your list' }).waitFor({ timeout: 8000 });
      const morgan = page.locator('article[data-entry]').filter({ hasText: 'Morgan Fixture' });
      await morgan.waitFor();
      assert.match(await morgan.innerText(), /Principal Sr\. Talent Acquisition Specialist · Litware Avionics · Fort Walton Beach, Florida/);
      assert.equal(await morgan.getByRole('link', { name: 'Open profile' }).getAttribute('href'), 'https://www.linkedin.com/in/morgan-fixture');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    } finally { await screen.context.close(); }
  });
}
