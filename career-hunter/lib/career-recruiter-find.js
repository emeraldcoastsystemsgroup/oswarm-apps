/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.32, CAR-6 part 2 (the owner, 2026-12-01: "searching for recruiters based on skill set and industry and résumé ... You could find recruiters now button or have it flagged to find them in batch"): recruiters found through the kernel's web search (ctx.web.search), from the person's own record and area only: their latest titles and skills, the industries the record names, the employers near them where they keep a job (in-house recruiters) and the staffing agencies in the job list. A result becomes an entry only when its own title names a person in a recruiting role: a LinkedIn profile address that a search result names is kept as the profile link for the person to open, and the LinkedIn page itself is never opened or read; a page on another site may be read once (ctx.web.read) for an e-mail address that carries the person's own name. At most 4 searches and 20 new entries a run, within 40 seconds; nobody already in the list is added again.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Review 1310: never read a LinkedIn search result, whatever its
 * path or subdomain; the profile-link recognizer alone did not cover mobile, language, public or post URLs.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Share the finder's normalized identities with transactional insertion,
 * so a person saved while a search waits is not added twice when the search completes.
 */
'use strict';
const sources = require('./career-recruiter-sources');
const intro = require('./career-recruiter-intro');
const outreach = require('./career-recruiter-outreach');

/** The most searches, page reads and new entries one run makes, and how long it may take. */
const LIMITS = Object.freeze({ searches: 4, reads: 4, entries: 20, ms: 40000 });
/** Words in a person's role that say they recruit. */
const RECRUITING = /\b(recruit\w*|talent acquisition|talent partner|sourcer|sourcing|staffing|headhunter)\b/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const STATES = { AL: 'Alabama', FL: 'Florida', GA: 'Georgia', MS: 'Mississippi', TX: 'Texas', VA: 'Virginia', MD: 'Maryland',
  CO: 'Colorado', CA: 'California', NC: 'North Carolina', SC: 'South Carolina', TN: 'Tennessee', LA: 'Louisiana', DC: 'District of Columbia' };

const list = (value) => (Array.isArray(value) ? value : []);
const clean = (value) => intro.ascii(value).replace(/["]/g, '').slice(0, 80);

/** @description The skills the record names first: the latest role's, then its skill groups', distinct. */
function skillsOf(careerDb) {
  const role = list(careerDb?.roles)[0] || {};
  const groups = Array.isArray(careerDb?.skills) ? careerDb.skills
    : Object.values(careerDb?.skills && typeof careerDb.skills === 'object' ? careerDb.skills : {}).flatMap((group) => list(group?.items || group));
  return [...new Set([...list(role.skills), ...groups].map(clean).filter((skill) => skill && skill.length <= 40))];
}

/**
 * @description The searches one run makes, from the person's record and area only, most telling first: recruiters for
 * their latest skills near them, recruiters inside the employers near them where they keep a job, recruiters at the
 * staffing agencies in the job list, recruiters for their latest title.
 * @param {{careerDb:object, area:object|null, employers:string[], agencies:string[]}} input - What the run may use.
 * @returns {Array<{query:string, why:string}>} At most LIMITS.searches searches.
 */
function searchesOf({ careerDb, area, employers, agencies }) {
  const near = area ? intro.ascii(area.near) : '';
  const [city, code] = near.split(',').map((part) => part.trim());
  const place = STATES[code] || code || city || '';
  const where = place ? ` "${place}"` : '';
  const skills = skillsOf(careerDb);
  const titles = [...new Set(list(careerDb?.roles).map((role) => clean(role?.title)).filter(Boolean))];
  const industries = list(careerDb?.industries || careerDb?.profile?.industries).map(clean).filter(Boolean);
  const out = [];
  for (const skill of skills.slice(0, 2)) out.push({ query: `site:linkedin.com/in recruiter "${skill}"${where}`, why: `recruiters for ${skill}${place ? ' in ' + place : ''}` });
  for (const firm of list(employers).map(clean).filter(Boolean).slice(0, 2)) {
    out.push({ query: `site:linkedin.com/in "talent acquisition" OR recruiter "${firm}"${city ? ` "${city}"` : ''}`, why: `in-house recruiters at ${firm}` });
  }
  for (const firm of list(agencies).map(clean).filter(Boolean).slice(0, 1)) out.push({ query: `site:linkedin.com/in recruiter "${firm}"${where}`, why: `recruiters at ${firm}` });
  if (industries[0]) out.push({ query: `site:linkedin.com/in recruiter "${industries[0]}"${where}`, why: `recruiters for ${industries[0]}` });
  if (titles[0]) out.push({ query: `site:linkedin.com/in recruiter "${titles[0]}"${where}`, why: `recruiters for ${titles[0]} roles` });
  return out.slice(0, LIMITS.searches);
}

/** @description A LinkedIn profile address in its plain form, or '' for any other address. */
function profileLink(url) {
  const match = /^https?:\/\/([a-z]{2,3}\.)?(www\.)?linkedin\.com\/in\/([A-Za-z0-9_%-]{2,100})\/?(?:[?#].*)?$/i.exec(String(url || ''));
  return match ? `https://www.linkedin.com/in/${match[3]}` : '';
}

/** @description A place a result's snippet names ("Location: Pensacola", "Pensacola, Florida, United States"), or ''. */
function cityOf(snippet) {
  const text = intro.ascii(String(snippet || '').replace(/[\u00b7\u2022]/g, '|'));
  const named = /Location:\s*([A-Za-z .'-]{2,40}?)(?:\s*[·|.;]|$)/.exec(text);
  if (named) return named[1].trim();
  const place = /\b([A-Z][a-z]+(?: [A-Z][a-z]+){0,2}, (?:[A-Z][a-z]+(?: [A-Z][a-z]+)?|[A-Z]{2}))(?:, United States)?\b/.exec(text);
  return place ? place[1] : '';
}

/**
 * @description The person a search result names, when its title says who they are and that they recruit:
 * "Jane Doe - Technical Recruiter - Northwind Staffing | LinkedIn". Nothing is read beyond the result itself.
 * @param {{title:string, url:string, snippet:string}} result - One search result.
 * @returns {{contact_name:string, contact_role:string, firm:string, area:string, contact_link:string, found_url:string}|null} The person.
 */
function personOf(result) {
  const title = intro.ascii(result?.title).replace(/\s*[|]\s*LinkedIn.*$/i, '');
  const parts = title.split(/\s+[-|]\s+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const [name, role, firm] = parts;
  if (!/^[A-Z][A-Za-z'.-]+(?: [A-Z][A-Za-z'.-]+){1,3}$/.test(name) || RECRUITING.test(name)) return null;
  const recruits = RECRUITING.test(role || '');
  const roleFirm = /^(.*?)\s+(?:at|@)\s+(.+)$/.exec(role || '');
  const who = { contact_name: name, contact_role: roleFirm ? roleFirm[1] : role, firm: firm || (roleFirm ? roleFirm[2] : ''),
    area: cityOf(result?.snippet), contact_link: profileLink(result?.url), found_url: String(result?.url || '').slice(0, 500) };
  if (!recruits || !who.firm || /^(recruit\w*|staffing|talent acquisition)$/i.test(who.firm)) return null;
  return who;
}

/** @description An e-mail address on a page that carries the person's own first or last name, or ''. */
function emailOn(text, name) {
  const parts = intro.ascii(name).toLowerCase().split(' ').filter((part) => part.length >= 3);
  return (String(text || '').match(EMAIL) || []).map((email) => email.toLowerCase())
    .find((email) => parts.some((part) => email.split('@')[0].includes(part))) || '';
}

/** @description The same person by firm and e-mail, firm and name, or profile link, for search and insertion. */
function identityKeys(who) {
  return [sources.entryKey(who), `${sources.firmKey(who.firm)}|name:${sources.firmKey(who.contact_name)}`,
    String(who.contact_link || '').toLowerCase()].filter((key) => key && !key.endsWith('|name:'));
}

/**
 * @description One run: the searches in order within the run's limits, each result read as a person, the people already
 * in the list (by profile link, or firm and name) and repeats left out, and a non-LinkedIn page read once for an e-mail.
 * @param {{search:Function, read:Function|null}} web - ctx.web.
 * @param {Array<{query:string, why:string}>} searches - searchesOf().
 * @param {Array<object>} existing - The person's entries.
 * @param {number} started - Milliseconds the run started.
 * @param {Function} now - () => milliseconds.
 * @returns {Promise<{found:Array<object>, searched:number, failed:number}>} The new people and what was done.
 */
async function find(web, searches, existing, started, now) {
  const seen = new Set(existing.flatMap(identityKeys));
  const found = [];
  let searched = 0, failed = 0, reads = 0;
  for (const search of searches) {
    if (found.length >= LIMITS.entries || searched + failed >= LIMITS.searches || now() - started > LIMITS.ms) break;
    let answer;
    try { answer = await web.search(search.query, 10); searched++; } catch { failed++; continue; }
    for (const result of list(answer?.results)) {
      const who = personOf(result);
      if (!who) continue;
      const keys = identityKeys(who);
      if (keys.some((key) => seen.has(key))) continue;
      keys.forEach((key) => seen.add(key));
      if (!who.contact_link && !outreach.isLinkedIn(who.found_url) && web.read && reads < LIMITS.reads && now() - started <= LIMITS.ms) {
        reads++;
        try { who.contact_email = emailOn((await web.read({ url: who.found_url, maxChars: 20000 }))?.content, who.contact_name); } catch { /* no e-mail */ }
      }
      found.push({ ...who, why: search.why, query: search.query });
      if (found.length >= LIMITS.entries) break;
    }
  }
  return { found, searched, failed };
}

module.exports = { LIMITS, RECRUITING, skillsOf, searchesOf, profileLink, cityOf, personOf, emailOn, identityKeys, find };
