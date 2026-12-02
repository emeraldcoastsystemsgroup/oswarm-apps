/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.27, plan 2026-12-01 section 4.2 (c): the messages file of the person's own LinkedIn data export (messages.csv: CONVERSATION ID, CONVERSATION TITLE, FROM, SENDER PROFILE URL, TO, DATE, SUBJECT, CONTENT, ...) read into Recruiters as past contacts. The person is the name that wrote most; each conversation of the last twelve months becomes its other person, with their profile address, the last date and what it was about, and the ones whose own words read as a recruiter's are kept. Read from the file the person chose; LinkedIn itself is never opened.
 */
'use strict';

const MAX_CHARS = 8 * 1024 * 1024;
const MONTHS = 12;
const RECRUITER_WORDS = /\b(?:recruit\w*|talent|opportunit(?:y|ies)|role|position|opening|hiring|requisition|contract|your background|your experience|interested in)\b/i;

/**
 * @description Rows of an RFC 4180 CSV: quoted fields may hold commas, doubled quotes and line breaks.
 * @param {string} text - The file.
 * @returns {Array<Array<string>>} Its rows.
 */
function csvRows(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((value) => value.trim()));
}

/** @description The export's rows as objects keyed by their header, upper-cased. */
function records(text) {
  if (typeof text !== 'string' || !text.trim()) throw Object.assign(new Error('Choose the messages file of your LinkedIn data export.'), { status: 400 });
  if (text.length > MAX_CHARS) throw Object.assign(new Error('That file is larger than 8 MB.'), { status: 413 });
  const [head, ...rows] = csvRows(text.replace(/^﻿/, ''));
  const keys = (head || []).map((key) => key.trim().toUpperCase());
  if (!['CONVERSATION ID', 'FROM', 'DATE'].every((key) => keys.includes(key))) {
    throw Object.assign(new Error('That is not the messages file of a LinkedIn data export (it needs CONVERSATION ID, FROM and DATE).'), { status: 400 });
  }
  return rows.map((row) => Object.fromEntries(keys.map((key, i) => [key, String(row[i] || '').trim()])));
}

/** @description The name that wrote most: the export's owner. */
function owner(rows) {
  const counts = new Map();
  for (const row of rows) if (row.FROM) counts.set(row.FROM, (counts.get(row.FROM) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/**
 * @description The conversations of the last twelve months, each as its other person, and the ones that read as a recruiter's.
 * @param {string} text - messages.csv.
 * @param {number} now - Milliseconds.
 * @returns {{conversations:number, recruiters:Array<object>}} How many conversations, and the recruiters among them.
 */
function conversations(text, now) {
  const rows = records(text), me = owner(rows), since = now - MONTHS * 30.5 * 86400000, byId = new Map();
  for (const row of rows) {
    const at = Date.parse(String(row.DATE).replace(' UTC', 'Z').replace(' ', 'T'));
    if (!row['CONVERSATION ID'] || !Number.isFinite(at) || at < since) continue;
    if (!byId.has(row['CONVERSATION ID'])) byId.set(row['CONVERSATION ID'], { title: row['CONVERSATION TITLE'] || row.SUBJECT || '', last: 0, theirs: [] });
    const talk = byId.get(row['CONVERSATION ID']);
    talk.last = Math.max(talk.last, at);
    if (row.FROM && row.FROM !== me) talk.theirs.push(row);
  }
  const recruiters = [];
  for (const talk of byId.values()) {
    const first = talk.theirs[0];
    if (!first || !talk.theirs.some((row) => RECRUITER_WORDS.test(row.SUBJECT + ' ' + row.CONTENT + ' ' + talk.title))) continue;
    recruiters.push({ name: first.FROM, profile: first['SENDER PROFILE URL'] || '', about: (talk.title || first.SUBJECT || first.CONTENT).slice(0, 200),
      last: new Date(talk.last).toISOString().slice(0, 10) });
  }
  return { conversations: byId.size, recruiters };
}

/** @description One recruiter of the export as an import entry: their name stands for the firm until the person names it. */
function entry(recruiter) {
  const link = /^https:\/\/(?:www\.)?linkedin\.com\/in\//.test(recruiter.profile) ? recruiter.profile : undefined;
  return { firm: recruiter.name, contact_name: recruiter.name, contact_link: link, notes: `${recruiter.about} (last message ${recruiter.last})` };
}

module.exports = { csvRows, conversations, entry, owner };
