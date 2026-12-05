/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.81.1: deterministic on-the-fly RTF parse résumé builder in Node from application.json (no LLM call, no subprocess) so already-prepared packets without Resume_Parse.rtf immediately supply valid {\rtf1...} bytes for Autofill with Resume.
 */
'use strict';

const FILE_NAME = 'Resume_Parse.rtf';
const SECTIONS = ['Contact Information', 'Summary', 'Experience', 'Education', 'Certifications', 'Skills'];
const RTF_HEADER = '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Arial;}}\\viewkind4\\uc1\\pard\\f0\\fs22';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const CURRENT = /\b(present|current|now|today)\b/i;
const DEGREE = /^(master of business administration|(?:bachelor|master|doctor|associate) of (?:applied science|fine arts|science|arts|engineering|education|laws|philosophy)|(?:bachelor|master|associate)'?s(?: degree)?|mba|ph\.?\s?d\.?|b\.?\s?sc\.?|m\.?\s?sc\.?|b\.?\s?eng\.?|m\.?\s?eng\.?|b\.?\s?s\.?|b\.?\s?a\.?|m\.?\s?s\.?|m\.?\s?a\.?|bba|j\.?\s?d\.?)(?=[\s,]|$)/i;
const SCHOOL = /universit|college|institut|school|academy|polytechnic/i;

/** @description Normalize one line of text, stripping control characters and tabs to single spaces. */
const text = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
/** @description Normalize anchor text for recorded-role matching (mirrors role_hierarchy.anchor). */
const anchor = (value) => text(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** @description Clean candidate name, stripping trailing credential suffixes (e.g. ", MBA"). */
function cleanCandidateName(raw) {
  const cleaned = text(raw).replace(/(?:,\s*(?:mba|ph\.?\s?d\.?|m\.?\s?s\.?|b\.?\s?s\.?|cpa|pmp|cissp|pe))+$/i, '').trim();
  return cleaned || 'Candidate';
}

/** @description Escape text for RTF: \\, {, }, and signed 16-bit \uN? for non-ASCII UTF-16 code units. */
function rtfEscape(value) {
  const clean = text(value);
  let out = '';
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i], code = clean.charCodeAt(i);
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch;
    else if (code < 128) out += ch;
    else out += `\\u${code >= 32768 ? code - 65536 : code}?`;
  }
  return out;
}

/** @description Format one date as MM/YYYY, YYYY, Present, or ''. */
function parseDate(value) {
  const src = text(value);
  if (!src) return '';
  if (CURRENT.test(src)) return 'Present';
  const ymd = /\b((?:19|20)\d{2})[-/.](\d{1,2})\b/.exec(src);
  if (ymd && Number(ymd[2]) >= 1 && Number(ymd[2]) <= 12) return `${String(Number(ymd[2])).padStart(2, '0')}/${ymd[1]}`;
  const mdy = /\b(\d{1,2})[-/.]((?:19|20)\d{2})\b/.exec(src);
  if (mdy && Number(mdy[1]) >= 1 && Number(mdy[1]) <= 12) return `${String(Number(mdy[1])).padStart(2, '0')}/${mdy[2]}`;
  const named = /\b([A-Za-z]{3,9})\.?,?\s+((?:19|20)\d{2})\b/.exec(src);
  const idx = named ? MONTHS.indexOf(named[1].slice(0, 3).toLowerCase()) : -1;
  if (idx >= 0) return `${String(idx + 1).padStart(2, '0')}/${named[2]}`;
  const years = src.match(/\b(?:19|20)\d{2}\b/g) || [];
  return years.length === 1 ? years[0] : '';
}

/** @description Parse a résumé span into [start, end]. */
function spanDates(span) {
  const src = text(span);
  const yrs = /^((?:19|20)\d{2})\s*[-–—]\s*((?:19|20)\d{2})$/.exec(src);
  if (yrs) return [yrs[1], yrs[2]];
  const parts = src.split(/\s+(?:to|through|until|-)\s+|\s*[–—]\s*/i);
  const start = parseDate(parts[0]);
  return parts.length <= 1 ? [start, start] : [start, parseDate(parts[1])];
}

function isCurrentRole(role) {
  if (!role || typeof role !== 'object') return false;
  if (role.end === null || role.end === undefined || text(role.end) === '') return Boolean(text(role.start));
  return CURRENT.test(text(role.end));
}

function recordedRole(item, roles) {
  const titleKey = anchor(item.title), orgKey = anchor(item.org || item.employer);
  const found = roles.filter((role) => role && typeof role === 'object'
    && anchor(role.title) === titleKey && anchor(role.org) === orgKey);
  return found.length === 1 ? found[0] : null;
}

function roleLines(item, parent, roles) {
  const rec = recordedRole(item, roles);
  const [start, end] = rec
    ? [parseDate(rec.start), isCurrentRole(rec) ? 'Present' : parseDate(rec.end)]
    : spanDates(item.span || item.dates);
  const location = rec ? text(rec.location) : text(item.location);
  const lines = [['Job Title', text(item.title)], ['Company', text(item.org || item.employer)]];
  if (parent) lines.push(['Through', text(parent.org || parent.employer)]);
  lines.push(['Location', location], ['Start Date', start], ['End Date', end]);
  return lines.filter(([, val]) => Boolean(val));
}

function experienceItems(resume) {
  const base = (Array.isArray(resume?.experience) ? resume.experience : []).filter((x) => x && typeof x === 'object');
  const extras = ['additional_experience', 'open_source'].flatMap((key) =>
    (Array.isArray(resume?.[key]) ? resume[key] : []).filter((x) => x && typeof x === 'object'));
  const all = [...base, ...extras];
  const byId = new Map(all.filter((x) => x.id && !x.parent_role_id).map((x) => [x.id, x]));
  const seen = new Set(), out = [];
  let root = null;
  for (const item of all) {
    if (!item.parent_role_id) root = item;
    const key = [anchor(item.title), anchor(item.org || item.employer), anchor(item.span)].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([item, item.parent_role_id ? (byId.get(item.parent_role_id) || root) : null]);
  }
  return out;
}

function schoolLines(entry) {
  if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
    const pairs = [['School', text(entry.school || entry.institution)], ['Degree', text(entry.degree)],
      ['Field of Study', text(entry.field || entry.major)], ['Start Date', parseDate(entry.start ?? entry.from)],
      ['End Date', parseDate(entry.end ?? entry.to ?? entry.year)]].filter(([, v]) => Boolean(v));
    return pairs.some(([k]) => k === 'School' || k === 'Degree') ? pairs : text(entry.details);
  }
  const stmt = text(entry);
  if (!stmt) return '';
  const years = stmt.match(/\b(?:19|20)\d{2}\b/g) || [];
  const parts = stmt.split(/\s+\|\s+|\s+[—–]\s+|,\s+/).map(text).filter((p) => p && !/^\D{0,3}(?:19|20)\d{2}/.test(p));
  const degPart = parts.find((p) => DEGREE.test(p)) || '', found = DEGREE.exec(degPart);
  const rest = found ? degPart.slice(found[0].length).replace(/^\s*(?:in|of)\s+/i, '').replace(/^[ ,]+|[ ,]+$/g, '') : '';
  const after = degPart && parts.indexOf(degPart) + 1 < parts.length ? parts[parts.indexOf(degPart) + 1] : '';
  const field = rest || (after && !SCHOOL.test(after) && !DEGREE.test(after) ? after : '');
  const pairs = [['School', parts.find((p) => SCHOOL.test(p) && p !== degPart) || ''], ['Degree', found ? found[0] : ''],
    ['Field of Study', field], ['Start Date', years.length > 1 ? years[0] : ''],
    ['End Date', years.length ? years[years.length - 1] : '']].filter(([, v]) => Boolean(v));
  return pairs.some(([k]) => k === 'School' || k === 'Degree') ? pairs : stmt;
}

function addressLine(contact) {
  const held = contact?.application_contact && typeof contact.application_contact === 'object' ? contact.application_contact : {};
  const state = text(held.state_abbrev || held.state);
  const stateZip = [state, text(held.postal_code || held.zip)].filter(Boolean).join(' ');
  return [text(held.address1), text(held.address2), text(held.city), stateZip, text(held.country)].filter(Boolean).join(', ')
    || text(contact?.location);
}

function contactLines(contact, resume) {
  const name = cleanCandidateName(contact?.name);
  return [['Name', name === 'Candidate' ? '' : name], ['Email', text(contact?.email)], ['Phone', text(contact?.phone)],
    ['Address', addressLine(contact)], ['LinkedIn', text(contact?.linkedin)], ['Citizenship', text(contact?.citizenship)],
    ['Clearance', text(resume?.clearance || contact?.clearance)]].filter(([, v]) => Boolean(v));
}

function skillLines(resume) {
  const lines = [], plain = [];
  const comp = (Array.isArray(resume?.competencies) ? resume.competencies : []).map(text).filter(Boolean);
  if (comp.length) lines.push('Core Competencies: ' + comp.join(', '));
  for (const raw of (Array.isArray(resume?.skills) ? resume.skills : [])) {
    const skill = text(raw), idx = skill.indexOf(':');
    const label = idx > 0 ? skill.slice(0, idx).trim() : '', items = idx > 0 ? skill.slice(idx + 1).trim() : '';
    if (items && label.length > 0 && label.length <= 52) lines.push(`${label}: ${items}`);
    else if (skill) plain.push(skill);
  }
  if (plain.length) lines.push('Technical Skills: ' + plain.join(', '));
  return lines;
}

const rtfTitle = (val) => `\\pard\\sa120{\\b\\fs32 ${rtfEscape(val)}}\\par`;
const rtfHeading = (val) => `\\pard\\sb200\\sa80{\\b\\fs24 ${rtfEscape(val)}}\\par`;
const rtfLabelled = (label, val) => `\\pard\\sa40{\\b ${rtfEscape(label)}:} ${rtfEscape(val)}\\par`;
const rtfPara = (val) => `\\pard\\sa40 ${rtfEscape(val)}\\par`;
const rtfBullet = (val) => `\\pard\\li360\\fi-180\\sa40 \\u8226? ${rtfEscape(val)}\\par`;

function sectionBlocks(contact, resume, roles) {
  const experience = [];
  for (const [item, parent] of experienceItems(resume)) {
    for (const [label, value] of roleLines(item, parent, roles)) experience.push(rtfLabelled(label, value));
    for (const bullet of (Array.isArray(item.bullets) ? item.bullets : [])) if (text(bullet)) experience.push(rtfBullet(bullet));
  }
  const education = [];
  for (const entry of (Array.isArray(resume?.education) ? resume.education : [])) {
    const school = schoolLines(entry);
    if (Array.isArray(school)) for (const [k, v] of school) education.push(rtfLabelled(k, v));
    else if (school) education.push(rtfPara(school));
  }
  return [
    contactLines(contact, resume).map(([k, v]) => rtfLabelled(k, v)),
    [resume?.headline, resume?.summary].filter((x) => text(x)).map(rtfPara),
    experience,
    education,
    (Array.isArray(resume?.certifications) ? resume.certifications : []).filter((x) => text(x)).map(rtfPara),
    skillLines(resume).map(rtfPara),
  ];
}

/** @description Render a parse résumé to deterministic ASCII-safe RTF bytes starting with {\rtf1. */
function render({ contact = {}, resume = {}, roles = [] } = {}) {
  const roleList = Array.isArray(roles) ? roles.filter((r) => r && typeof r === 'object') : [];
  const name = cleanCandidateName(contact?.name), lines = [RTF_HEADER];
  if (name !== 'Candidate') lines.push(rtfTitle(name));
  const blocks = sectionBlocks(contact || {}, resume || {}, roleList);
  for (let i = 0; i < SECTIONS.length; i += 1) {
    if (blocks[i].length) lines.push(rtfHeading(SECTIONS[i]), ...blocks[i]);
  }
  lines.push('}');
  return Buffer.from(lines.join('\n') + '\n', 'ascii');
}

/** @description Synthesize deterministic Resume_Parse.rtf bytes from an application.json record and optional careerDb. */
function fromPacket(record, careerDb = {}) {
  const snap = record?.profile_snapshot && typeof record.profile_snapshot === 'object' ? record.profile_snapshot : {};
  const contact = snap.profile && typeof snap.profile === 'object' ? snap.profile : (careerDb?.profile || {});
  const roles = Array.isArray(snap.roles) && snap.roles.length ? snap.roles : (Array.isArray(careerDb?.roles) ? careerDb.roles : []);
  const resume = record?.generated?.resume && typeof record.generated.resume === 'object' ? record.generated.resume : {};
  return render({ contact, resume, roles });
}

module.exports = { FILE_NAME, SECTIONS, rtfEscape, parseDate, spanDates, render, fromPacket };
