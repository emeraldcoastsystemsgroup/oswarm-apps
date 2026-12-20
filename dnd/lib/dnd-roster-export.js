/**
 * -----------------------------------------------------------------------------
 * @module dnd-roster-export
 */

'use strict';

const FORMULA_LEAD = /^[=+\-@\t\r]/;
const ALLOWED_KEYS = new Set(['class', 'q']);

/** @description Escape one CSV cell per RFC 4180 and neutralize spreadsheet formula prefixes. */
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** @description Parse and validate query parameters for GET /characters/export.{csv,json}. */
function parseRosterExportQuery(searchParams) {
  const entries = searchParams && typeof searchParams.entries === 'function'
    ? [...searchParams.entries()]
    : Object.entries(searchParams || {});
  const seen = new Map();
  for (const [key, rawValue] of entries) {
    if (!ALLOWED_KEYS.has(key)) {
      return { ok: false, code: 'INVALID_EXPORT_QUERY', error: `Unsupported query parameter: ${key}` };
    }
    if (seen.has(key) || Array.isArray(rawValue)) {
      return { ok: false, code: 'INVALID_EXPORT_QUERY', error: `Query ${key} must be a single value.` };
    }
    seen.set(key, String(rawValue || '').trim());
  }
  const className = seen.get('class') || '';
  const q = seen.get('q') || '';
  if (className.length > 60) {
    return { ok: false, code: 'INVALID_EXPORT_QUERY', error: 'Class filter must be 60 characters or fewer.' };
  }
  if (q.length > 120) {
    return { ok: false, code: 'INVALID_EXPORT_QUERY', error: 'Search filter must be 120 characters or fewer.' };
  }
  return { ok: true, className, q };
}

/** @description Normalize one saved character row into a flat allowlisted view with zero owner identifiers. */
function projectCharacterRow(row) {
  const sheet = (row && row.sheet) || {};
  const abilities = sheet.abilities || {};
  const actions = Array.isArray(sheet.actions) ? sheet.actions.map((a) => String(a && a.name || '')).filter(Boolean) : [];
  return {
    characterId: String(row && row.character_id || ''),
    name: String(sheet.name || row && row.name || 'Unnamed Hero'),
    race: String(sheet.race || ''),
    className: String(sheet.class || ''),
    level: Number(sheet.level || row && row.level || 1) || 1,
    xp: Number(row && row.xp || 0) || 0,
    ac: Number(sheet.ac || 10) || 10,
    maxHp: Number(sheet.maxHp || 1) || 1,
    speed: Number(sheet.speed || 30) || 30,
    abilities: {
      str: Number(abilities.str || 10) || 10,
      dex: Number(abilities.dex || 10) || 10,
      con: Number(abilities.con || 10) || 10,
      int: Number(abilities.int || 10) || 10,
      wis: Number(abilities.wis || 10) || 10,
      cha: Number(abilities.cha || 10) || 10,
    },
    actions,
    updatedAt: row && row.updated_at ? String(row.updated_at) : null,
  };
}

/** @description Filter saved character rows case-insensitively by class and search text. */
function filterSavedCharacters(rows, filter) {
  const clsNeedle = String(filter && filter.className || '').trim().toLowerCase();
  const qNeedle = String(filter && filter.q || '').trim().toLowerCase();
  return (rows || []).filter((row) => {
    const view = projectCharacterRow(row);
    if (clsNeedle && view.className.toLowerCase() !== clsNeedle) return false;
    if (!qNeedle) return true;
    const hay = [view.name, view.race, view.className, view.actions.join(' ')].join(' ').toLowerCase();
    return hay.includes(qNeedle);
  });
}

/** @description Format saved characters as formula-safe RFC 4180 CSV with clean numeric columns. */
function rosterToCsv(rows) {
  const header = 'Name,Race,Class,Level,XP,AC,Max HP,Speed,STR,DEX,CON,INT,WIS,CHA,Actions,Updated At';
  const lines = [header];
  for (const row of rows || []) {
    const c = projectCharacterRow(row);
    lines.push([
      csvCell(c.name),
      csvCell(c.race),
      csvCell(c.className),
      String(c.level),
      String(c.xp),
      String(c.ac),
      String(c.maxHp),
      String(c.speed),
      String(c.abilities.str),
      String(c.abilities.dex),
      String(c.abilities.con),
      String(c.abilities.int),
      String(c.abilities.wis),
      String(c.abilities.cha),
      csvCell(c.actions.join('; ')),
      csvCell(c.updatedAt || ''),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Build an allowlisted, owner-secret-free JSON roster export. */
function buildRosterJsonExport(rows, filter, exportedAt) {
  const characters = (rows || []).map(projectCharacterRow);
  const classes = [...new Set(characters.map((c) => c.className).filter(Boolean))].sort();
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    filter: {
      class: (filter && filter.className) || null,
      q: (filter && filter.q) || null,
    },
    summary: {
      characterCount: characters.length,
      classes,
    },
    characters,
  };
}

module.exports = {
  csvCell,
  parseRosterExportQuery,
  projectCharacterRow,
  filterSavedCharacters,
  rosterToCsv,
  buildRosterJsonExport,
};
