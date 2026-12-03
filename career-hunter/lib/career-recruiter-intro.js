/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.31, CAR-6 part 1 (the owner, 2026-12-01: "creating an intro and then linking the user to make the connection and copy the text"; the notes written by hand that day were corrected three times): the intro note a person sends a recruiter, at most 300 plain-ASCII characters, written only from the person's own Career record (the years and employers of its dated roles, its latest title, its clearance, its name and the link to the résumé it keeps) and their saved criteria (the Matching area's place and whether remote work is in it, and the travel they tell recruiters). Never from the recruiter's specialty, city or firm: the recruiter's first name is the one thing of theirs it takes. It never says "remote" without the travel that goes with it, never names a kind of role or sector, and a note that cannot fit 300 characters is refused, not cut. Pure: no file, no network.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Review 1309: preserve a clearance's recorded status; an unstated
 * status is never promoted to Active in a recruiter's note.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | A saved matching area states where the person is looking;
 * it never establishes where they live.
 */
'use strict';

/** LinkedIn's limit for a connection note, the limit the owner gave. */
const MAX_NOTE = 300;
/** The travel a person may tell recruiters, the same closed set as the Travel for work standing answer. */
const TRAVEL = ['None', 'Up to 10%', 'Up to 25%', 'Up to 50%', 'Up to 75%', 'Up to 100%'];
/** Words that name a security clearance level (career-apply-record-rules.js LEVELS). */
const LEVELS = /\b(ts\s*\/?\s*sci|top secret|secret|confidential|public trust|q clearance|l clearance)\b/i;
/** Words that say a clearance is not held now. */
const LAPSED = /\b(inactive|expired|lapsed|none|no longer|not)\b/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const CURRENT = /^(present|current|now|today|ongoing)$/i;

const list = (value) => (Array.isArray(value) ? value : []);
const object = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

/**
 * @description Text as plain ASCII: accents dropped from their letters, typographic quotes, dashes, ellipses and spaces
 * made plain, and anything else outside printable ASCII removed, so nothing reaches a pasted note as escape codes.
 * @param {*} value - Any text.
 * @returns {string} Printable ASCII, single-spaced, trimmed.
 */
function ascii(value) {
  return String(value ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"')
    .replace(/[‐-―−]/g, '-').replace(/…/g, '...').replace(/[  -​  　]/g, ' ')
    .replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
}

/** @description Whether text is only what a note may carry: printable ASCII and line breaks. */
const plain = (text) => /^[\x20-\x7e\n]*$/.test(text);

/** @description A recorded month ("2005-06", "Jun 2005", "06/2005", "2005") as a month count; null when none. */
function monthOf(value) {
  const text = ascii(value).toLowerCase();
  let match = /^(\d{4})(?:[-/.](\d{1,2}))?/.exec(text);
  if (match) return Number(match[1]) * 12 + Math.min(Math.max(Number(match[2] || 1), 1), 12) - 1;
  match = /^(\d{1,2})[-/.](\d{4})$/.exec(text);
  if (match) return Number(match[2]) * 12 + Math.min(Math.max(Number(match[1]), 1), 12) - 1;
  match = /([a-z]{3})[a-z]*\.?\s+(\d{4})/.exec(text);
  if (match && MONTHS.includes(match[1])) return Number(match[2]) * 12 + MONTHS.indexOf(match[1]);
  return null;
}

/**
 * @description The record's dated roles that are public, newest first: title, employer, start and end as month counts
 * (a role with no end, or one that says Present, runs to `now`).
 * @param {object} careerDb - The person's career_db.json.
 * @param {number} now - Milliseconds.
 * @returns {Array<{title:string, org:string, start:number, end:number}>} Roles.
 */
function rolesOf(careerDb, now) {
  const today = new Date(now).getUTCFullYear() * 12 + new Date(now).getUTCMonth();
  return list(careerDb?.roles).map(object).filter((role) => role.public !== false).map((role) => {
    const end = !ascii(role.end) || CURRENT.test(ascii(role.end)) ? today : monthOf(role.end);
    return { title: ascii(role.title), org: ascii(role.org || role.employer), start: monthOf(role.start), end };
  }).filter((role) => role.org && role.start !== null && role.end !== null && role.end >= role.start)
    .sort((a, b) => b.start - a.start || b.end - a.end);
}

/** @description Whole years in the roles at the named employers, overlaps counted once. */
function yearsAt(roles, orgs) {
  const spans = roles.filter((role) => orgs.includes(role.org)).map((role) => [role.start, role.end + 1]).sort((a, b) => a[0] - b[0]);
  let months = 0, from = null, to = null;
  for (const [start, end] of spans) {
    if (to === null || start > to) { if (to !== null) months += to - from; from = start; to = end; } else to = Math.max(to, end);
  }
  if (to !== null) months += to - from;
  return Math.floor(months / 12);
}

/**
 * @description What the note may say about the person's work, from the record alone: the one or two most recent
 * employers (oldest first, as a person says them) with the whole years spent there, and the latest role's title.
 * @param {Array<object>} roles - rolesOf().
 * @returns {Array<{orgs:string[], years:number, title:string}>} The fullest first; empty when no dated role.
 */
function experienceOf(roles) {
  const orgs = [...new Set(roles.map((role) => role.org))].slice(0, 2);
  const title = roles[0]?.title || '';
  const out = [];
  for (const named of [orgs, orgs.slice(0, 1)]) {
    if (!named.length) continue;
    const years = yearsAt(roles, named);
    if (years >= 1) out.push({ orgs: named.slice().reverse(), years, title });
  }
  return out;
}

/** @description The record's clearance as stated, or '' when it records none held now. */
function clearanceOf(careerDb, saved) {
  const answer = list(saved).find((item) => /clearance/i.test(String(item?.text || '')) && ascii(item?.value));
  const value = ascii(object(careerDb?.profile).clearance) || ascii(answer?.value);
  if (!value || value.length > 60 || !LEVELS.test(value) || LAPSED.test(value)) return '';
  return /clearance/i.test(value) || value.split(' ').length > 3 ? value : `${value} clearance`;
}

/**
 * @description The sentence of what the person is open to, from their saved criteria only. Remote work is named only
 * with the travel that goes with it (the owner, 2026-12-01: "when you say remote either dont include it or specify").
 * @param {{near:string, includeRemote:boolean}|null} area - The Matching area, or null when none is saved.
 * @param {string} travel - One of TRAVEL, or ''.
 * @returns {string} The sentence, or '' when no criteria are saved.
 */
function openTo(area, travel) {
  if (!area || !ascii(area.near)) return '';
  const known = TRAVEL.includes(travel) ? travel : '';
  const trips = known === 'None' ? 'no travel' : known ? `${known.toLowerCase()} travel` : '';
  if (area.includeRemote === true && trips) return `Open to local or remote work with ${trips}.`;
  return `Open to local work${trips ? ` with ${trips}` : ''}.`;
}

/** @description The person's résumé link from the record, or the one they saved for recruiters; '' when neither is a web address. */
function resumeLinkOf(careerDb, saved) {
  const own = String(saved || '').trim() || String(object(object(careerDb?.profile).web_presence).resume || '').trim();
  return /^https?:\/\/[\x21-\x7e]+$/i.test(own) && own.length <= 200 ? own : '';
}

/** @description A first name: the first word, letters, apostrophes and hyphens only. */
function firstName(name) {
  const word = ascii(name).split(' ')[0] || '';
  return /^[A-Za-z][A-Za-z'-]{0,29}$/.test(word) ? word : '';
}

/** @description The person's view the note is written from: everything it may say, read from their record and criteria. */
function factsOf({ careerDb, saved, area, travel, resumeLink, now }) {
  const roles = rolesOf(careerDb, now);
  return { name: firstName(object(careerDb?.profile).name), experience: experienceOf(roles), clearance: clearanceOf(careerDb, saved),
    near: area ? ascii(area.near) : '', openTo: openTo(area, travel), link: resumeLinkOf(careerDb, resumeLink), latest: roles[0] || null };
}

/** @description One wording of the note; the parts left out are named by `drop`. */
function compose(facts, greeting, drop) {
  const work = facts.experience[drop.has('second') ? facts.experience.length - 1 : 0];
  const orgs = work.orgs.join(' and ');
  const lines = [
    !drop.has('near') && facts.near ? `Looking near ${facts.near}.` : '',
    `I have ${work.years} years with ${orgs}${!drop.has('title') && work.title ? `, most recently as ${work.title}` : ''}.`,
    !drop.has('clearance') ? (facts.clearance ? `${facts.clearance}.` : '') : '',
    facts.openTo,
    `Resume: ${facts.link}${facts.name ? ` -${facts.name}` : ''}`,
  ].filter(Boolean);
  return `${greeting}\n${lines.join(' ')}`;
}

/**
 * @description The intro note for one recruiter, or the reason there is none. The note shortens by leaving out, in
 * order, the latest title, the second employer, where the person lives and the clearance; it is refused when even
 * the shortest does not fit MAX_NOTE.
 * @param {object} facts - factsOf().
 * @param {{contact_name?:string}} recruiter - The entry; only its contact's first name is used.
 * @returns {{ok:true, note:string, length:number}|{ok:false, code:string, reason:string}} The note.
 */
function writeNote(facts, recruiter) {
  if (!facts.experience.length) return { ok: false, code: 'no_dated_role', reason: 'Your Career record has no dated role yet, so the note has no experience to state. Add your work history on My résumé.' };
  if (!facts.link) return { ok: false, code: 'no_resume_link', reason: 'Add the web address of your résumé (Recruiters, Your note settings) so the note can end with it.' };
  const who = firstName(recruiter?.contact_name);
  const greeting = who ? `Hi ${who},` : 'Hello,';
  const steps = [[], ['title'], ['title', 'second'], ['title', 'second', 'near'], ['title', 'second', 'near', 'clearance']];
  for (const step of steps) {
    const note = compose(facts, greeting, new Set(step));
    if (note.length <= MAX_NOTE && plain(note)) return { ok: true, note, length: note.length };
  }
  return { ok: false, code: 'too_long', reason: `Even the shortest note is over ${MAX_NOTE} characters; shorten the résumé link.` };
}

/**
 * @description A note the person wrote or changed, made safe to paste: plain ASCII, at most MAX_NOTE characters.
 * @param {*} text - The person's text.
 * @returns {{ok:true, note:string, changed:boolean}|{ok:false, code:string, reason:string}} The kept note, or the refusal.
 */
function ownNote(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, code: 'empty', reason: 'Write the note first.' };
  const note = text.replace(/\r\n?/g, '\n').split('\n').map(ascii).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (note.length > MAX_NOTE) return { ok: false, code: 'too_long', reason: `The note is ${note.length} characters; LinkedIn takes ${MAX_NOTE}.` };
  return { ok: true, note, changed: note !== text.trim() };
}

module.exports = { MAX_NOTE, TRAVEL, ascii, plain, monthOf, rolesOf, experienceOf, clearanceOf, openTo, resumeLinkOf, firstName, factsOf, writeNote, ownNote };
