/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | CAR-6 part 1 (Career 1.80.31): the intro note a person sends a recruiter. Over the pure writer: a note never passes 300 characters (a person's longer wording is refused, a record that cannot fit is refused, not cut); no character outside plain ASCII reaches it, whatever the record, the recruiter or the person typed; no word that is not the record's, the criteria's or the template's appears, and the recruiter's specialty, city and firm never do; the criteria alone decide the "open to" sentence, and "remote" never stands without its travel. Over the real compiled routes and a real per-person SQLite store, an invented person: no note is offered before the résumé link's check holds; the kernel's page reader passes a page that names the latest employer and title and fails one that does not; without the reader the person's own word is kept; a change of the latest role voids the check; the travel told to recruiters wins over Saved answers. In Chromium: Your note says in plain words that nothing searches or sends inside LinkedIn, and Write note, Copy note and Open profile work on an entry.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Review 1309: the expected note keeps a clearance's unstated
 * status unstated instead of inventing Active.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | The matching area is a search preference, not the person's
 * residence; the note and its permitted template words say Looking near.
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
const intro = require('../lib/career-recruiter-intro.js');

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

const NOW = Date.parse('2026-12-02T12:00:00Z');
const LINK = 'https://resume.example.test/jordan';
/** An invented person's record: three employers, the latest current, a clearance and a résumé link. */
const RECORD = {
  profile: { name: 'Jordan Fixture', clearance: 'DoD Secret', web_presence: { resume: LINK } },
  roles: [
    { title: 'Director of Platform Engineering', org: 'Contoso Defense Systems', start: '2017-01', end: 'Present' },
    { title: 'Systems Developer', org: 'Northwind Traders', start: '2006-01', end: '2016-12' },
    { title: 'Help Desk Analyst', org: 'Tailspin Toys', start: '2000-03', end: '2005-12' },
    { title: 'Private Advisory Work', org: 'Unlisted Partner', start: '2019-01', end: '2019-06', public: false },
  ],
};
const AREA = { version: 1, near: 'Destin, FL', lat: 30.3935, lon: -86.4958, radiusMiles: 80, includeRemote: true };
const facts = (over = {}) => intro.factsOf({ careerDb: RECORD, saved: [], area: AREA, travel: 'Up to 50%', resumeLink: '', now: NOW, ...over });

test('the note is written from the record and the criteria, and no fact outside them appears', () => {
  const out = intro.writeNote(facts(), { contact_name: 'Cesar Ruben Santos', contact_role: 'Healthcare IT Recruiter', firm: 'Fabrikam Staffing', area: 'Boise, ID' });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.note, "Hi Cesar,\nLooking near Destin, FL. I have 21 years with Northwind Traders and Contoso Defense Systems, most recently as Director of "
    + 'Platform Engineering. DoD relevant certifications. Open to local or remote work with up to 50% travel. Resume: https://resume.example.test/jordan -Jordan');
  assert.ok(out.note.length <= 300);
  const template = new Set("hi hello looking near i have years with and most recently as active clearance open to local or remote work with up no travel resume".split(' '));
  // 21: the whole years its dated roles at the two named employers add up to (Northwind 2006 to 2016, Contoso 2017 to now).
  const known = `${JSON.stringify(RECORD)} ${JSON.stringify(AREA)} up to 50% Cesar 21`.toLowerCase();
  for (const word of out.note.toLowerCase().split(/[^a-z0-9%']+/).filter(Boolean)) {
    assert.ok(template.has(word) || known.includes(word), `"${word}" is in the record, the criteria or the template`);
  }
  for (const theirs of ['healthcare', 'boise', 'fabrikam', 'staffing', 'unlisted', 'advisory']) assert.ok(!out.note.toLowerCase().includes(theirs), theirs);
  const other = intro.writeNote(facts(), { contact_name: 'Melanie Otaluka', contact_role: 'National Government Services Recruiter' });
  assert.equal(other.note.split('\n')[1], out.note.split('\n')[1], 'the recruiter\'s specialty changes nothing but the greeting');
});

test('a note never passes 300 characters: a longer wording is refused and a record that cannot fit is refused, not cut', () => {
  assert.deepEqual(intro.ownNote('x'.repeat(300)).ok, true);
  const long = intro.ownNote('x'.repeat(301));
  assert.equal(long.ok, false);
  assert.equal(long.code, 'too_long');
  const wordy = { ...RECORD, roles: [{ title: 'T'.repeat(90), org: 'Contoso ' + 'Very Long Holding Company Name '.repeat(5), start: '2010-01', end: 'Present' }],
    profile: { ...RECORD.profile, web_presence: { resume: 'https://resume.example.test/' + 'a'.repeat(150) } } };
  const refused = intro.writeNote(facts({ careerDb: wordy }), { contact_name: 'Joe' });
  assert.equal(refused.ok, false);
  assert.equal(refused.code, 'too_long');
  const shortened = intro.writeNote(facts({ careerDb: { ...RECORD, roles: RECORD.roles.map((r) => ({ ...r, title: r.title + ' and Distinguished Principal Architect' })) } }), { contact_name: 'Joe' });
  assert.equal(shortened.ok, true);
  assert.ok(shortened.note.length <= 300, 'a long title is left out before anything is cut');
  assert.ok(!shortened.note.includes('Distinguished'));
});

test('no character outside plain ASCII reaches a note, from the record, the recruiter or the person\'s own wording', () => {
  const accented = { profile: { name: 'José Fixture', clearance: '“Top Secret”', web_presence: { resume: LINK } },
    roles: [{ title: 'Ingénieur – Plateforme', org: 'Société Générale Défense', start: '2010-01', end: 'Present' }] };
  const out = intro.writeNote(facts({ careerDb: accented, area: { ...AREA, near: 'Pointe-à-Pitre, GP' } }), { contact_name: 'Zoë Ångström' });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(out.note, /^[\x20-\x7e\n]+$/, out.note);
  assert.match(out.note, /Societe Generale Defense/);
  assert.match(out.note, /^Hi Zoe,/);
  const own = intro.ownNote('Hi Zoë,\nRésumé — see my site… “thanks”');
  assert.equal(own.ok, true);
  assert.equal(own.changed, true);
  assert.equal(own.note, 'Hi Zoe,\nResume - see my site... "thanks"');
  assert.match(intro.ownNote('Hi there​ 🙂').note, /^[\x20-\x7e\n]+$/);
});

test('the criteria decide the "open to" sentence, and "remote" never stands without its travel', () => {
  assert.equal(intro.openTo(AREA, 'Up to 50%'), 'Open to local or remote work with up to 50% travel.');
  assert.equal(intro.openTo(AREA, 'None'), 'Open to local or remote work with no travel.');
  assert.equal(intro.openTo(AREA, ''), 'Open to local work.', 'no travel saved: remote is left out');
  assert.equal(intro.openTo({ ...AREA, includeRemote: false }, 'Up to 25%'), 'Open to local work with up to 25% travel.');
  assert.equal(intro.openTo(null, 'Up to 50%'), '', 'no saved area: no sentence at all');
  const none = intro.writeNote(facts({ area: null }), { contact_name: 'Joe' });
  assert.ok(!/open to|remote|local/i.test(none.note), none.note);
});

// ---- the real compiled routes over a real per-person store ------------------------------------------------------
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-recruiter-intro-'));
process.env.JOBHUNTER_STORE_ROOT = root;
const { modules } = loadCompiledModules({ recruiters: 'routes/career-recruiter-routes.js', outreach: 'routes/career-recruiter-outreach-routes.js',
  store: 'routes/career-user-store.js' }, { 'better-sqlite3': SqliteAdapter });
const SUB = 'invented-seeker';
const { userDb, userDir } = modules.store.userPaths(SUB);
/** What the kernel's page reader answers for the résumé link; null means this installation offers no reader. */
let served = null;
const kernel = { web: { read: async ({ url }) => { if (url !== LINK) throw new Error('not the link'); return served; } } };
const withReader = createRouter(), withoutReader = createRouter();
for (const [router, ctx] of [[withReader, kernel], [withoutReader, {}]]) {
  modules.recruiters.registerCareerRecruiterRoutes(router);
  modules.outreach.registerCareerRecruiterOutreachRoutes(router, ctx);
}
let entryId;
before(() => {
  fs.mkdirSync(userDir, { recursive: true });
  fs.writeFileSync(path.join(userDir, 'career_db.json'), JSON.stringify(RECORD));
  fs.writeFileSync(path.join(userDir, 'job-search-scope.json'), JSON.stringify(AREA));
  fs.writeFileSync(path.join(userDir, 'apply_profile.json'), JSON.stringify({ travel_for_work: 'Up to 25%' }));
  const db = new DatabaseSync(userDb);
  db.exec(modules.recruiters.engineUserSchema());
  entryId = Number(db.prepare("INSERT INTO recruiter_firms (firm, contact_name, contact_role, contact_link, status, sort_order, updated_at) VALUES ('Fabrikam Staffing', 'Cesar Ruben Santos', 'Healthcare IT Recruiter', 'https://www.linkedin.com/in/cesar-fixture', 'To contact', 1, datetime('now'))").run().lastInsertRowid);
  db.close();
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

async function call(router, method, pathname, body = {}) {
  const found = router.find(method, pathname);
  assert.ok(found, `${method} ${pathname} is registered`);
  const out = { code: 200, body: null };
  const res = { status(c) { out.code = c; return res; }, json(b) { out.body = b; return res; } };
  await found.handler({ oidc: { user: { sub: SUB } }, body, query: {}, params: found.params, headers: {} }, res);
  return out;
}

test('no note is offered until the résumé link is checked, and the kernel\'s reader passes only a page showing the latest role', async () => {
  const first = await call(withReader, 'GET', '/recruiter-outreach');
  assert.equal(first.code, 200, JSON.stringify(first.body));
  assert.equal(first.body.check.state, 'unchecked');
  assert.equal(first.body.resumeLink, LINK, 'the link the record keeps');
  assert.equal(first.body.travel, 'Up to 25%', 'Saved answers\' travel until one is saved for recruiters');
  const early = await call(withReader, 'POST', `/recruiters/${entryId}/intro`);
  assert.equal(early.code, 409, 'no note before the check');
  served = { status: 200, title: 'Jordan Fixture', content: 'Systems Developer at Northwind Traders. Contoso Defense Systems.' };
  const stale = await call(withReader, 'POST', '/recruiter-outreach/check');
  assert.equal(stale.body.check.state, 'failed');
  assert.match(stale.body.check.reason, /does not show your latest role, Director of Platform Engineering/);
  assert.equal((await call(withReader, 'POST', `/recruiters/${entryId}/intro`)).code, 409, 'an out-of-date résumé page offers no note');
  served = { status: 404, title: 'Not found', content: '' };
  assert.match((await call(withReader, 'POST', '/recruiter-outreach/check')).body.check.reason, /answered 404/);
  served = { status: 200, title: 'Jordan Fixture', content: 'Director of Platform Engineering, Contoso Defense Systems (2017 to now).' };
  const ok = await call(withReader, 'POST', '/recruiter-outreach/check');
  assert.equal(ok.body.check.state, 'ok');
  assert.equal(ok.body.check.by, 'career');
  assert.equal((await call(withReader, 'POST', '/recruiter-outreach', { travel: 'Up to 50%' })).code, 200);
  const note = await call(withReader, 'POST', `/recruiters/${entryId}/intro`);
  assert.equal(note.code, 200, JSON.stringify(note.body));
  assert.match(note.body.note, /^Hi Cesar,\n/);
  assert.match(note.body.note, /Open to local or remote work with up to 50% travel\./, 'the travel told to recruiters wins over Saved answers');
  assert.ok(!/healthcare/i.test(note.body.note));
  const listed = (await call(withReader, 'GET', '/recruiters')).body.recruiters.find((r) => r.id === entryId);
  assert.equal(listed.intro_note, note.body.note, 'the entry holds its note');
});

test('without the kernel\'s reader the person\'s word is kept, and a new latest role voids any check', async () => {
  const manual = await call(withoutReader, 'POST', '/recruiter-outreach/check');
  assert.equal(manual.code, 409);
  assert.equal(manual.body.manual, true);
  const word = await call(withoutReader, 'POST', '/recruiter-outreach/check', { confirm: true });
  assert.equal(word.body.check.state, 'ok');
  assert.equal(word.body.check.by, 'you');
  assert.equal((await call(withoutReader, 'POST', `/recruiters/${entryId}/intro`)).code, 200);
  const moved = { ...RECORD, roles: [{ title: 'Vice President, Engineering', org: 'Woodgrove Bank', start: '2026-11', end: 'Present' }, ...RECORD.roles] };
  fs.writeFileSync(path.join(userDir, 'career_db.json'), JSON.stringify(moved));
  assert.equal((await call(withoutReader, 'GET', '/recruiter-outreach')).body.check.state, 'stale');
  assert.equal((await call(withoutReader, 'POST', `/recruiters/${entryId}/intro`)).code, 409, 'no note from a check of the old résumé');
  fs.writeFileSync(path.join(userDir, 'career_db.json'), JSON.stringify(RECORD));
});

test('the person\'s own wording is kept plain, and over 300 characters is refused', async () => {
  const long = await call(withReader, 'POST', `/recruiters/${entryId}/intro`, { text: 'y'.repeat(301) });
  assert.equal(long.code, 400);
  const own = await call(withReader, 'POST', `/recruiters/${entryId}/intro`, { text: 'Hi Cesar, my Résumé — https://resume.example.test/jordan' });
  assert.equal(own.code, 200);
  assert.equal(own.body.note, 'Hi Cesar, my Resume - https://resume.example.test/jordan');
  assert.equal(own.body.changed, true);
  assert.equal((await call(withReader, 'POST', '/recruiter-outreach', { travel: 'Sometimes' })).code, 400);
  assert.equal((await call(withReader, 'POST', '/recruiter-outreach', { resumeLink: 'javascript:alert(1)' })).code, 400);
});

// ---- the page in Chromium -----------------------------------------------------------------------------------------
let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });
const API = '/api/career-hunter';

/** One registered route run synchronously, as the person: the handlers the page calls answer before they return. */
function callNow(method, pathname, body = {}) {
  const found = withReader.find(method, pathname);
  if (!found) return { status: 404, json: { error: 'not registered' } };
  const out = { status: 200, json: null };
  const res = { status(c) { out.status = c; return res; }, json(b) { out.json = b; return res; } };
  found.handler({ oidc: { user: { sub: SUB } }, body: body || {}, query: {}, params: found.params, headers: {} }, res);
  return out;
}
function api({ method, url, body }) {
  const p = url.pathname;
  if (p.startsWith(API + '/recruiter')) return callNow(method, p.slice(API.length), body);
  return { json: {} };
}

for (const [device, size] of [['phone', PHONE], ['desktop', DESKTOP]]) {
  test(`Your note says what Career does not do in LinkedIn, and an entry's note is written, copied and its profile opened, on ${device}`, { timeout: 20000 }, async () => {
    served = { status: 200, title: 'Jordan Fixture', content: 'Director of Platform Engineering, Contoso Defense Systems.' };
    assert.equal((await call(withReader, 'POST', '/recruiter-outreach/check')).body.check.state, 'ok');
    const screen = await openScreen(browser, 'career-recruiters.html', api, size, '?view=list', API + '/recruiters-ui');
    try {
      const page = screen.page;
      await page.locator('#linkedinRule').waitFor();
      assert.match(await page.locator('#linkedinRule').innerText(), /does not search, connect or send messages inside LinkedIn, and no automation reads LinkedIn pages/);
      await page.locator('#checkMsg').filter({ hasText: 'Career read this link' }).waitFor({ timeout: 6000 });
      const panel = page.locator('details.intro').first();
      await panel.locator('summary').click();
      await panel.getByRole('button', { name: /Write (note|it again)/ }).click();
      await panel.locator('[data-msg]').filter({ hasText: 'Written from your Career record' }).waitFor();
      const note = await panel.locator('textarea').inputValue();
      assert.match(note, /^Hi Cesar,\n/);
      assert.equal(await panel.locator('[data-count]').innerText(), `${note.length}/300`);
      await panel.getByRole('button', { name: 'Copy note' }).click();
      await panel.locator('[data-msg]').filter({ hasText: `Copied (${note.length} characters)` }).waitFor();
      // The fixture origin is plain http, where a browser offers no clipboard API: the page selects the whole note and copies it.
      assert.equal(await panel.locator('textarea').evaluate((box) => box.value.slice(box.selectionStart, box.selectionEnd)), note, 'the whole note is what was copied');
      const profile = panel.getByRole('link', { name: 'Open profile' });
      assert.equal(await profile.getAttribute('href'), 'https://www.linkedin.com/in/cesar-fixture');
      assert.equal(await profile.getAttribute('target'), '_blank');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    } finally { await screen.context.close(); }
  });
}
