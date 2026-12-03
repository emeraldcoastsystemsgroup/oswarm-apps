/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | CAR-6 part 3 (Career 1.80.33): a recruiter's mail and LinkedIn's notices about them are linked on their entry with a two-line summary. Through the real mail check over a scripted mailbox (every call a GET) and the real compiled recruiter routes on a real per-person SQLite store: mail from a kept recruiter's own address is kept whatever its words, and LinkedIn's signed notice that names a kept recruiter in full is kept with no link of LinkedIn's, both as linked (never new leads), while a look-alike notice and one naming a stranger are not; each entry lists its messages newest first, two lines each, and an entry added later links the mail that came before it. Over the linker: e-mail and full-name matches only, accents and case ignored, one-word names never, a message set aside never, at most five; the summary drops the greeting and stays within 160 characters. In Chromium: Messages (N) on an entry with its two lines and Open in Gmail.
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
const mail = require('../lib/career-email-updates');
const linked = require('../lib/career-recruiter-messages.js');
const engine = fs.readFileSync(new URL('../engine/jobhunter/db.py', import.meta.url), 'utf8');

class SqliteAdapter {
  constructor(filename, options = {}) { this.db = new DatabaseSync(filename.startsWith('file:') ? new URL(filename) : filename, { readOnly: Boolean(options.readonly) }); }
  exec(sql) { this.db.exec(sql); return this; }
  prepare(sql) { const s = this.db.prepare(sql); return { get: (...a) => s.get(...a), all: (...a) => s.all(...a), run: (...a) => s.run(...a) }; }
  pragma(sql) { return this.prepare(`PRAGMA ${sql}`).all(); }
  close() { this.db.close(); }
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-recruiter-linked-'));
process.env.JOBHUNTER_STORE_ROOT = root;
const { modules } = loadCompiledModules({ recruiters: 'routes/career-recruiter-routes.js', store: 'routes/career-user-store.js' },
  { 'better-sqlite3': SqliteAdapter });
const router = createRouter();
modules.recruiters.registerCareerRecruiterRoutes(router);
const SUB = 'invented-avery';
const { userDir, userDb } = modules.store.userPaths(SUB);
after(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = Date.parse('2026-12-02T12:00:00Z'), HOUR = 3600000;
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64url');
const SIGNED = 'mx.google.com; dkim=pass header.i=@linkedin.com header.s=d2048-2021-q4 header.b=abc; spf=pass smtp.mailfrom=bounce@linkedin.com; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=linkedin.com';
function message(id, at, { from, subject, text, snippet = '', headers = [] }) {
  return { id, threadId: 't-' + id, internalDate: String(at), snippet, payload: { mimeType: 'text/plain',
    headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }, ...headers], body: { data: b64(text) } } };
}
const MESSAGES = [
  message('kept-plain', NOW - 2 * HOUR, { from: 'Riley Fixture <Riley@NorthStaffing.example>', subject: 'Following up',
    snippet: 'Hi Avery, Thanks for the note. Let us talk Tuesday at 10 about the team. Best, Riley', text: 'Hi Avery,\n\nThanks for the note. Let us talk Tuesday at 10 about the team.\n\nBest, Riley' }),
  message('li-notice', NOW - 3 * HOUR, { from: 'LinkedIn <invitations@linkedin.com>', subject: 'Morgan Fixture accepted your invitation',
    snippet: 'Morgan Fixture accepted your invitation. Start a conversation.', headers: [{ name: 'Authentication-Results', value: SIGNED }],
    text: 'See profile: https://www.linkedin.com/comm/in/morgan-fixture?midToken=AQHsecret&trk=eml' }),
  message('li-stranger', NOW - 4 * HOUR, { from: 'LinkedIn <invitations@linkedin.com>', subject: 'Taylor Stranger accepted your invitation',
    headers: [{ name: 'Authentication-Results', value: SIGNED }], text: 'See profile: https://www.linkedin.com/comm/in/taylor' }),
  message('li-forged', NOW - 5 * HOUR, { from: 'LinkedIn <invitations@linkedin-mail.example>', subject: 'Morgan Fixture accepted your invitation',
    headers: [{ name: 'Authentication-Results', value: 'mx.google.com; dkim=pass header.i=@linkedin-mail.example; dmarc=pass header.from=linkedin-mail.example' }],
    text: 'See profile' }),
  message('cold', NOW - 6 * HOUR, { from: 'Jamie Fixture <jamie@woodgrove.example>', subject: 'Contract cloud platform role - remote',
    snippet: 'Hello Avery! I have a contract role on a cloud platform team. Are you available for a call this week?',
    text: 'Hello Avery! I have a contract role on a cloud platform team. Are you available for a call this week?' }),
];

/** The person's own store with two kept recruiters: one with an e-mail address, one known by name and profile. */
function person() {
  fs.mkdirSync(userDir, { recursive: true });
  const db = new DatabaseSync(userDb);
  db.exec(engine.match(/USER_SCHEMA\s*=\s*"""([\s\S]*?)"""/)[1]);
  db.exec("ATTACH DATABASE ':memory:' AS corpus");
  db.exec(engine.match(/CORPUS_SCHEMA\s*=\s*"""([\s\S]*?)"""/)[1]);
  db.exec('ALTER TABLE recruiter_firms ADD COLUMN contact_email TEXT');
  db.prepare("INSERT INTO recruiter_firms (firm, contact_name, contact_email, status, sort_order, updated_at) VALUES ('Northwind Staffing', 'Riley Fixture', 'riley@northstaffing.example', 'Contacted', 1, datetime('now'))").run();
  db.prepare("INSERT INTO recruiter_firms (firm, contact_name, contact_link, status, sort_order, updated_at) VALUES ('Litware Avionics', 'Morgan Fixture', 'https://www.linkedin.com/in/morgan-fixture', 'Contacted', 2, datetime('now'))").run();
  fs.writeFileSync(path.join(userDir, 'career_db.json'), JSON.stringify({ profile: { email: 'applicant@example.test' } }));
  return db;
}

/** A scripted mailbox: any search lists every message; each message whole; every call recorded. */
function mailbox(calls) {
  return async (url, options) => {
    calls.push([url, options]);
    let data;
    if (url.endsWith('/profile')) data = { emailAddress: 'applicant@example.test' };
    else if (url.includes('/messages/')) data = MESSAGES.find((m) => m.id === decodeURIComponent(url.split('/messages/')[1].split('?')[0]));
    else data = { messages: MESSAGES.map((m) => ({ id: m.id, threadId: m.threadId })) };
    return data ? { ok: true, status: 200, json: async () => data } : { ok: false, status: 404, json: async () => ({}) };
  };
}

async function call(method, pathname, body = {}) {
  const found = router.find(method, pathname);
  assert.ok(found, `${method} ${pathname} is registered`);
  const out = { code: 200, body: null };
  const res = { status(c) { out.code = c; return res; }, json(b) { out.body = b; return res; } };
  await found.handler({ oidc: { user: { sub: SUB } }, body, query: {}, params: found.params, headers: {} }, res);
  return out;
}

let db;
before(async () => {
  db = person();
  const calls = [];
  await mail.check(userDir, db, mailbox(calls), NOW);
  assert.ok(calls.every(([, options]) => options.method === 'GET'), 'the mailbox is only read');
  assert.ok(calls.some(([url]) => decodeURIComponent(url).includes('from:(riley@northstaffing.example)')), 'the kept recruiter\'s own address is searched');
});
after(() => db?.close());

test('mail from a kept recruiter and LinkedIn\'s signed notice naming one are kept as linked, never as new leads', async () => {
  const { body } = await call('GET', '/recruiter-leads');
  const byId = Object.fromEntries(body.leads.map((lead) => [lead.id, lead]));
  assert.deepEqual(Object.keys(byId).sort(), ['cold', 'kept-plain', 'li-notice'], 'not the stranger\'s notice, not the look-alike');
  assert.deepEqual([byId['kept-plain'].state, byId['li-notice'].state, byId.cold.state], ['linked', 'linked', 'new']);
  assert.equal(body.newCount, 1, 'only the stranger\'s role mail is new');
  assert.deepEqual([byId['li-notice'].kind, byId['li-notice'].label, byId['li-notice'].link], ['notice', 'LinkedIn notice', null], 'no link of LinkedIn\'s is kept');
  assert.equal(byId['kept-plain'].email, 'riley@northstaffing.example');
});

test('each entry lists its own messages with two lines, and an entry added later links the mail that came before it', async () => {
  let rows = (await call('GET', '/recruiters')).body.recruiters;
  const riley = rows.find((r) => r.contact_name === 'Riley Fixture'), morgan = rows.find((r) => r.contact_name === 'Morgan Fixture');
  assert.deepEqual(riley.messages.map((m) => m.id), ['kept-plain']);
  assert.deepEqual(riley.messages[0].summary, ['2026-12-02 · E-mail · Following up', 'Thanks for the note. Let us talk Tuesday at 10 about the team.']);
  assert.equal(riley.messages[0].link, 'https://mail.google.com/mail/u/0/#all/t-kept-plain');
  assert.deepEqual(morgan.messages.map((m) => [m.id, m.kind, m.link]), [['li-notice', 'notice', null]]);
  assert.equal((await call('POST', '/recruiters', { firm: 'Woodgrove', contact_name: 'Jamie Fixture' })).code, 201);
  const added = (await call('GET', '/recruiters')).body.recruiters.find((r) => r.contact_name === 'Jamie Fixture');
  assert.deepEqual(added.messages.map((m) => m.id), ['cold'], 'linked by full name to the mail that came first');
  assert.equal(added.messages[0].summary[1], 'I have a contract role on a cloud platform team. Are you available for a call this week?');
});

test('the linker matches by e-mail or full name only, never a set-aside message, at most five, summaries within 160', () => {
  const row = { contact_name: 'José Fixture', contact_email: 'JOSE@example.test' };
  const lead = (id, over) => ({ id, date: `2026-11-${String(10 + id).padStart(2, '0')}T00:00:00Z`, label: 'E-mail', subject: 's', preview: 'p.', state: 'new', ...over });
  const leads = [lead(1, { email: 'jose@example.test' }), lead(2, { name: 'Jose FIXTURE' }), lead(3, { name: 'Fixture' }), lead(4, { email: 'jose@example.test', state: 'dismissed' }),
    lead(5, { name: 'jose fixture' }), lead(6, { name: 'José Fixture' }), lead(7, { email: 'jose@example.test' }), lead(8, { name: 'Jose Fixture' })];
  assert.deepEqual(linked.messagesFor(row, leads).map((m) => m.id), ['8', '7', '6', '5', '2'], 'newest first, five, no one-word or set-aside match');
  assert.deepEqual(linked.messagesFor({ contact_name: 'Fixture' }, [lead(3, { name: 'Fixture' })]), [], 'a one-word name links nothing');
  const long = linked.summaryOf({ date: '2026-12-01', label: 'LinkedIn message', subject: 'Role', preview: 'Hi Avery, ' + 'word '.repeat(60) });
  assert.equal(long[0], '2026-12-01 · LinkedIn message · Role');
  assert.ok(long[1].length <= 160 && !/^Hi/.test(long[1]), long[1]);
});

// ---- the page in Chromium -----------------------------------------------------------------------------------------
function callNow(method, pathname, body) {
  const found = router.find(method, pathname);
  if (!found) return { status: 404, json: { error: 'not registered' } };
  const out = { status: 200, json: null };
  const res = { status(c) { out.status = c; return res; }, json(b) { out.json = b; return res; } };
  found.handler({ oidc: { user: { sub: SUB } }, body: body || {}, query: {}, params: found.params, headers: {} }, res);
  return out;
}

for (const [device, size] of [['phone', PHONE], ['desktop', DESKTOP]]) {
  test(`an entry shows Messages with two lines each and where to open them, on ${device}`, { timeout: 20000 }, async () => {
    const browser = await playwright().chromium.launch({ headless: true });
    const api = ({ method, url, body }) => (url.pathname.startsWith('/api/career-hunter/recruiter') ? callNow(method, url.pathname.slice('/api/career-hunter'.length), body) : { json: {} });
    try {
      const { page, context } = await openScreen(browser, 'career-recruiters.html', api, size, '?view=list', '/api/career-hunter/recruiters-ui');
      const panel = page.locator('.row').filter({ hasText: 'Riley Fixture' }).locator('details.msgs');
      await panel.waitFor({ timeout: 6000 });
      await panel.locator('summary').click();
      assert.match(await panel.locator('summary').innerText(), /^Messages \(1\)$/);
      assert.match(await panel.locator('.msgitem').innerText(), /2026-12-02 · E-mail · Following up\s+Thanks for the note\. Let us talk Tuesday at 10 about the team\./);
      assert.equal(await panel.getByRole('link', { name: 'Open in Gmail' }).getAttribute('href'), 'https://mail.google.com/mail/u/0/#all/t-kept-plain');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
      await context.close();
    } finally { await browser.close(); }
  });
}
