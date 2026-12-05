#!/usr/bin/env node
/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.39 (the owner, 2026-12-04, on his prepared jobs: every Approve and start answered that Career is writing the documents again, and nothing was ever written). On the native kernel a Career request answered 400 or above has every store write of that request dropped, and 1.80.38 answered POST /apply-runs with 409 documents_rewriting after it put the job in Generate again, so the queue entry went with the refusal. The check of the whole loop on an installed Career, on the test slot, as a test person with a made-up résumé and two prepared jobs (made and removed by tests/career-regenerate-live-proof.mjs `person` and `remove`), signed in on the slot's own sign-in page: an approval of documents that do not match the record is answered 200 with ok false and documents_rewriting, and the job is then in Generate again (the write survived); the Send step waits (#assistRewrite), the queue moves, and the page says The documents are new. Press Approve and start. (#assistNew); the second press is answered 200 with ok true and a run. Run on the version before, the same steps record what a person got then. A person made through Career's own routes cannot reach that check: a record made by résumé upload carries no email, so the approval is refused before the documents are read, and no route dates a letter an earlier day. So the check seeds exactly two things in the test person's own Career store: the email on the record (career_db.json, profile.email) and the job's cover letter dated one day back (CoverLetter.html). Each seed follows the kernel's own protocol for a person's store and is never an edit in place. The check refuses every address but the test slot's, every person but the made-up one made for this run, and a store folder Career does not read for that person's session, all before the first write; it prints the person's id and the generations it switched. A test person has no computer, so the kernel's Job Apply device answer (GET /api/apply-operator/workers) is stood in for the check's browser only. Of the browser's requests only reads, the sign-in, the sign-out, the Generate again routes and POST /apply-runs go through; every other one is stopped and listed (the run's bind and start among them), so no run starts and no employer site is contacted.
 *
 * How the kernel maps a person to their Career store (crates/host-process/src/career_files.rs prepare_with; the root is
 * the daemon's OSHAL_CAREER_DATA_DIR, crates/host-process/src/host.rs): <root>/<tenant id>/people/<person id>/, one folder
 * for each person, built from the admitted person's own tenant and id and never from input. It holds `.request-lock` (a
 * write request holds it exclusively), `current` (the id of the published generation) and generations/<id>/, which is
 * what Career is given as that person's folder (career_db.json, applications/<company>__<n>__<posting>/CoverLetter.html).
 * A write, there and here: take the lock without waiting, copy the published generation to generations/<new id> with
 * cp --reflink=auto --recursive, change the copy, flush its filesystem, write the new id to `.current-<new id>`, flush
 * it, rename it over `current`, flush the folder. A failure before the rename removes the copy and changes nothing.
 *
 * Usage (the test slot only; <store> is the slot's env file, of which only the line OSHAL_CAREER_DATA_DIR is read and
 * nothing is printed, or the Career store root itself; sizes are desktop (1366x900, the first prepared job), phone
 * (412x915, the second) or desktop,phone; the person's credential stays in its 0600 file and is typed only into the
 * slot's own sign-in page):
 *   node career-hunter/tests/career-letter-loop-live-proof.mjs check http://127.0.0.1:38798 <person file> <store> <out folder> [sizes]
 * Playwright comes from STORE_CI_TOOLCHAIN or the store's scripts/toolchain (npm ci --prefix scripts/toolchain).
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { playwright } from './helpers/ux-page.mjs';

const SLOT = 'http://127.0.0.1:38798';
const API = '/api/career-hunter', WORKERS = '/api/apply-operator/workers', ME = '/api/authorization/me?app=career-hunter';
const BOARD_LINK = '/cockpit/?app=career-hunter&screen=career-board', BOARD = /\/api\/career-hunter\/board-native/;
const SIZES = { desktop: { name: 'desktop', width: 1366, height: 900, touch: false, job: 0 }, phone: { name: 'phone', width: 412, height: 915, touch: true, job: 1 } };
/** The made-up person `person` makes (its subject carries when, in UTC); the seed writes for no one else. Nothing here is anyone's. */
const MADE_UP = { subject: /^careerregen1-(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, name: 'Riley Sample', email: 'riley.sample@example.com', withinMs: 12 * 60 * 60 * 1000 };
const NEW = 'The documents are new. Press Approve and start.';
/** A job's place in Generate again while its documents are still to be written. */
const OPEN = ['queued', 'claimed', 'running'];
/** The zone a cover letter is dated in (lib/career-documents-turn.js letterZone, the engine's own). */
const ZONE = 'America/Chicago';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DATE = new RegExp(`\\b(${MONTHS.join('|')})\\s+(\\d{1,2}),\\s+(\\d{4})\\b`, 'i');
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const ROOT_SETTING = 'OSHAL_CAREER_DATA_DIR', LOCK = '.request-lock', OUTBOX = '.source-request-outbox';
/** The only requests of the check's browser that are not reads and go through: sign-in, sign-out, Generate again, the approval. */
const LET_THROUGH = [['POST', /^\/sessions$/], ['DELETE', /^\/sessions$/], ['POST', /^\/api\/career-hunter\/regenerate(?:\/(?:advance|pause|go-on|stop|clear))?$/], ['POST', /^\/api\/career-hunter\/apply-runs$/]];
/** One made-up computer as the kernel lists it (crates/api/src/browser_observations.rs): chosen, connected, able to fill in a form. */
const COMPUTER = { id: 'stand-in-laptop', clientId: 'stand-in-laptop', kind: 'orbit', hostname: 'Test laptop', platform: 'linux', arch: 'x64', connected: true, canControl: true,
  tools: ['browser.control'], features: ['holds-person-mark', 'browser-apply'], owned: true, available: true, state: 'ready' };
const DEVICE = { workers: [COMPUTER], selectedDeviceId: COMPUTER.id, selectedDeviceName: COMPUTER.hostname, selectionConfigured: true, defaultClientId: COMPUTER.id, available: true, reason: null, observedBrowserNodes: [] };

const say = (step, data = {}) => console.log(JSON.stringify({ step, ...data }));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const message = (error) => String((error && error.message) || error).split('\n')[0].slice(0, 600);
const flat = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const fail = (words) => { throw new Error(words); };
const count = (tally, key) => { tally[key] = (tally[key] || 0) + 1; };
const kind = (file) => fs.lstatSync(file, { throwIfNoEntry: false });
/** The store is busy with another request of the person's: wait and try again, nothing was written. */
class Busy extends Error {}

/** @description The test slot's origin, or a refusal: this check seeds a store, so it runs against no other address. @param {string} base @returns {string} */
function testSlot(base) {
  const origin = new URL(String(base || '')).origin;
  if (origin !== SLOT) throw new Error(`this check seeds a test person's store; it runs only against the test slot, ${SLOT}`);
  return origin;
}
/** @description One request to the kernel; a failure names the method, the route and the status, nothing else. `accepted: 'any'` takes every status as an answer. */
async function http(origin, credential, method, route, { body, accepted = [200] } = {}) {
  const url = new URL(route, origin);
  if (url.origin !== origin) throw new Error('refusing a request outside the kernel');
  const response = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(240000),
    headers: { ...(credential ? { authorization: `Bearer ${credential}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  if (accepted !== 'any' && !accepted.includes(response.status)) throw new Error(`${method} ${route.split('?')[0]}: ${response.status}`);
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; } // an answer that is not JSON (a letter's page) is read as text
  return { status: response.status, body: parsed, text };
}
/** @description Poll until a check answers truthy; a timeout names the wait. */
async function until(check, ms, label, every = 500) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(check).catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out: ${label}`);
    await wait(every);
  }
}

// ---- The person's Career store, as the kernel keeps it ----

/** @description The Career store root: the folder given, or the one the slot's env file names (that one line is read; nothing of the file is printed). @param {string} given @returns {string} */
function careerRoot(given) {
  const named = path.resolve(String(given || ''));
  if (fs.statSync(named).isDirectory()) return named;
  const line = fs.readFileSync(named, 'utf8').split('\n').find((value) => value.startsWith(`${ROOT_SETTING}=`));
  if (!line) throw new Error(`the env file names no ${ROOT_SETTING}`);
  const root = line.slice(ROOT_SETTING.length + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
  if (!path.isAbsolute(root) || !kind(root)?.isDirectory()) throw new Error(`${ROOT_SETTING} names no folder`);
  return root;
}
/** @description The kernel's link check (career_files.rs checked): no existing part of the path may be a symbolic link. @param {string} target @returns {void} */
function noLinks(target) {
  let at = path.parse(target).root;
  for (const part of target.slice(at.length).split(path.sep).filter(Boolean)) {
    at = path.join(at, part);
    if (kind(at)?.isSymbolicLink()) throw new Error('the store’s path holds a symbolic link; the kernel refuses such a path, and so does this check');
  }
}
/** @description The kernel's tree check before a copy and before a switch (reject_links): plain files and folders only. @param {string} folder @returns {void} */
function plainTree(folder) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) plainTree(path.join(folder, entry.name));
    else if (!entry.isFile()) throw new Error('the store holds something that is neither a plain file nor a folder');
  }
}
/**
 * @description The one folder the kernel keeps for this person, from the tenant and person the kernel itself named for the
 * session (never from the person file). Refused when it is missing: then this is not where the slot keeps its stores.
 * @param {string} root @param {{tenantId:string,principalId:string}} who @returns {string}
 */
function ownerOf(root, who) {
  if (!ID.test(who.tenantId || '') || !ID.test(who.principalId || '')) throw new Error('the kernel did not say which person and tenant this session is');
  const owner = path.join(root, who.tenantId, 'people', who.principalId);
  noLinks(owner);
  if (!kind(owner)?.isDirectory() || !kind(path.join(owner, LOCK))?.isFile()) throw new Error('this person has no Career store under the root given; nothing was written');
  return owner;
}
/** @description The id of the person's published generation (career_files.rs current). @param {string} owner @returns {string} */
function publishedId(owner) {
  const selector = path.join(owner, 'current');
  noLinks(selector);
  if (!kind(selector)?.isFile()) throw new Error('this person’s store has no published generation');
  const id = fs.readFileSync(selector, 'utf8');
  if (!ID.test(id) || !kind(path.join(owner, 'generations', id))?.isDirectory()) throw new Error('this person’s `current` names no generation');
  return id;
}
/**
 * @description Hold the person's writer lock while `work` runs, as a kernel write request does (lock_owner: flock,
 * exclusive, without waiting, on .request-lock). The holder ends, and the lock with it, when its input closes, so a check
 * that dies releases it. @param {string} owner @param {() => object} work Synchronous. @returns {Promise<object>} work's answer.
 */
async function withOwnerLock(owner, work) {
  const holder = spawn('/usr/bin/flock', ['--exclusive', '--nonblock', path.join(owner, LOCK), '/bin/sh', '-c', 'echo held; exec /bin/cat'], { env: {}, stdio: ['pipe', 'pipe', 'ignore'] });
  const ended = new Promise((resolve) => { holder.once('exit', resolve); holder.once('error', resolve); });
  const held = await Promise.race([new Promise((resolve) => holder.stdout.once('data', (bytes) => resolve(String(bytes).includes('held')))), ended.then(() => false)]);
  if (!held) throw new Busy('another request of this person’s holds their store');
  try { return work(); } finally { holder.stdin.end(); await ended; }
}
/** @description Flush a file or folder to disk. @param {string} target @returns {void} */
function flush(target) {
  const handle = fs.openSync(target, 'r');
  try { fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
}
/** @description Copy the published generation as the kernel does (copy_tree), keeping each file's own mode. @param {string} source @param {string} stage @returns {void} */
function copyGeneration(source, stage) {
  const mask = process.umask(0);
  try {
    if (spawnSync('/usr/bin/cp', ['--reflink=auto', '--recursive', '--', source, stage], { env: {}, stdio: 'ignore' }).status !== 0) throw new Error('the published generation could not be copied');
  } finally { process.umask(mask); }
}
/**
 * @description One write by the kernel's protocol, under the lock: copy the published generation, change the copy, flush
 * it (the kernel's syncfs), then switch `current` to it by a flushed rename. Whatever fails before the rename removes the
 * copy and leaves the person's store as it was. The generation it replaces is left for the kernel, which retires
 * superseded generations at the person's next kept write. @param {string} owner @param {(stage:string)=>object} change
 * @returns {{from:string,to:string}} The generations switched, with what the change answered.
 */
function switchGeneration(owner, change) {
  const from = publishedId(owner), source = path.join(owner, 'generations', from), to = randomUUID();
  const stage = path.join(owner, 'generations', to), selector = path.join(owner, `.current-${to}`);
  let switched = false;
  try {
    plainTree(source);
    copyGeneration(source, stage);
    if (kind(path.join(stage, OUTBOX))) throw new Error('the published generation carries a source-request outbox; the seed stops rather than change a third thing');
    const changed = change(stage);
    plainTree(stage);
    if (spawnSync('/usr/bin/sync', ['--file-system', '--', stage], { env: {}, stdio: 'ignore' }).status !== 0) throw new Error('the new generation could not be flushed');
    fs.writeFileSync(selector, to, { mode: kind(path.join(owner, 'current')).mode & 0o777 });
    flush(selector);
    fs.renameSync(selector, path.join(owner, 'current'));
    switched = true;
    flush(owner);
    return { from, to, ...changed };
  } finally {
    if (!switched) { fs.rmSync(selector, { force: true }); fs.rmSync(stage, { recursive: true, force: true }); }
  }
}

// ---- The two changes ----

/** @description Where one JSON value ends, from where it starts, in text that is known to be JSON. @param {string} text @param {number} at @returns {number} */
function valueEnd(text, at) {
  let i = at;
  if (text[at] === '"') { for (i = at + 1; text[i] !== '"'; i += text[i] === '\\' ? 2 : 1); return i + 1; }
  if (text[at] !== '{' && text[at] !== '[') { while (i < text.length && !/[\s,}\]]/.test(text[i])) i += 1; return i; }
  for (let depth = 0; ;) {
    if (text[i] === '"') { i = valueEnd(text, i); continue; }
    if (text[i] === '{' || text[i] === '[') depth += 1;
    if (text[i] === '}' || text[i] === ']') { depth -= 1; if (!depth) return i + 1; }
    i += 1;
  }
}
/** @description The members of the JSON object that opens at `at`, with where each key and value sits in the text. @returns {object[]} */
function members(text, at) {
  const found = [];
  for (let i = at + 1; ;) {
    while (/[\s,]/.test(text[i])) i += 1;
    if (text[i] === '}') return found;
    const keyStart = i, keyEnd = valueEnd(text, i);
    for (i = keyEnd; /[\s:]/.test(text[i]); i += 1);
    found.push({ key: JSON.parse(text.slice(keyStart, keyEnd)), keyStart, keyEnd, valueStart: i, valueEnd: valueEnd(text, i) });
    i = found.at(-1).valueEnd;
  }
}
/**
 * @description The record's text with one member of one top-level object set, every other byte as it was (the engine's
 * own layout and escapes stay): the member's value replaced, or the member added first in the object's own style.
 * @param {string} text @param {string} holder @param {string} key @param {string} value @returns {string}
 */
function withMember(text, holder, key, value) {
  const top = members(text, text.indexOf('{')).find((item) => item.key === holder), written = JSON.stringify(value);
  if (!top || text[top.valueStart] !== '{') throw new Error(`the record has no ${holder}`);
  const inside = members(text, top.valueStart), hit = inside.find((item) => item.key === key), after = top.valueStart + 1;
  if (hit) return text.slice(0, hit.valueStart) + written + text.slice(hit.valueEnd);
  if (!inside.length) return `${text.slice(0, after)}${JSON.stringify(key)}: ${written}${text.slice(after)}`;
  const lead = text.slice(after, inside[0].keyStart), between = text.slice(inside[0].keyEnd, inside[0].valueStart);
  return `${text.slice(0, after)}${lead}${JSON.stringify(key)}${between}${written},${text.slice(after)}`;
}
/** @description A value with its object keys in order, as text, to compare two records whatever order their keys are in. */
const canon = (value) => JSON.stringify(value, (_key, held) => (held && typeof held === 'object' && !Array.isArray(held) ? Object.fromEntries(Object.keys(held).sort().map((name) => [name, held[name]])) : held));
/**
 * @description Change A, in the copy: the made-up email on the made-up person's record. Refused when the record is not
 * that person's, or when the new text would differ from the old record in anything but profile.email.
 * @param {string} stage @returns {{file:string,was:string|null,now:string}}
 */
function emailOnRecord(stage) {
  const file = path.join(stage, 'career_db.json'), text = fs.readFileSync(file, 'utf8'), before = JSON.parse(text);
  if (before?.profile?.name !== MADE_UP.name) throw new Error('the record in this store is not the made-up person’s; nothing was written');
  const next = withMember(text, 'profile', 'email', MADE_UP.email);
  if (canon(JSON.parse(next)) !== canon({ ...before, profile: { ...before.profile, email: MADE_UP.email } })) throw new Error('the record would change in more than its email; nothing was written');
  fs.writeFileSync(file, next);
  return { file: 'career_db.json profile.email', was: before.profile.email ?? null, now: MADE_UP.email };
}
/** @description The calendar day of an instant in the letter's zone, YYYY-MM-DD (career-documents-turn dayIn). @param {number} ms @returns {string} */
const dayIn = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
/** @description The day before a calendar day. @param {string} day YYYY-MM-DD @returns {string} */
const dayBefore = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10); };
/** @description A day as the engine dates a letter (%B %d, %Y), the day with two digits when the letter's own had two. */
const dateWords = (day, two) => { const [y, m, d] = day.split('-').map(Number); return `${MONTHS[m - 1]} ${two ? String(d).padStart(2, '0') : d}, ${y}`; };
/**
 * @description The date Career reads a letter as dated (career-documents-turn letterDay): markup and &nbsp; read as
 * spaces, then the first Month D, YYYY. Answers where it sits in the page's own text, so that date and no other is
 * the one replaced. @param {string} html @returns {{start:number,end:number,words:string,day:string,two:boolean,whole:boolean}|null}
 */
function firstDate(html) {
  const from = [];
  let text = '', at = 0;
  const add = (chunk, start) => { for (let i = 0; i < chunk.length; i += 1) from.push(start < 0 ? -1 : start + i); text += chunk; };
  for (const cut of html.matchAll(/<[^>]*>|&nbsp;/g)) { add(html.slice(at, cut.index), at); add(' ', -1); at = cut.index + cut[0].length; }
  add(html.slice(at), at);
  const found = DATE.exec(text);
  if (!found) return null;
  const start = from[found.index], end = from[found.index + found[0].length - 1] + 1, month = MONTHS.findIndex((name) => name.toLowerCase() === found[1].toLowerCase()) + 1;
  return { start, end, words: found[0], two: found[2].length === 2, whole: start >= 0 && html.slice(start, end) === found[0],
    day: `${found[3]}-${String(month).padStart(2, '0')}-${String(Number(found[2])).padStart(2, '0')}` };
}
/**
 * @description Change B, in the copy: the job's cover letter dated the day before, in the form it was dated in. Refused
 * unless the job has exactly one packet with a letter, the letter is dated today in the engine's own form, and the new
 * page differs from the old in that date alone. @param {string} stage @param {number} job @param {string} today YYYY-MM-DD
 * @returns {{file:string,was:string,now:string}}
 */
function letterDayBack(stage, job, today) {
  const packets = path.join(stage, 'applications');
  const own = fs.readdirSync(packets).filter((name) => name.endsWith(`__${job}`) && kind(path.join(packets, name, 'CoverLetter.html'))?.isFile());
  if (own.length !== 1) throw new Error(`the store holds ${own.length} packets with a letter for this job; the seed needs exactly one`);
  const file = path.join(packets, own[0], 'CoverLetter.html'), html = fs.readFileSync(file, 'utf8'), dated = firstDate(html);
  if (!dated?.whole || dated.day !== today || dated.words !== dateWords(today, dated.two)) throw new Error(`the letter is dated ${dated?.words || 'nothing Career reads'}; the seed needs it dated today in the engine’s form`);
  const words = dateWords(dayBefore(today), dated.two), next = html.slice(0, dated.start) + words + html.slice(dated.end);
  if (firstDate(next)?.day !== dayBefore(today)) throw new Error('the letter would not read as dated yesterday; nothing was written');
  fs.writeFileSync(file, next);
  return { file: `applications/${own[0]}/CoverLetter.html`, was: dated.words, now: words };
}

// ---- What the check asks of Career as the person ----

/**
 * @description Before every write: the store folder is the one Career reads for this session. The record in its published
 * generation is the made-up person's, and its digest is the revision Career's own read of the signed-in person's main
 * résumé answers (GET /resume/master-section, the engine's sha256 of career_db.json). @returns {Promise<{generation:string,record:object}>}
 */
async function bound(s) {
  for (let tries = 3; ; tries -= 1) {
    const generation = publishedId(s.owner), bytes = fs.readFileSync(path.join(s.owner, 'generations', generation, 'career_db.json'));
    const record = JSON.parse(bytes.toString('utf8'));
    if (record?.profile?.name !== MADE_UP.name) throw new Error('the record in this store folder is not the made-up person’s; nothing was written');
    const served = (await http(s.origin, s.person.token, 'GET', `${API}/resume/master-section?field=overview`)).body;
    if (served?.revision === createHash('sha256').update(bytes).digest('hex')) return { generation, record };
    if (tries <= 1) throw new Error('Career does not read this session’s record from this store folder; nothing was written');
    await wait(2000);
  }
}
/** @description One seed: the folder checked again, then the change by the kernel's protocol; a busy store is waited for. Prints who and which generations. */
async function seed(s, what, change) {
  await bound(s);
  for (const end = Date.now() + 90000; ;) {
    try {
      const made = await withOwnerLock(s.owner, () => switchGeneration(s.owner, change));
      const line = { seed: what, person: s.who, from: made.from, to: made.to };
      s.row.seeds.push(line);
      say('seed', line);
      return { person: s.who, ...made };
    } catch (error) {
      if (!(error instanceof Busy) || Date.now() > end) throw error;
      await wait(3000);
    }
  }
}
/** @description The job's entry in the person's Generate again queue, or null when the queue holds none. */
async function entryOf(s) {
  const queue = (await http(s.origin, s.person.token, 'GET', `${API}/regenerate`)).body?.queue;
  return (queue?.entries || []).find((entry) => entry.postingId === s.job.id) || null;
}
/** @description The date Career serves the job's letter with (GET /resume/<job>?kind=cover&as=html), read as Career reads it. */
async function letterServed(s) {
  return firstDate((await http(s.origin, s.person.token, 'GET', `${API}/resume/${s.job.id}?kind=cover&as=html`)).text);
}
/**
 * @description Move the person's queue as its schedule would (POST /regenerate/advance, empty body, every few seconds;
 * 409 while a job is being written is an answer) until the job's documents are written again. @returns {Promise<object>} Its entry, done.
 */
async function writtenAgain(s, seen, ms) {
  Object.assign(seen, { advance: {}, timeline: [] });
  for (let end = Date.now() + ms, started = Date.now(), last = ''; ;) {
    count(seen.advance, (await http(s.origin, s.person.token, 'POST', `${API}/regenerate/advance`, { body: {}, accepted: 'any' }).catch(() => ({ status: 'unanswered' }))).status);
    const entry = await entryOf(s).catch(() => undefined), now = entry ? `${entry.state} ${entry.attempts} ${entry.retry}` : last;
    if (now !== last) { last = now; seen.timeline.push({ seconds: Math.round((Date.now() - started) / 1000), state: entry.state, attempts: entry.attempts, ...(entry.retry ? { retry: entry.retry } : {}) }); }
    if (entry === null) fail('Generate again holds no entry for the job');
    if (entry?.state === 'done') return entry;
    if (entry && !OPEN.includes(entry.state)) fail(`Generate again ended the job as ${entry.state}: ${entry.reason}`);
    if (Date.now() > end) fail(`the documents were not written again within ${Math.round(ms / 60000)} minutes (the job is ${entry?.state || 'unread'})`);
    await wait(6000);
  }
}

// ---- The browser ----

/** @description Stop every request of the check's browser that is not a read or named in LET_THROUGH, list it, and stand in the Job Apply device answer. */
async function guard(context, origin, row) {
  await context.route((url) => new URL(url).origin !== origin, (route) => route.abort());
  await context.route((url) => new URL(url).origin === origin, (route) => {
    const request = route.request(), where = new URL(request.url()).pathname, method = request.method();
    if (where === WORKERS && method === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DEVICE) });
    if (method === 'GET' || method === 'HEAD') return route.continue();
    if (LET_THROUGH.some(([verb, at]) => verb === method && at.test(where))) { count(row.writes, `${method} ${where}`); return route.continue(); }
    count(row.stopped, `${method} ${where}`);
    return route.abort();
  });
  context.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === origin && url.pathname.startsWith(`${API}/`) && response.status() >= 400) count(row.refused, `${response.status()} ${response.request().method()} ${url.pathname}`);
  });
}
/** @description The job's page on step 3 · Send, at its own address in the cockpit's frame, once the computer has been read. */
async function sendStep(page, origin, id) {
  const board = await until(() => page.frames().find((frame) => BOARD.test(frame.url())), 120000, 'a Career page');
  await board.goto(`${origin}${API}/board-native?view=queue&application=${id}&step=review`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  const frame = await until(() => page.frames().find((one) => { try { return BOARD.test(one.url()) && new URL(one.url()).searchParams.get('application') === String(id); } catch { return false; } }), 60000, 'the job’s page');
  await frame.getByRole('heading', { name: 'Send your application' }).waitFor({ timeout: 120000 });
  await frame.locator('#sendComputer:not(:has([role="status"]))').waitFor({ timeout: 60000 });
  return frame;
}
const one = async (frame, selector) => ((await frame.locator(selector).count()) ? flat(await frame.locator(selector).first().innerText()) : null);
/** @description Press Approve and start and read what POST /apply-runs answered (ids and words; the person is made up). */
async function pressApprove(s) {
  const answered = s.page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === `${API}/apply-runs`, { timeout: 120000 });
  await s.frame.locator('[data-action="assist-approve"]').click({ timeout: 60000 });
  const response = await answered, body = await response.json().catch(() => null), run = body?.run;
  return { status: response.status(), ok: body?.ok ?? null, code: body?.code ?? null, error: body?.error ?? null, documents: body?.documents ?? null,
    run: run ? { id: run.id, postingId: run.postingId, status: run.status } : null };
}
/** @description How the first answer and the queue read after it differ from the contract; none when they are as 1.80.39 says. @returns {string[]} */
function firstProblems(answer, entry, job) {
  const wrong = [], documents = answer.documents || {};
  if (answer.status !== 200 || answer.ok !== false || answer.code !== 'documents_rewriting') wrong.push(`POST /apply-runs answered ${answer.status} with ok ${answer.ok} and code ${answer.code}: “${answer.error}” (expected 200, ok false, documents_rewriting)`);
  else {
    if (!flat(answer.error).includes(job.title)) wrong.push(`its sentence does not name the job (${job.title})`);
    if (documents.state !== 'writing' || documents.queued !== true) wrong.push(`its documents say state ${documents.state}, queued ${documents.queued}`);
    if (!/^\d{4}-\d\d-\d\dT/.test(documents.since || '') || Number.isNaN(Date.parse(documents.since))) wrong.push(`its documents.since is ${documents.since}`);
    if (!Array.isArray(documents.problems) || !documents.problems.length) wrong.push('its documents name no problem');
    if (flat(documents.job) !== job.title) wrong.push(`its documents.job is ${documents.job}`);
  }
  if (!entry || !OPEN.includes(entry.state)) wrong.push(`after it Generate again holds ${entry ? `the job as ${entry.state}` : 'no entry for the job'}: the write did not survive`);
  return wrong;
}

// ---- The steps ----

/** @description The person the credential and the browser's session are, checked to be the made-up one made for this run. */
function madeUp(person, told, session) {
  const stamp = MADE_UP.subject.exec(person.subject || '');
  if (!stamp) throw new Error('the person file is not a test person made by career-regenerate-live-proof.mjs person');
  const [y, mo, d, h, mi, sec] = stamp.slice(1).map(Number);
  if (!(Date.now() - Date.UTC(y, mo - 1, d, h, mi, sec) < MADE_UP.withinMs)) throw new Error('this test person was not made for this run (it is older than 12 hours); make a new one with `person`');
  if (told.targetSub !== person.subject || told.principalId !== person.principal) throw new Error('the credential in the person file is not that test person’s');
  if (session?.principalId !== told.principalId) throw new Error('the browser is signed in as someone else');
}
/** @description Step 1: sign in on the slot's own page; which person the session is; their own store folder, read by Career for this session. */
async function signInAndStore(s, seen) {
  const { origin, person, page } = s, told = (await http(origin, person.token, 'GET', ME)).body || {};
  await page.goto(`${origin}/login?next=${encodeURIComponent(BOARD_LINK)}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.locator('#loginTokenBox > summary').click();
  await page.locator('#loginTokenValue').fill(person.token);
  await page.locator('#loginToken button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname.startsWith('/cockpit'), { timeout: 90000 });
  const session = await page.evaluate((route) => fetch(route, { credentials: 'same-origin', cache: 'no-store' }).then((response) => response.json()), ME);
  await page.goto('about:blank');
  Object.assign(seen, { person: told.principalId || null, browserSessionPerson: session?.principalId || null });
  madeUp(person, told, session);
  s.who = told.principalId;
  s.owner = ownerOf(s.root, told);
  const { generation } = await bound(s);
  seen.store = { folder: '<Career store root>/<tenant id>/people/<person id>', publishedGeneration: generation, readByCareerForThisSession: true, peopleFoldersInThisTenant: fs.readdirSync(path.dirname(s.owner)).length };
}
/** @description Step 2: the prepared job of this size's row, from Career's own read of it. */
async function pickJob(s, seen) {
  const id = s.person.jobs[s.size.job];
  if (!Number.isSafeInteger(id)) throw new Error(`the person file names no prepared job number ${s.size.job + 1}`);
  const job = (await http(s.origin, s.person.token, 'GET', `${API}/jobs/${id}`)).body?.job || {};
  Object.assign(seen, { job: id, title: flat(job.title), company: flat(job.company), status: job.status ?? null, preparation: job.board?.phase ?? null });
  if (!job.has_resume || !job.has_cover || job.board?.phase !== 'ready') throw new Error('this job has no prepared documents');
  s.job = { id, title: flat(job.title) };
}
/** @description Step 3, seed A: the email on the person's record; nothing is written when it is there already. */
async function seedEmail(s, seen) {
  if ((await bound(s)).record.profile.email === MADE_UP.email) { seen.already = 'the made-up email is on the record already; nothing was written'; return; }
  Object.assign(seen, await seed(s, 'A: the email on the record', emailOnRecord));
  const now = await bound(s);
  seen.careerReadsGeneration = now.generation;
  if (now.generation !== seen.to || now.record.profile.email !== MADE_UP.email) throw new Error('after the switch Career does not read the record with the email');
  const review = await http(s.origin, s.person.token, 'GET', `${API}/apply-review/${s.job.id}`, { accepted: 'any' });
  seen.approvalNow = { status: review.status, code: review.body?.code ?? null, words: review.body?.error ?? null };
}
/** @description Step 4: the record changed, so the job's documents are written again through Career's own route; then the letter is today's and the approval opens. */
async function writeAgain(s, seen) {
  const { origin, person, job } = s;
  const queued = (await http(origin, person.token, 'POST', `${API}/regenerate`, { body: { jobs: [job.id], confirmed: true } })).body || {};
  seen.queued = { added: queued.added ?? null, refused: queued.refused || [] };
  const refusal = seen.queued.refused.find((item) => item.postingId === job.id);
  if (refusal && refusal.code !== 'already_queued') throw new Error(`Generate again refused the job: ${refusal.why}`);
  const entry = await writtenAgain(s, seen, 25 * 60000);
  seen.entry = { state: entry.state, attempts: entry.attempts };
  // The ended queue is cleared, as its panel's Clear does, so a later read of Generate again shows only what the approval put there.
  seen.queueCleared = (await http(origin, person.token, 'POST', `${API}/regenerate/clear`, { body: {}, accepted: 'any' })).status;
  if ((await http(origin, person.token, 'GET', `${API}/regenerate`)).body?.queue) throw new Error(`the ended Generate again queue was not cleared (${seen.queueCleared})`);
  const letter = await letterServed(s);
  seen.letterDated = letter?.words || null;
  if (letter?.day !== dayIn(Date.now())) throw new Error(`after Generate again the letter is dated ${letter?.words || 'nothing Career reads'}, not today`);
  const review = await http(origin, person.token, 'GET', `${API}/apply-review/${job.id}`, { accepted: 'any' });
  seen.approval = { status: review.status, code: review.body?.code ?? null, words: review.body?.error ?? null };
  if (review.status !== 200) throw new Error(`the approval does not open: ${review.status} ${review.body?.code || ''} “${review.body?.error || ''}”`);
}
/** @description Step 5, seed B: the job's letter dated one day back, and Career serving it so. */
async function seedLetter(s, seen) {
  const today = dayIn(Date.now());
  Object.assign(seen, await seed(s, 'B: the cover letter dated one day back', (stage) => letterDayBack(stage, s.job.id, today)));
  const served = await letterServed(s);
  seen.letterServedDated = served?.words || null;
  if (served?.day !== dayBefore(today)) throw new Error(`Career serves the letter dated ${served?.words || 'nothing it reads'}, not yesterday`);
}
/** @description Step 6: Fill it in on my Chrome, Approve and start; the answer, and the job in Generate again after it. */
async function firstApprove(s, seen) {
  const { page, origin, job } = s;
  await page.goto(`${origin}${BOARD_LINK}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  s.frame = await sendStep(page, origin, job.id);
  await s.frame.locator('#sendAssist [data-action="assist"]').click({ timeout: 60000 });
  await s.frame.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor({ timeout: 60000 });
  seen.approve = await pressApprove(s);
  const entry = await entryOf(s);
  seen.generateAgainAfter = entry ? { state: entry.state, attempts: entry.attempts, why: entry.retry || entry.note || entry.reason || '' } : null;
  await wait(1500);
  seen.page = { says: await one(s.frame, '#message'), waitingBlock: await one(s.frame, '#assistRewrite') };
  await s.shot('6-first-approve');
  const wrong = firstProblems(seen.approve, entry, job);
  if (wrong.length) throw new Error(wrong.join('; '));
}
/** @description Step 7: the page waits, the queue moves, and the page says the documents are new. The check moves the queue only when nothing moved it for 30 seconds, and says so. */
async function documentsNew(s, seen) {
  const { frame } = s, started = Date.now();
  await frame.locator('#assistRewrite').waitFor({ timeout: 30000 });
  Object.assign(seen, { waitingLine: await one(frame, '#assistRewriteLine'), queueMovedBy: 'the page', timeline: [] });
  if (!seen.waitingLine) throw new Error('the waiting block has no line (#assistRewriteLine)');
  for (let last = ''; !(await frame.locator('#assistNew').first().isVisible());) {
    const entry = await entryOf(s).catch(() => undefined), since = Math.round((Date.now() - started) / 1000);
    if (entry && entry.state !== last) { last = entry.state; seen.timeline.push({ seconds: since, state: entry.state, attempts: entry.attempts }); }
    if (entry && !OPEN.includes(entry.state) && entry.state !== 'done') throw new Error(`Generate again ended the job as ${entry.state}: ${entry.reason}`);
    if (since > 600) throw new Error(`the page did not say the documents are new within 10 minutes (the job is ${entry?.state || 'not in Generate again'})`);
    if (since > 30 && entry?.state === 'queued' && entry.attempts === 0) seen.queueMovedBy = 'this check (POST /regenerate/advance as the person), because the job had not moved 30 seconds after the press';
    if (seen.queueMovedBy !== 'the page') await http(s.origin, s.person.token, 'POST', `${API}/regenerate/advance`, { body: {}, accepted: 'any' }).catch(() => null);
    await wait(5000);
  }
  seen.pageAdvances = s.row.writes[`POST ${API}/regenerate/advance`] || 0;
  seen.says = await one(frame, '#assistNew');
  await s.shot('7-documents-new');
  if (seen.says !== NEW) throw new Error(`#assistNew says “${seen.says}”`);
}
/** @description Step 8: Approve and start again is accepted with a run. Its bind and start are stopped by the browser's route and listed. */
async function secondApprove(s, seen) {
  seen.approve = await pressApprove(s);
  await wait(4000);
  seen.stoppedAfterIt = Object.keys(s.row.stopped).filter((line) => /\/apply-runs\/[^/]+\/(?:bind|start)$/.test(line));
  seen.page = { says: await one(s.frame, '#message') };
  await s.shot('8-second-approve');
  if (seen.approve.status !== 200 || seen.approve.ok !== true || !seen.approve.run?.id) throw new Error(`the second Approve and start was answered ${seen.approve.status} with ok ${seen.approve.ok} and code ${seen.approve.code}: “${seen.approve.error}”`);
}
/** @description Step 9: sign out, and the session no longer answers. */
async function signOut(s, seen) {
  if (!s.page.url().startsWith(s.origin)) await s.page.goto(`${s.origin}/readyz`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  seen.signOut = await s.page.evaluate(() => fetch('/sessions', { method: 'DELETE', credentials: 'same-origin' }).then((response) => response.status).catch(() => 0));
  seen.sessionAfter = await s.page.evaluate((route) => fetch(route, { credentials: 'same-origin', cache: 'no-store' }).then((response) => response.status).catch(() => 0), ME);
  if (![401, 403].includes(seen.sessionAfter)) throw new Error(`after the sign-out the session still answers ${seen.sessionAfter}`);
}
const STEPS = [[1, 'sign in; the person and their own store', signInAndStore], [2, 'a prepared job', pickJob], [3, 'seed A: the email on the record', seedEmail],
  [4, 'the documents written again through Generate again', writeAgain], [5, 'seed B: the letter dated one day back', seedLetter],
  [6, 'Approve and start: answered 200 documents_rewriting, and the job is in Generate again', firstApprove],
  [7, 'the page waits and then says the documents are new', documentsNew], [8, 'Approve and start again: accepted with a run', secondApprove]];

/** @description One step into the receipt: pass, or fail with the words, and what was seen either way. A step after a failed one is not run. */
async function step(s, number, name, work, always = false) {
  const entry = { step: number, name, pass: false, seen: {} }, pictures = s.pictures.size;
  s.row.steps.push(entry);
  if (s.failedAt && !always) entry.notRun = `step ${s.failedAt} did not pass`;
  else {
    try { await work(s, entry.seen); entry.pass = true; }
    catch (error) {
      entry.failure = message(error);
      s.failedAt = s.failedAt || number;
      // A browser step that failed before its own picture is pictured as it stood.
      if (number > 5 && s.pictures.size === pictures) await s.shot(`${number}-as-it-failed`).catch(() => null);
    }
  }
  console.log(JSON.stringify({ size: s.row.size, ...entry }));
}
/** @description One size: its own browser session, steps 1 to 8 on its job, and the sign-out whatever happened. */
async function checkSize(browser, origin, person, root, size, out, receipt) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: size.touch ? 2.625 : 1 });
  const row = { size: `${size.width}x${size.height}`, steps: [], seeds: [], writes: {}, stopped: {}, refused: {} };
  receipt.rows.push(row);
  const s = { origin, person, root, size, row, page: null, frame: null, owner: null, who: null, job: null, failedAt: 0, pictures: new Set() };
  row.pictures = [];
  try {
    await guard(context, origin, row);
    s.page = await context.newPage();
    s.shot = async (name) => { await s.page.screenshot({ path: path.join(out, `${size.name}-${name}.png`) }); s.pictures.add(name); row.pictures = [...s.pictures].map((one) => `${size.name}-${one}.png`); };
    for (const [number, name, work] of STEPS) await step(s, number, name, work);
    await step(s, 9, 'sign out', signOut, true);
  } finally { await context.close(); }
}
/** @description `check`: every size asked for; the receipt and the verdict. Exit 0 only when every step of every size passed. */
async function check(origin, file, store, out, sizes) {
  const person = JSON.parse(fs.readFileSync(file, 'utf8')), root = careerRoot(store);
  if (!Array.isArray(person.jobs) || !person.jobs.length) throw new Error('the person file names no prepared job (make the person with career-regenerate-live-proof.mjs person)');
  fs.mkdirSync(out, { recursive: true });
  const served = await http(origin, person.token, 'GET', `${API}/_smoke`, { accepted: 'any' }).catch(() => ({ body: null }));
  const receipt = { origin, at: new Date().toISOString(), career: served.body && served.body.version, schedulerEnabled: (await http(origin, '', 'GET', '/readyz')).body?.schedulerEnabled ?? null,
    contract: 'Career 1.80.39: an approval of documents that do not match the record is answered 200, and its Generate again entry is kept', sizes: sizes.map((size) => `${size.width}x${size.height}`), rows: [] };
  const browser = await playwright().chromium.launch({ headless: true, args: ['--mute-audio'] });
  try { for (const size of sizes) await checkSize(browser, origin, person, root, size, out, receipt); }
  finally { await browser.close(); }
  const steps = receipt.rows.flatMap((row) => row.steps);
  Object.assign(receipt, { passed: steps.filter((one) => one.pass).length, failed: steps.filter((one) => one.failure).length, notRun: steps.filter((one) => one.notRun).length });
  receipt.verdict = receipt.passed === steps.length ? 'PASS' : 'FAIL';
  fs.writeFileSync(path.join(out, 'career-letter-loop-live.json'), JSON.stringify(receipt, null, 2));
  console.log(`${receipt.verdict}: ${receipt.passed} of ${steps.length} steps passed, ${receipt.failed} failed, ${receipt.notRun} not run (${receipt.sizes.join(', ')}; Career ${receipt.career}). Pictures and the receipt: ${out}`);
  return receipt.verdict === 'PASS' ? 0 : 1;
}

const [mode, base, file, store, out, wanted = 'desktop'] = process.argv.slice(2);
try {
  if (mode !== 'check' || !base || !file || !store || !out) throw new Error('usage: check http://127.0.0.1:38798 <person file> <slot env file | Career store root> <out folder> [desktop|phone|desktop,phone]');
  const sizes = wanted.split(',').map((name) => SIZES[name] || fail(`no such size: ${name} (desktop, phone)`));
  process.exitCode = await check(testSlot(base), file, store, out, sizes);
} catch (error) {
  console.error(`career-letter-loop-live-proof: ${message(error)}`);
  process.exitCode = 1;
}
