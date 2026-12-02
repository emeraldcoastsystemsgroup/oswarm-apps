/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.24, build 4 of the Career assessment of 2026-12-01 (first slice): recruiters Career finds and keeps. Staffing agencies are read from the shared job list (9 agencies held 6,476 open postings, 78 in the owner's role and area, and nothing called them agencies), each with its in-area roles and the posting Career found it through; a pasted or uploaded list goes in once, duplicates merged by firm and e-mail; each entry carries where it came from, and entries kept before these fields say which month's list they came from ("June list"). Nothing here sends anything.
 */
'use strict';

/** Staffing agencies by name, as the shared job list writes them (normalised by firmKey). */
const AGENCY_NAMES = new Set(['robert half', 'insight global', 'teksystems', 'experis', 'judge group',
  'clearancejobs workforce solutions', 'gtsc talent solutions', 'chipton ross', 'syntax', 'kforce', 'randstad',
  'adecco', 'manpowergroup', 'aerotek', 'allegis group', 'apex systems', 'modis', 'akkodis', 'beacon hill staffing group',
  'motion recruitment', 'collabera', 'cybercoders', 'hays', 'actalent', 'kelly services', 'spherion']);
/** Words in an employer's own name that say it places people with other employers. */
const AGENCY_WORDS = /\b(staffing|talent solutions|workforce solutions|recruiting|recruitment|staff augmentation)\b/i;
const SUFFIXES = /\b(inc|incorporated|llc|l\.l\.c|ltd|limited|corp|corporation|co|company|plc|lp|the)\b/g;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
/** The most rows one import takes, and the most characters of pasted text. */
const IMPORT_ROWS = 2000;
const IMPORT_CHARS = 1024 * 1024;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const URL_TEXT = /^(https?:\/\/|www\.)\S+$/i;
const PHONE = /^\+?[\d\s().-]{7,20}$/;
/** Header words an imported list may use for each field. */
const HEADERS = {
  firm: ['firm', 'company', 'agency', 'organization', 'organisation', 'employer', 'firm name', 'company name'],
  contact_name: ['name', 'contact', 'recruiter', 'contact name', 'full name', 'recruiter name'],
  contact_email: ['email', 'e-mail', 'email address', 'mail'],
  contact_phone: ['phone', 'telephone', 'mobile', 'cell', 'phone number'],
  contact_role: ['title', 'role', 'position', 'job title'],
  contact_link: ['linkedin', 'link', 'profile', 'linkedin url', 'profile url'],
  website: ['website', 'site', 'web', 'url'],
  notes: ['notes', 'note', 'comments', 'comment'],
};

/**
 * @description One firm's name as a key: case, punctuation, a parenthesised aside and company suffixes are ignored.
 * @param {string} name - A firm or employer name.
 * @returns {string} The key; empty for no name.
 */
function firmKey(name) {
  return String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/&/g, ' and ').replace(SUFFIXES, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

/** @description Whether an employer in the job list is a staffing agency. @param {string} name @returns {boolean} */
function isAgency(name) {
  return AGENCY_NAMES.has(firmKey(name)) || AGENCY_WORDS.test(String(name || ''));
}

/**
 * @description Where an entry came from, in a person's words. An entry kept before Career recorded sources is named
 * by the month it was last saved: the owner's 191 entries of June 2026 read "June list".
 * @param {object} row - A recruiter_firms row.
 * @returns {string} The label.
 */
function sourceLabel(row) {
  if (row.source_label) return String(row.source_label);
  if (row.source === 'job-list') return 'Job list';
  if (row.source === 'import') return 'Imported list';
  if (row.source === 'manual') return 'Added by you';
  const at = Date.parse(String(row.updated_at || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(row.updated_at || '')) ? '' : 'Z'));
  return Number.isFinite(at) ? `${MONTHS[new Date(at).getUTCMonth()]} list` : 'Earlier list';
}

/** @description The day `days` after `from`, as YYYY-MM-DD. */
function dayAfter(from, days) {
  return new Date(Date.parse(from) + days * 86400000).toISOString().slice(0, 10);
}

/**
 * @description Split pasted text into rows of cells: tab, comma, semicolon or bar separated, with quoted cells.
 * @param {string} text - The list.
 * @returns {Array<Array<string>>} Rows of trimmed cells.
 */
function cells(text) {
  const lines = String(text).split(/\r?\n/).filter((line) => line.trim());
  const first = lines[0] || '';
  const delimiter = ['\t', ',', ';', '|'].find((d) => first.includes(d)) || '\t';
  return lines.slice(0, IMPORT_ROWS + 1).map((line) => {
    const out = [];
    let cell = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted && c === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = !quoted;
      else if (c === delimiter && !quoted) { out.push(cell.trim()); cell = ''; }
      else cell += c;
    }
    out.push(cell.trim());
    return out;
  });
}

/** @description The field each column holds when the first row is a header, or null. */
function headerFields(row) {
  const fields = row.map((cell) => Object.keys(HEADERS).find((key) => HEADERS[key].includes(cell.toLowerCase())) || null);
  return fields.filter(Boolean).length >= 2 && fields.includes('firm') ? fields : null;
}

/** @description Read one row with no header: e-mail, link, phone by their shape; then firm, name and title in order. */
function guessed(row) {
  const entry = {}, rest = [];
  for (const cell of row) {
    if (!cell) continue;
    const email = cell.match(EMAIL);
    if (email && !entry.contact_email) entry.contact_email = email[0];
    else if (URL_TEXT.test(cell)) entry[/linkedin\.com/i.test(cell) ? 'contact_link' : 'website'] = cell;
    else if (PHONE.test(cell) && /\d{3}/.test(cell)) entry.contact_phone = cell;
    else rest.push(cell);
  }
  [entry.firm, entry.contact_name, entry.contact_role] = rest;
  if (rest.length > 3) entry.notes = rest.slice(3).join('; ');
  return entry;
}

/**
 * @description The entries of a pasted list, each with a firm, duplicates within the list merged.
 * @param {string} text - The list as pasted or read from a file.
 * @returns {{entries: Array<object>, duplicates: number, unreadable: number}} What the list holds.
 */
function parseList(text) {
  if (typeof text !== 'string' || !text.trim()) throw Object.assign(new Error('Paste a list or choose a file.'), { status: 400 });
  if (text.length > IMPORT_CHARS) throw Object.assign(new Error('That list is larger than 1 MB.'), { status: 413 });
  const rows = cells(text), header = headerFields(rows[0] || []);
  const body = header ? rows.slice(1) : rows;
  const entries = [], byKey = new Map();
  let duplicates = 0, unreadable = 0;
  for (const row of body.slice(0, IMPORT_ROWS)) {
    const entry = header ? Object.fromEntries(header.map((field, i) => [field, row[i]]).filter(([field, value]) => field && value)) : guessed(row);
    if (entry.contact_email) entry.contact_email = (String(entry.contact_email).match(EMAIL) || [''])[0].toLowerCase() || undefined;
    if (!firmKey(entry.firm)) { unreadable++; continue; }
    const key = entryKey(entry), seen = byKey.get(key);
    if (seen) { duplicates++; fill(seen, entry); continue; }
    byKey.set(key, entry);
    entries.push(entry);
  }
  return { entries, duplicates, unreadable };
}

/** @description Same firm and same e-mail, or same firm and same name when no e-mail is known, is one entry. */
function entryKey(entry) {
  const email = String(entry.contact_email || '').toLowerCase();
  return firmKey(entry.firm) + '|' + (email || 'name:' + firmKey(entry.contact_name));
}

/** @description Give `target` every field it lacks from `source`; nothing it holds is replaced. */
function fill(target, source) {
  for (const [key, value] of Object.entries(source)) if (value && !target[key]) target[key] = value;
  return target;
}

module.exports = { AGENCY_NAMES, IMPORT_ROWS, firmKey, isAgency, sourceLabel, dayAfter, parseList, entryKey, fill };
