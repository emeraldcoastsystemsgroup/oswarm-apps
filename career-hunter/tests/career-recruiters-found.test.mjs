/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Build 4 of the Career assessment of 2026-12-01, first slice: the real compiled recruiter routes over a real per-person SQLite store and a real SQLite job list with the nine staffing agencies the assessment named, an in-house employer and roles inside and outside the person's area. Agencies come with their in-area roles and the posting each was found through; a pasted list of 20 goes in once with duplicates merged; entries kept before these fields read "June list"; marking one Contacted sets a follow-up 7 days on that Home shows when due; the page and Home show it in Chromium.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Review of Store 1300: Home says "2 new recruiters in your area" and an agency card "of 3 in the roles the job list follows"; neither claims the job list's tracked roles are the person's own kind of role.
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
const today = require('../tools/career-today.js');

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

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-recruiters-found-'));
process.env.JOBHUNTER_STORE_ROOT = root;
const { modules } = loadCompiledModules({ recruiters: 'routes/career-recruiter-routes.js', store: 'routes/career-user-store.js' },
  { 'better-sqlite3': SqliteAdapter });
const router = createRouter();
modules.recruiters.registerCareerRecruiterRoutes(router);
const SUB = 'invented-seeker';
const { userDb, userDir, corpusDb } = modules.store.userPaths(SUB);
const NOW = Date.now(), DAY = 86400000;
const iso = (days) => new Date(NOW - days * DAY).toISOString();
const AGENCIES = ['Robert Half', 'Insight Global', 'TEKsystems (c/o Allegis Group)', 'Experis', 'The Judge Group',
  'ClearanceJobs Workforce Solutions', 'GTSC Talent Solutions', 'Chipton Ross', 'Syntax'];

/** The shared job list: nine agencies, one in-house employer, roles near Destin, remote, far away and out of lane. */
function jobList() {
  fs.mkdirSync(path.dirname(corpusDb), { recursive: true });
  const db = new DatabaseSync(corpusDb);
  db.exec(`CREATE TABLE companies (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE postings_corpus (id INTEGER PRIMARY KEY, company_id INTEGER, ats_job_id TEXT, title TEXT, url TEXT, location TEXT,
      city TEXT, state TEXT, lat REAL, lon REAL, remote INTEGER, active INTEGER, target_role INTEGER, first_seen_at TEXT, posted_date TEXT);`);
  const company = db.prepare('INSERT INTO companies VALUES (?, ?)'), posting = db.prepare(`INSERT INTO postings_corpus
    (id, company_id, ats_job_id, title, url, location, city, state, lat, lon, remote, active, target_role, first_seen_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  let id = 100;
  const add = (companyId, title, place, seenDaysAgo, lane = 1, active = 1) => {
    id++;
    const [location, city, state, lat, lon, remote] = place === 'remote' ? ['Remote', null, null, null, null, 1]
      : place === 'near' ? ['Fort Walton Beach, FL', 'Fort Walton Beach', 'FL', 30.4058, -86.6188, 0] : ['Seattle, WA', 'Seattle', 'WA', 47.6062, -122.3321, 0];
    posting.run(id, companyId, String(id), title, `https://jobs.example.test/${id}`, location, city, state, lat, lon, remote, active, lane, iso(seenDaysAgo));
  };
  AGENCIES.forEach((name, i) => {
    company.run(i + 1, name);
    add(i + 1, 'Cloud Platform Engineer', 'remote', i < 3 ? 2 : 20);
    add(i + 1, 'DevSecOps Engineer', i === 0 ? 'near' : 'remote', 30);
    add(i + 1, 'Systems Engineer', 'far', 1);
    add(i + 1, 'Warehouse Associate', 'remote', 1, 0);
  });
  company.run(20, 'Northwind Systems');
  add(20, 'Cloud Platform Engineer', 'remote', 1);
  db.close();
  return id;
}

/** The person: an area, three entries kept in June 2026 and a saved job at Northwind Systems. */
function person() {
  fs.mkdirSync(userDir, { recursive: true });
  fs.writeFileSync(path.join(userDir, 'job-search-scope.json'), JSON.stringify({ version: 1, near: 'Destin, FL', lat: 30.3935,
    lon: -86.4958, radiusMiles: 80, includeRemote: true }));
  const db = new DatabaseSync(userDb);
  db.exec(modules.recruiters.engineUserSchema());
  db.exec(`CREATE TABLE IF NOT EXISTS user_signals (posting_id INTEGER PRIMARY KEY, status TEXT DEFAULT 'new')`);
  const june = db.prepare("INSERT INTO recruiter_firms (firm, bucket, contact_name, contact_link, status, sort_order, updated_at) VALUES (?, 'Cleared / GovTech', ?, ?, 'To contact', ?, '2026-06-05 14:00:00')");
  june.run('Northwind Systems Inc.', 'Avery Fixture', 'mailto:avery@northwind.example', 1);
  june.run('Contoso Federal', 'Blake Fixture', 'https://www.linkedin.com/in/blake-fixture', 2);
  june.run('Fabrikam Defense', null, null, 3);
  db.prepare("INSERT INTO user_signals (posting_id, status) VALUES (?, 'saved')").run(jobList());
  db.close();
}
person();
after(() => fs.rmSync(root, { recursive: true, force: true }));

/** Drive one registered route as the person and return its status and body. */
async function call(method, pathname, body = {}) {
  const found = router.find(method, pathname);
  assert.ok(found, `${method} ${pathname} is registered`);
  const out = { code: 200, body: null };
  const res = { status(c) { out.code = c; return res; }, json(b) { out.body = b; return res; } };
  await found.handler({ oidc: { user: { sub: SUB } }, body, query: {}, params: found.params, headers: {} }, res);
  return out;
}

/** A list of 20 a person pastes: 3 lines repeat another line, 2 are people already kept, 15 are new. */
function pastedList() {
  const rows = ['Company,Name,Email,Phone,Title'];
  for (let n = 1; n <= 15; n++) rows.push(`Invented Staffing ${n},Recruiter ${n},recruiter${n}@staffing${n}.example,850-555-01${String(n).padStart(2, '0')},Technical Recruiter`);
  rows.push('Invented Staffing 1,Recruiter 1,RECRUITER1@staffing1.example,,', '"Invented Staffing 2, LLC",Recruiter 2,recruiter2@staffing2.example,,',
    'Invented Staffing 3,Recruiter 3,recruiter3@staffing3.example,,Senior Recruiter');
  rows.push('Northwind Systems,Avery Fixture,avery@northwind.example,850-555-0199,Talent Partner', 'Contoso Federal,Blake Fixture,,850-555-0198,');
  return rows.join('\n');
}

test('the nine staffing agencies in the job list come with their roles in the person\'s area and the posting each was found through', async () => {
  const { code, body } = await call('GET', '/recruiter-agencies');
  assert.equal(code, 200, JSON.stringify(body));
  assert.equal(body.agencies.length, 9, 'the in-house employer is not an agency');
  assert.equal(body.area, 'Destin, FL, 80 miles, remote included');
  for (const agency of body.agencies) {
    assert.equal(agency.inArea, 2, `${agency.firm}: the remote and near roles, not Seattle, not the warehouse`);
    assert.equal(agency.roles, 3, `${agency.firm}: open roles in the roles the job list follows, anywhere`);
    assert.match(agency.found.url, /^https:\/\/jobs\.example\.test\/\d+$/);
    assert.equal(agency.found.title, 'Cloud Platform Engineer', 'the newest in-area posting');
    assert.deepEqual(agency.places, ['Cloud Platform Engineer', 'DevSecOps Engineer']);
  }
  assert.equal(body.agencies.find((a) => a.firm === 'Robert Half').remote, 1, 'one remote, one near Destin');
  assert.deepEqual(body.agencies.filter((a) => a.isNew).map((a) => a.firm).sort(), ['Insight Global', 'Robert Half', 'TEKsystems (c/o Allegis Group)']);
  assert.equal(body.newThisWeek, 3);
});

test('a pasted list of 20 goes in once with its duplicates merged, and the June entries say so', async () => {
  const first = await call('POST', '/recruiter-import', { text: pastedList(), label: 'List from a friend' });
  assert.equal(first.code, 200, JSON.stringify(first.body));
  assert.deepEqual([first.body.added, first.body.merged, first.body.duplicates, first.body.unreadable], [15, 2, 3, 0]);
  const again = await call('POST', '/recruiter-import', { text: pastedList(), label: 'List from a friend' });
  assert.deepEqual([again.body.added, again.body.merged], [0, 0], 'a second import adds nothing twice');
  const { body } = await call('GET', '/recruiters');
  assert.equal(body.recruiters.length, 18);
  const northwind = body.recruiters.find((r) => r.firm === 'Northwind Systems Inc.');
  assert.equal(northwind.contact_phone, '850-555-0199', 'a kept entry gains what it lacked');
  assert.equal(northwind.contact_link, 'mailto:avery@northwind.example', 'and keeps what it had');
  assert.equal(northwind.source_label, 'June list');
  assert.deepEqual(northwind.jobs.map((job) => job.status), ['saved'], 'the person\'s saved job at that firm is linked');
  assert.equal(body.recruiters.find((r) => r.firm === 'Invented Staffing 7').source_label, 'List from a friend');
  assert.equal(body.recruiters.find((r) => r.firm === 'Invented Staffing 3').contact_role, 'Technical Recruiter');
  assert.equal((await call('POST', '/recruiter-import', { text: '' })).code, 400);
});

test('marking a recruiter Contacted sets a follow-up 7 days on, and Home names it once it is due', async () => {
  const { body } = await call('GET', '/recruiters');
  const contoso = body.recruiters.find((r) => r.firm === 'Contoso Federal');
  assert.equal((await call('POST', `/recruiters/${contoso.id}`, { status: 'Contacted' })).body.ok, true);
  const saved = (await call('GET', '/recruiters')).body.recruiters.find((r) => r.id === contoso.id);
  assert.equal(saved.source_label, 'June list', 'a June entry stays the June list after it is written again');
  const day = new Date().toISOString().slice(0, 10);
  assert.equal(saved.date_contacted, day);
  assert.equal(saved.followup_date, new Date(Date.parse(day) + 7 * DAY).toISOString().slice(0, 10));
  const plan = (now) => today.plan({ resume: { hasResume: true }, recruiters: [saved] }, now).steps.map((s) => s.id);
  assert.ok(!plan(Date.now()).includes('recruiters'), 'not due yet');
  assert.ok(plan(Date.parse(saved.followup_date) + 3600000).includes('recruiters'), 'due on its day');
  const kept = await call('POST', `/recruiters/${contoso.id}`, { status: 'Contacted', followup_date: '2027-01-04' });
  assert.equal(kept.body.ok, true);
  assert.equal((await call('GET', '/recruiters')).body.recruiters.find((r) => r.id === contoso.id).followup_date, '2027-01-04', 'a date given is kept');
});

test('keeping an agency puts it in the list once, marked as found in the job list', async () => {
  const before = (await call('GET', '/recruiter-agencies')).body.agencies.find((a) => a.firm === 'Robert Half');
  const kept = await call('POST', '/recruiters', { firm: before.firm, kind: 'agency', source: 'job-list', places: before.places.join(', '),
    source_url: before.found.url, source_date: before.found.firstSeen.slice(0, 10) });
  assert.equal(kept.code, 201);
  const after = (await call('GET', '/recruiter-agencies')).body;
  assert.equal(after.agencies.find((a) => a.firm === 'Robert Half').trackedId, kept.body.id);
  assert.equal(after.newThisWeek, 2);
  const row = (await call('GET', '/recruiters')).body.recruiters.find((r) => r.id === kept.body.id);
  assert.deepEqual([row.kind, row.source_label, row.source_url], ['agency', 'Job list', before.found.url]);
});

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });
const API = '/api/career-hunter';
const entries = [['home', 'home'], ['recruiters', 'recruiters-ui'], ['board', 'board-native']].map(([id, p]) => ({
  id: 'tool-career-' + id, label: id, toolUi: { iframeUrl: API + '/' + p, visibilityToolName: 'career-' + id } }));

/** One registered route run synchronously, as the person: the recruiter handlers answer before they return. */
function callNow(method, pathname, body = {}) {
  const found = router.find(method, pathname);
  if (!found) return { status: 404, json: { error: 'not registered' } };
  const out = { status: 200, json: null };
  const res = { status(c) { out.status = c; return res; }, json(b) { out.json = b; return res; } };
  found.handler({ oidc: { user: { sub: SUB } }, body: body || {}, query: {}, params: found.params, headers: {} }, res);
  return out;
}

/** The pages' reads: recruiter routes answer from the real compiled handlers, the rest as an ordinary person. */
function api({ method, url, body }) {
  const p = url.pathname;
  if (p === '/api/ui/profile') return { json: { profile: { ribbon: { items: entries } } } };
  if (p.startsWith(API + '/recruiter')) return callNow(method, p.slice(API.length), body);
  if (p === API + '/resume/state') return { json: { hasResume: true, roles: 2 } };
  return { json: {} };
}

for (const [device, size] of [['phone', PHONE], ['desktop', DESKTOP]]) {
  test(`Recruiters shows the agencies with the posting each came from, and Home names the new ones, on ${device}`, { timeout: 20000 }, async () => {
    const screen = await openScreen(browser, 'career-recruiters.html', api, size, '?view=agencies', API + '/recruiters-ui');
    try {
      const card = screen.page.locator('article[data-agency]').filter({ hasText: 'Insight Global' });
      await card.waitFor({ timeout: 6000 });
      assert.equal(await screen.page.locator('article[data-agency]').count(), 9);
      assert.match(await card.innerText(), /2 open roles in your area \(2 remote\) of 3 in the roles the job list follows/);
      assert.equal(await card.getByRole('link', { name: 'Cloud Platform Engineer' }).count(), 1, 'the posting it was found through');
      await screen.page.getByRole('button', { name: 'Your list' }).click();
      await screen.page.getByText('From: June list').first().waitFor();
      assert.ok(await screen.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    } finally { await screen.context.close(); }
    const home = await openScreen(browser, 'career-home.html', api, size, '', API + '/home');
    try {
      const step = home.page.locator('#today li[data-step="new-recruiters"]');
      await step.waitFor({ timeout: 6000 });
      assert.match(await step.innerText(), /2 new recruiters in your area/);
    } finally { await home.context.close(); }
  });
}
