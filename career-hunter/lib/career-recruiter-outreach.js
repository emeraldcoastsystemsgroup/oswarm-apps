/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.31, CAR-6 part 1: what the intro note needs besides the record. The person's note settings (the travel they tell recruiters and the résumé link, each falling back to their Saved answers and record), kept in their own folder as recruiter-outreach.json, and the check that the résumé link answers and shows their current résumé before a note is offered (on 2026-12-01 the page behind the owner's link was out of date). The check reads the page through the kernel's public page reader when the installation offers it (ctx.web.read) and passes when the page names the record's latest employer and latest title; otherwise the person opens the link and says it shows their current résumé. A check holds until the link or the latest role changes, and for 7 days (Career's) or 30 (the person's).
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.32, CAR-6 part 2: the settings also keep Find recruiters for me every week (findWeekly, off until the person turns it on) and what the last finder run did (lastFind: when, searches, failures, people added).
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Review 1309: identify LinkedIn and its subdomains before a
 * public-page read, so those résumé links use only the person's own confirmation.
 */
'use strict';
const crypto = require('node:crypto');
const path = require('node:path');
const intro = require('./career-recruiter-intro');

/** The person's note settings and their résumé link's last check, in their own folder. */
const FILE = 'recruiter-outreach.json';
const MAX_FILE = 64 * 1024;
const DAY = 86400000;
/** How long a check holds: Career's own read, and the person's word. */
const HOLDS = { career: 7 * DAY, you: 30 * DAY };

/** @description Whether a web address belongs to LinkedIn; a trailing DNS dot does not change its host. */
function isLinkedIn(link) {
  try {
    const host = new URL(link).hostname.toLowerCase().replace(/\.+$/, '');
    return host === 'linkedin.com' || host.endsWith('.linkedin.com');
  } catch { return false; }
}

/**
 * @description The person's note settings, empty when none are saved; a file that is not theirs to read is refused.
 * @param {object} fs - node:fs.
 * @param {string} dir - The person's own folder.
 * @returns {{version:1, travel:string, resumeLink:string, check:object|null}} The settings.
 */
function read(fs, dir) {
  const file = path.join(dir, FILE);
  let stat;
  try { stat = fs.lstatSync(file); } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, travel: '', resumeLink: '', check: null, findWeekly: false, lastFind: null };
    throw error;
  }
  if (!stat.isFile() || stat.size > MAX_FILE) throw Object.assign(new Error('Your note settings could not be read.'), { status: 503 });
  let value;
  try { value = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { value = null; }
  const own = value && typeof value === 'object' ? value : {};
  return { version: 1, travel: intro.TRAVEL.includes(own.travel) ? own.travel : '', resumeLink: typeof own.resumeLink === 'string' ? own.resumeLink : '',
    check: own.check && typeof own.check === 'object' ? own.check : null, findWeekly: own.findWeekly === true,
    lastFind: own.lastFind && typeof own.lastFind === 'object' ? own.lastFind : null };
}

/** @description Write the settings whole, so a reader never sees half a file. */
function write(fs, dir, state) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, FILE), temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(state) + '\n', { mode: 0o600 });
  fs.renameSync(temp, file);
}

/** @description What a check was made against: the link and the record's latest role. A change to either voids it. */
function stampOf(link, latest) {
  return crypto.createHash('sha256').update(JSON.stringify([link, latest?.org || '', latest?.title || '', latest?.start ?? null])).digest('hex').slice(0, 24);
}

/**
 * @description Where the résumé link's check stands now.
 * @param {object|null} check - The kept check.
 * @param {string} link - The link the note would carry.
 * @param {object|null} latest - The record's latest role.
 * @param {number} now - Milliseconds.
 * @returns {{state:'ok'|'unchecked'|'stale'|'failed', by?:string, at?:string, reason:string}} The state, in the person's words.
 */
function checkState(check, link, latest, now) {
  if (!link) return { state: 'unchecked', reason: 'Add the web address of your résumé first.' };
  if (!check) return { state: 'unchecked', reason: 'Check your résumé link before Career writes a note.' };
  if (check.stamp !== stampOf(link, latest)) return { state: 'stale', reason: 'Your résumé link or your latest role changed since the link was checked. Check it again.' };
  if (!check.ok) return { state: 'failed', by: check.by, at: check.at, reason: String(check.reason || 'Your résumé link did not pass its check.') };
  if (now - Date.parse(check.at) > (HOLDS[check.by] || 0)) return { state: 'stale', by: check.by, at: check.at, reason: 'Your résumé link was last checked over a week ago. Check it again.' };
  return { state: 'ok', by: check.by, at: check.at, reason: check.by === 'you' ? 'You said this link shows your current résumé.' : 'Career read this link: it shows your latest role.' };
}

/** @description Words as a page check compares them: lowercase ASCII letters and digits, single-spaced. */
const words = (text) => ` ${intro.ascii(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/**
 * @description Read the résumé link through the kernel's public page reader and say whether it shows the current
 * résumé: it answers, and its page names the record's latest employer and latest title.
 * @param {Function} readPage - async ({url, maxChars}) => {status, title, content}: ctx.web.read.
 * @param {string} link - The résumé link.
 * @param {{org:string, title:string}} latest - The record's latest role.
 * @returns {Promise<{ok:boolean, reason:string}>} The outcome, in the person's words.
 */
async function verify(readPage, link, latest) {
  let page;
  try { page = await readPage({ url: link, maxChars: 20000 }); } catch (error) {
    return { ok: false, reason: 'Your résumé link did not answer when Career opened it. Check the address and that the site is up.' };
  }
  const status = Number(page?.status);
  if (!(status >= 200 && status < 300)) return { ok: false, reason: `Your résumé link answered ${Number.isFinite(status) ? status : 'with an error'}, not the résumé.` };
  const text = words(`${page?.title || ''} ${page?.content || ''}`);
  if (latest?.org && !text.includes(words(latest.org))) return { ok: false, reason: `Your résumé link answers, but its page does not name ${latest.org}, your latest employer in Career. Update the résumé there first.` };
  if (latest?.title && !text.includes(words(latest.title))) return { ok: false, reason: `Your résumé link answers, but its page does not show your latest role, ${latest.title}. Update the résumé there first.` };
  return { ok: true, reason: 'Career read this link: it shows your latest role.' };
}

/**
 * @description A kept check for this link and latest role.
 * @param {'career'|'you'} by - Who checked.
 * @param {{ok:boolean, reason:string}} outcome - verify()'s, or the person's word.
 * @param {string} link - The link checked.
 * @param {object|null} latest - The record's latest role.
 * @param {number} now - Milliseconds.
 * @returns {object} The check to keep.
 */
function checkOf(by, outcome, link, latest, now) {
  return { by, ok: outcome.ok === true, reason: String(outcome.reason || '').slice(0, 300), at: new Date(now).toISOString(), stamp: stampOf(link, latest) };
}

module.exports = { FILE, HOLDS, isLinkedIn, read, write, stampOf, checkState, verify, checkOf };
