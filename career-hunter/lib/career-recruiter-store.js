/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.24, build 4 of the Career assessment of 2026-12-01 (first slice): the recruiter tracker's new fields (source, kind, what they place, area, where Career found them, e-mail and phone) added to an existing store on its next write; staffing agencies read from the shared job list in the person's own area, with the posting each was found through; an import that merges duplicates by firm and e-mail and never replaces what the person saved; and the person's own jobs at each firm. Reads never write.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.32, CAR-6 part 2: the employers of the person's own kept jobs in their area, newest first (where in-house recruiters are looked for), and found recruiters put in the list once, as To contact, marked as found by a web search with the search they came from.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.31, CAR-6 part 1: two more columns added on the next write, the entry's intro note (intro_note, at most 300 plain-ASCII characters) and when it was written (intro_at).
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Recheck current recruiter identities after BEGIN IMMEDIATE using
 * the finder's shared keys, so overlapping searches preserve existing contacts and insert only new people.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Exclude unapplied postings older than 60 days from staffing agency discovery and own-job recruiter links while keeping applied history.
 */
'use strict';
const sources = require('./career-recruiter-sources');
const finder = require('./career-recruiter-find');
const jobAge = require('./career-job-age');

/** Columns this release adds to recruiter_firms, created on the store's next write. */
const NEW_COLUMNS = ['source', 'source_label', 'kind', 'places', 'area', 'source_url', 'source_date', 'contact_email', 'contact_phone',
  'intro_note', 'intro_at'];
/** Days before a follow-up falls due after a recruiter is contacted. */
const FOLLOW_UP_DAYS = 7;
/** An agency is new while its newest posting in the person's area is this many days old or less. */
const NEW_DAYS = 7;
/** Statuses of the person's own jobs that link a recruiter to a job at that firm. */
const OWN_JOB_STATUSES = ['saved', 'approved', 'preparing', 'ready', 'applied', 'interview', 'offer'];

/** @description Add the columns this release reads to a writable store; an existing column is left as it is. */
function ensureColumns(db) {
  const have = new Set(db.prepare('PRAGMA table_info(recruiter_firms)').all().map((column) => column.name));
  for (const column of NEW_COLUMNS) if (!have.has(column)) db.exec(`ALTER TABLE recruiter_firms ADD COLUMN ${column} TEXT`);
}

/**
 * @description Staffing agencies in the shared job list, each with its open roles in the roles the job list follows (target_role), how
 * many are in the person's area, the titles it places most and the newest in-area posting Career found it through.
 * @param {object} corpus - A read handle with the shared corpus attached as `corpus`.
 * @param {string|null} areaSql - The person's search area as a predicate on alias p, or null when none is saved.
 * @param {number} now - Milliseconds.
 * @returns {Array<object>} Agencies, newest in-area posting first.
 */
function agencies(corpus, areaSql, now) {
  const companies = corpus.prepare('SELECT id, name FROM corpus.companies').all().filter((row) => sources.isAgency(row.name));
  if (!companies.length) return [];
  const area = areaSql ? `CASE WHEN ${areaSql} THEN 1 ELSE 0 END` : '0';
  const rows = corpus.prepare(`SELECT p.id, p.company_id, p.title, p.url, p.first_seen_at, p.remote, ${area} AS in_area
    FROM corpus.postings_corpus p WHERE p.company_id IN (${companies.map(() => '?').join(',')})
      AND p.active = 1 AND p.target_role = 1 AND ${jobAge.sqlWithinActiveAge('p')} ORDER BY p.first_seen_at DESC, p.id DESC LIMIT 20000`).all(...companies.map((c) => c.id));
  return companies.map((company) => agencyCard(company, rows.filter((row) => row.company_id === company.id), now))
    .filter((card) => card.roles > 0)
    .sort((a, b) => (Date.parse(b.found?.firstSeen || 0) || 0) - (Date.parse(a.found?.firstSeen || 0) || 0) || a.firm.localeCompare(b.firm));
}

/** @description One agency's card from its open in-lane postings. */
function agencyCard(company, rows, now) {
  const near = rows.filter((row) => row.in_area === 1), titles = new Map();
  for (const row of near.length ? near : rows) titles.set(row.title, (titles.get(row.title) || 0) + 1);
  const newest = near[0] || null, seen = newest ? Date.parse(String(newest.first_seen_at).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(newest.first_seen_at) ? '' : 'Z')) : NaN;
  return { firm: company.name, companyId: company.id, kind: 'agency', roles: rows.length, inArea: near.length,
    remote: near.filter((row) => row.remote === 1).length,
    places: [...titles.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([title]) => title),
    found: newest ? { postingId: newest.id, title: newest.title, url: newest.url, firstSeen: Number.isFinite(seen) ? new Date(seen).toISOString() : null } : null,
    isNew: Number.isFinite(seen) && now - seen <= NEW_DAYS * 86400000 };
}

/**
 * @description Put a parsed list into the person's tracker: a new entry is added, an entry that is already there
 * (same firm and e-mail, or same firm and name with no e-mail) only gains the fields it lacked.
 * @param {object} db - The person's writable store.
 * @param {{entries:Array<object>, duplicates:number, unreadable:number}} parsed - parseList's result.
 * @param {string} label - What the list is called, as each entry will show it.
 * @param {string} today - YYYY-MM-DD.
 * @returns {{added:number, merged:number, duplicates:number, unreadable:number}} What happened.
 */
function importEntries(db, parsed, label, today) {
  ensureColumns(db);
  const existing = db.prepare('SELECT * FROM recruiter_firms').all();
  const byKey = new Map(existing.map((row) => [sources.entryKey(rowEntry(row)), row]));
  const fields = ['firm', 'contact_name', 'contact_role', 'contact_link', 'website', 'notes', 'contact_email', 'contact_phone'];
  const insert = db.prepare(`INSERT INTO recruiter_firms (${fields.join(',')}, status, source, source_label, source_date, kind,
    sort_order, updated_at) VALUES (${fields.map(() => '?').join(',')}, 'To contact', 'import', ?, ?, ?,
    (SELECT COALESCE(MAX(sort_order),0)+1 FROM recruiter_firms), datetime('now'))`);
  let added = 0, merged = 0;
  // One transaction, so a list goes in whole or not at all (BEGIN as lib/career-manual-submission.js writes it).
  db.prepare('BEGIN IMMEDIATE').run();
  try {
    for (const entry of parsed.entries) {
      const row = byKey.get(sources.entryKey(entry));
      if (row) { merged += mergeInto(db, row, entry, fields); continue; }
      insert.run(...fields.map((field) => entry[field] || null), label, today, sources.isAgency(entry.firm) ? 'agency' : null);
      byKey.set(sources.entryKey(entry), { ...entry });
      added++;
    }
    db.prepare('COMMIT').run();
  } catch (error) {
    db.prepare('ROLLBACK').run();
    throw error;
  }
  return { added, merged, duplicates: parsed.duplicates, unreadable: parsed.unreadable };
}

/** @description A stored row as an import entry, reading an e-mail kept in its contact link. */
function rowEntry(row) {
  const email = row.contact_email || (String(row.contact_link || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/) || [])[0];
  return { firm: row.firm, contact_name: row.contact_name, contact_email: email ? email.toLowerCase() : '' };
}

/**
 * @description Before an entry kept without a source is written again, pin the list it came from ("June list"), which is
 * read from the date it was last saved and would otherwise move to the month of this write.
 * @param {object} db - The person's writable store, with this release's columns.
 * @param {number} id - The entry.
 * @returns {void}
 */
function keepOrigin(db, id) {
  const row = db.prepare('SELECT * FROM recruiter_firms WHERE id=?').get(id);
  if (row && !row.source && !row.source_label) db.prepare('UPDATE recruiter_firms SET source_label=? WHERE id=?').run(sources.sourceLabel(row), id);
}

/** @description Fill the fields a stored row lacks; returns 1 when it changed. */
function mergeInto(db, row, entry, fields) {
  const missing = fields.filter((field) => entry[field] && !row[field]);
  if (!missing.length) return 0;
  keepOrigin(db, row.id);
  db.prepare(`UPDATE recruiter_firms SET ${missing.map((field) => `${field}=?`).join(', ')}, updated_at=datetime('now') WHERE id=?`)
    .run(...missing.map((field) => entry[field]), row.id);
  for (const field of missing) row[field] = entry[field];
  return 1;
}

/**
 * @description The person's own jobs at each firm, by firm key: saved, in preparation or applied.
 * @param {object} db - The person's read handle with the corpus attached.
 * @returns {Map<string, Array<{id:number, title:string, status:string}>>} Jobs by firm key.
 */
function ownJobsByFirm(db) {
  const activeOrApplied = `(s.status IN ('applied','interview','offer','rejected') OR (s.applied_at IS NOT NULL AND s.applied_at <> '') OR (p.active = 1 AND ${jobAge.sqlWithinActiveAge('p')}))`;
  const rows = db.prepare(`SELECT s.posting_id AS id, s.status, p.title, c.name AS company FROM user_signals s
    JOIN corpus.postings_corpus p ON p.id = s.posting_id JOIN corpus.companies c ON c.id = p.company_id
    WHERE s.status IN (${OWN_JOB_STATUSES.map(() => '?').join(',')}) AND ${activeOrApplied} ORDER BY s.posting_id DESC LIMIT 5000`).all(...OWN_JOB_STATUSES);
  const byFirm = new Map();
  for (const row of rows) {
    const key = sources.firmKey(row.company);
    if (!byFirm.has(key)) byFirm.set(key, []);
    if (byFirm.get(key).length < 5) byFirm.get(key).push({ id: row.id, title: row.title, status: row.status });
  }
  return byFirm;
}

/**
 * @description The employers of the person's own kept jobs, newest first, inside their area when one is saved; staffing
 * agencies left out (they are searched as agencies).
 * @param {object} db - The person's read handle with the corpus attached.
 * @param {string|null} areaSql - The person's area as a predicate on alias p, or null.
 * @param {number} limit - How many.
 * @returns {string[]} Employer names as the job list writes them.
 */
function ownEmployers(db, areaSql, limit) {
  const activeOrApplied = `(s.status IN ('applied','interview','offer','rejected') OR (s.applied_at IS NOT NULL AND s.applied_at <> '') OR (p.active = 1 AND ${jobAge.sqlWithinActiveAge('p')}))`;
  return db.prepare(`SELECT c.name AS company, MAX(s.posting_id) AS latest FROM user_signals s
    JOIN corpus.postings_corpus p ON p.id = s.posting_id JOIN corpus.companies c ON c.id = p.company_id
    WHERE s.status IN (${OWN_JOB_STATUSES.map(() => '?').join(',')}) AND ${activeOrApplied}${areaSql ? ` AND (${areaSql})` : ''}
    GROUP BY c.name ORDER BY latest DESC LIMIT 40`).all(...OWN_JOB_STATUSES)
    .map((row) => row.company).filter((name) => name && !sources.isAgency(name)).slice(0, limit);
}

/**
 * @description Put new recruiters in the list, as To contact, checking current identities under the write lock so
 * overlapping searches leave existing contacts untouched. Each new entry names the search it came from.
 * @param {object} db - The person's writable store, with this release's columns.
 * @param {Array<object>} found - career-recruiter-find.js find()'s people, each with an optional intro note.
 * @param {string} today - YYYY-MM-DD.
 * @returns {number[]} The new entries' ids.
 */
function addFound(db, found, today) {
  const insert = db.prepare(`INSERT INTO recruiter_firms (firm, contact_name, contact_role, contact_link, contact_email, area, kind, bucket,
    status, source, source_label, source_url, source_date, notes, intro_note, intro_at, sort_order, updated_at)
    VALUES (?,?,?,?,?,?,?,?, 'To contact', 'web-search', ?, ?, ?, ?, ?, CASE WHEN ? IS NULL THEN NULL ELSE datetime('now') END,
    (SELECT COALESCE(MAX(sort_order),0)+1 FROM recruiter_firms), datetime('now'))`);
  const ids = [];
  db.prepare('BEGIN IMMEDIATE').run();
  try {
    const current = db.prepare('SELECT firm, contact_name, contact_email, contact_link FROM recruiter_firms').all();
    const seen = new Set(current.flatMap(finder.identityKeys));
    for (const who of found) {
      const keys = finder.identityKeys(who);
      if (keys.some((key) => seen.has(key))) continue;
      const agency = sources.isAgency(who.firm);
      ids.push(Number(insert.run(who.firm, who.contact_name, who.contact_role || null, who.contact_link || null, who.contact_email || null,
        who.area || null, agency ? 'agency' : 'in-house', agency ? 'Agency' : 'In-house', `Found ${today}`, who.found_url || null, today,
        `Found by a web search: ${who.why}`, who.intro_note || null, who.intro_note || null).lastInsertRowid));
      keys.forEach((key) => seen.add(key));
    }
    db.prepare('COMMIT').run();
  } catch (error) {
    db.prepare('ROLLBACK').run();
    throw error;
  }
  return ids;
}

module.exports = { NEW_COLUMNS, ownEmployers, addFound, FOLLOW_UP_DAYS, NEW_DAYS, ensureColumns, keepOrigin, agencies, importEntries, ownJobsByFirm };
