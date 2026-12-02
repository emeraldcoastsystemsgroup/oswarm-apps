/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Plan 2026-12-01 sections 4.1 M6 and 4.2 (a) and (c), through the real mail check over a scripted mailbox (every call a GET) and the real compiled recruiter routes on a real per-person SQLite store: a LinkedIn message mail that LinkedIn signed becomes a lead with a link to the conversation only; a look-alike, a LinkedIn job alert, a board's alert, a no-reply sender and a reply to an application do not; a cold recruiter's own mail does. Add to my list keeps one, Not a lead sets one aside, a second check files nothing twice, Today counts the new ones, and the LinkedIn export's messages file puts the last year's recruiter conversations in once.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { createRouter, loadCompiledModules } from './helpers/career-route-harness.mjs';
import { DESKTOP, PHONE, openScreen, playwright } from './helpers/ux-page.mjs';

const require = createRequire(import.meta.url);
const mail = require('../lib/career-email-updates'), today = require('../tools/career-today.js');
const engine = fs.readFileSync(new URL('../engine/jobhunter/db.py', import.meta.url), 'utf8');

class SqliteAdapter {
  constructor(filename, options = {}) { this.db = new DatabaseSync(filename.startsWith('file:') ? new URL(filename) : filename, { readOnly: Boolean(options.readonly) }); }
  exec(sql) { this.db.exec(sql); return this; }
  prepare(sql) { const s = this.db.prepare(sql); return { get: (...a) => s.get(...a), all: (...a) => s.all(...a), run: (...a) => s.run(...a) }; }
  pragma(sql) { return this.prepare(`PRAGMA ${sql}`).all(); }
  close() { this.db.close(); }
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-recruiter-messages-'));
process.env.JOBHUNTER_STORE_ROOT = root;
const { modules } = loadCompiledModules({ recruiters: 'routes/career-recruiter-routes.js', store: 'routes/career-user-store.js' },
  { 'better-sqlite3': SqliteAdapter });
const router = createRouter();
modules.recruiters.registerCareerRecruiterRoutes(router);
const SUB = 'invented-avery';
const { userDir, userDb } = modules.store.userPaths(SUB);
after(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = Date.parse('2026-12-02T12:00:00Z'), HOUR = 3600000;
const JOB = { id: 41, company: 'Larkmoor Robotics', title: 'Platform Engineer', applied_at: '2026-11-28T09:05:57.000Z' };
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64url');
const SIGNED = 'mx.google.com; dkim=pass header.i=@linkedin.com header.s=d2048-2021-q4 header.b=abc; spf=pass smtp.mailfrom=bounce@linkedin.com; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=linkedin.com';
function message(id, at, { from, subject, text, snippet = '', headers = [] }) {
  return { id, threadId: 't-' + id, internalDate: String(at), snippet, payload: { mimeType: 'text/plain',
    headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }, ...headers], body: { data: b64(text) } } };
}
const MESSAGES = [
  message('li-real', NOW - 2 * HOUR, { from: 'Jordan Fixture via LinkedIn <messages-noreply@linkedin.com>', subject: 'Jordan Fixture sent you a new message',
    snippet: 'Hi Avery, I have a remote cloud platform role you may like.', headers: [{ name: 'Authentication-Results', value: SIGNED }],
    text: 'View message: https://www.linkedin.com/comm/messaging/thread/2-ZmFrZTEyMw==/?midToken=AQHsecret&trk=eml-email_message' }),
  message('li-forged', NOW - 3 * HOUR, { from: 'Casey Fixture via LinkedIn <messages-noreply@linkedin-mail.example>', subject: 'Casey Fixture sent you a new message',
    headers: [{ name: 'Authentication-Results', value: 'mx.google.com; dkim=pass header.i=@linkedin-mail.example; dmarc=pass header.from=linkedin-mail.example' }],
    text: 'View message: https://www.linkedin.com/messaging/thread/2-Zm9yZ2Vk/' }),
  message('li-alert', NOW - 4 * HOUR, { from: 'LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>', subject: '30 new Platform Engineer jobs',
    headers: [{ name: 'Authentication-Results', value: SIGNED }], text: 'See jobs: https://www.linkedin.com/comm/jobs/view/123/' }),
  message('cold', NOW - 5 * HOUR, { from: 'Riley Fixture <riley@northstaffing.example>', subject: 'Contract cloud platform role - remote',
    snippet: 'Hi Avery, I came across your background', text: 'Hi Avery,\n\nI came across your background and have a contract role on a cloud platform team. Are you available for a call this week?\n\nRiley' }),
  message('board-alert', NOW - 6 * HOUR, { from: 'Indeed <alert@indeed.com>', subject: 'Platform Engineer opportunity near you',
    headers: [{ name: 'List-Unsubscribe', value: '<https://indeed.example/unsub>' }], text: 'New position for you. Interested? Call us.' }),
  message('no-reply', NOW - 7 * HOUR, { from: 'Hiring <no-reply@greenhouse-mail.example>', subject: 'An opportunity to interview',
    text: 'We have a role for you; schedule a call.' }),
  message('application-reply', NOW - 8 * HOUR, { from: 'Larkmoor Robotics <talent@larkmoor.example>', subject: 'Interview invitation: Platform Engineer at Larkmoor Robotics',
    text: 'Hi Avery, we would like to invite you to interview for the Platform Engineer role at Larkmoor Robotics. Please choose a time for a call.' }),
];

/** The person's own store: the engine's schema with the shared job list attached, one application, the résumé's mailbox. */
function person() {
  fs.mkdirSync(userDir, { recursive: true });
  const db = new DatabaseSync(userDb);
  db.exec(engine.match(/USER_SCHEMA\s*=\s*"""([\s\S]*?)"""/)[1]);
  db.exec("ATTACH DATABASE ':memory:' AS corpus");
  db.exec(engine.match(/CORPUS_SCHEMA\s*=\s*"""([\s\S]*?)"""/)[1]);
  db.prepare('INSERT INTO corpus.companies(id,name)VALUES(?,?)').run(JOB.id, JOB.company);
  db.prepare("INSERT INTO corpus.postings_corpus(id,company_id,ats_job_id,title,description,active,target_role,remote,state,posted_date)VALUES(?,?,?,?,'',1,1,1,'','2026-11-20')").run(JOB.id, JOB.id, 'req', JOB.title);
  db.prepare("INSERT INTO user_signals(posting_id,status,applied_at,application_source)VALUES(?,'applied',?,'verified-submission')").run(JOB.id, JOB.applied_at);
  fs.writeFileSync(path.join(userDir, 'career_db.json'), JSON.stringify({ profile: { email: 'applicant@example.test' } }));
  return db;
}

/** A scripted mailbox: any search lists every message; each message whole; every call recorded. */
function mailbox(calls) {
  return async (url, options) => {
    calls.push([url, options]);
    let data;
    if (url.endsWith('/profile')) data = { emailAddress: 'applicant@example.test' };
    else if (url.includes('/messages/')) {
      data = MESSAGES.find((m) => m.id === decodeURIComponent(url.split('/messages/')[1].split('?')[0]));
      if (!data) return { ok: false, status: 404, json: async () => ({}) };
    } else data = { messages: MESSAGES.map((m) => ({ id: m.id, threadId: m.threadId })) };
    return { ok: true, status: 200, json: async () => data };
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

test('the mail check files LinkedIn messages LinkedIn signed and a recruiter\'s own mail as leads, and nothing else', async () => {
  const db = person(), calls = [];
  try {
    await mail.check(userDir, db, mailbox(calls), NOW);
    assert.equal(db.prepare('SELECT status FROM user_signals WHERE posting_id=41').get().status, 'interview', 'the application reply still files as before');
    const { body } = await call('GET', '/recruiter-leads');
    assert.deepEqual(body.leads.map((l) => [l.id, l.source, l.name]), [['li-real', 'linkedin', 'Jordan Fixture'], ['cold', 'mail', 'Riley Fixture']]);
    const linkedin = body.leads[0];
    assert.equal(linkedin.link, 'https://www.linkedin.com/messaging/thread/2-ZmFrZTEyMw==/', 'the conversation only, no tracking or token');
    assert.equal(linkedin.preview, 'Hi Avery, I have a remote cloud platform role you may like.');
    assert.equal(body.leads[1].firm, 'northstaffing');
    assert.equal(body.newCount, 2);
    assert.ok(calls.every(([, options]) => options.method === 'GET'), 'the mailbox is only read');
    await mail.check(userDir, db, mailbox(calls), NOW + HOUR);
    assert.equal((await call('GET', '/recruiter-leads')).body.leads.length, 2, 'a second check files nothing twice');
  } finally { db.close(); }
});

/** One registered route run synchronously as the person, for the page's reads. */
function callNow(method, pathname, body) {
  const found = router.find(method, pathname);
  if (!found) return { status: 404, json: { error: 'not registered' } };
  const out = { status: 200, json: null };
  const res = { status(c) { out.status = c; return res; }, json(b) { out.json = b; return res; } };
  found.handler({ oidc: { user: { sub: SUB } }, body: body || {}, query: {}, params: found.params, headers: {} }, res);
  return out;
}

for (const [device, size] of [['phone', PHONE], ['desktop', DESKTOP]]) {
  test(`New this week shows each message with where to open it, on ${device}`, { timeout: 20000 }, async () => {
    const browser = await playwright().chromium.launch({ headless: true });
    const api = ({ method, url, body }) => url.pathname.startsWith('/api/career-hunter/recruiter') ? callNow(method, url.pathname.slice('/api/career-hunter'.length), body)
      : url.pathname === '/api/career-hunter/resume/state' ? { json: { hasResume: true } } : { json: {} };
    try {
      const { page, context } = await openScreen(browser, 'career-recruiters.html', api, size, '?view=new', '/api/career-hunter/recruiters-ui');
      const card = page.locator('article[data-lead="li-real"]');
      await card.waitFor({ timeout: 6000 });
      assert.match(await card.locator('h3').innerText(), /^LinkedIn message from Jordan Fixture$/);
      assert.equal(await card.getByRole('link', { name: 'Open in LinkedIn' }).getAttribute('href'), 'https://www.linkedin.com/messaging/thread/2-ZmFrZTEyMw==/');
      assert.match(await page.locator('article[data-lead="cold"] h3').innerText(), /^E-mail from Riley Fixture \(northstaffing\)$/);
      assert.equal(await page.getByRole('button', { name: 'Add to my list' }).count(), 2);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
      await context.close();
    } finally { await browser.close(); }
  });
}

test('Add to my list keeps a lead, Not a lead sets one aside, and Today counts only the new ones', async () => {
  const before = (await call('GET', '/recruiter-leads')).body;
  const plan = (leads) => today.plan({ resume: { hasResume: true }, leads }, NOW).steps.find((s) => s.id === 'recruiter-messages');
  assert.match(plan(before).title, /^2 new messages from recruiters$/);
  assert.equal((await call('POST', '/recruiter-leads/li-real', { action: 'add' })).body.state, 'added');
  assert.equal((await call('POST', '/recruiter-leads/cold', { action: 'dismiss' })).body.state, 'dismissed');
  assert.equal((await call('POST', '/recruiter-leads/cold', { action: 'send' })).code, 400);
  assert.equal((await call('POST', '/recruiter-leads/unknown', { action: 'add' })).code, 404);
  const after = (await call('GET', '/recruiter-leads')).body;
  assert.equal(after.newCount, 0);
  assert.equal(plan(after), undefined, 'nothing new, no line');
  const kept = (await call('GET', '/recruiters')).body.recruiters.find((r) => r.contact_name === 'Jordan Fixture');
  assert.deepEqual([kept.source_label, kept.contact_link, kept.status], ['LinkedIn message', 'https://www.linkedin.com/messaging/thread/2-ZmFrZTEyMw==/', 'To contact']);
  assert.equal((await call('POST', '/recruiter-leads/li-real', { action: 'add' })).body.state, 'added', 'a second press adds nothing twice');
  assert.equal((await call('GET', '/recruiters')).body.recruiters.filter((r) => r.contact_name === 'Jordan Fixture').length, 1);
});

test('the LinkedIn export\'s messages file puts the last year\'s recruiter conversations in once', async () => {
  const rows = ['CONVERSATION ID,CONVERSATION TITLE,FROM,SENDER PROFILE URL,TO,RECIPIENT PROFILE URLS,DATE,SUBJECT,CONTENT,FOLDER',
    'c1,,Morgan Fixture,https://www.linkedin.com/in/morgan-fixture,Avery Fixture,https://www.linkedin.com/in/avery,2026-11-20 14:03:11 UTC,Cloud role,"Hi Avery, I have a remote opportunity,\nwith a ""platform"" team. Interested?",INBOX',
    'c1,,Avery Fixture,https://www.linkedin.com/in/avery,Morgan Fixture,https://www.linkedin.com/in/morgan-fixture,2026-11-20 15:00:00 UTC,,Thanks Morgan!,INBOX',
    'c2,,Sam Fixture,https://www.linkedin.com/in/sam-fixture,Avery Fixture,https://www.linkedin.com/in/avery,2026-10-02 09:00:00 UTC,,Dinner on Saturday?,INBOX',
    'c2,,Avery Fixture,https://www.linkedin.com/in/avery,Sam Fixture,https://www.linkedin.com/in/sam-fixture,2026-10-02 09:30:00 UTC,,Yes!,INBOX',
    'c3,,Quinn Fixture,https://www.linkedin.com/in/quinn-fixture,Avery Fixture,https://www.linkedin.com/in/avery,2024-05-01 09:00:00 UTC,,A recruiter role from long ago,INBOX',
    'c3,,Avery Fixture,https://www.linkedin.com/in/avery,Quinn Fixture,,2024-05-01 10:00:00 UTC,,No thanks,INBOX'].join('\r\n');
  const first = (await call('POST', '/recruiter-import-linkedin', { text: rows })).body;
  assert.deepEqual([first.conversations, first.recruiters, first.added], [2, 1, 1], 'two conversations this year, one a recruiter\'s');
  const again = (await call('POST', '/recruiter-import-linkedin', { text: rows })).body;
  assert.deepEqual([again.added, again.merged], [0, 0], 'a second import adds nothing twice');
  const morgan = (await call('GET', '/recruiters')).body.recruiters.find((r) => r.contact_name === 'Morgan Fixture');
  assert.deepEqual([morgan.contact_link, morgan.source_label], ['https://www.linkedin.com/in/morgan-fixture', 'LinkedIn messages export']);
  assert.match(morgan.notes, /^Cloud role \(last message 2026-11-20\)$/);
  assert.equal((await call('POST', '/recruiter-import-linkedin', { text: 'Company,Name\nAcme,Pat' })).code, 400);
});
