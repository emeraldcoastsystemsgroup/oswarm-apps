/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.33, CAR-6 part 3 (the owner, 2026-12-01: "Any comms with the recruiter over email would be referenced and summarized and maybe linked ... comms over LinkedIn or email would be linked"): the messages the mail check kept (recruiter-leads.json), linked to the entry they belong to when it is read: by the recruiter's own e-mail address, or by their full name for a LinkedIn message or notice (two words at least, compared without accents or case). Each comes with a two-line summary made by rule from its own words: when, what kind and its subject; then its first sentences without the greeting, at most 160 characters. Reads only; nothing is sent and nothing is opened.
 */
'use strict';

/** How many messages an entry shows, newest first, and how long a summary's second line may be. */
const SHOWN = 5;
const LINE = 160;
const GREETING = /^(?:hi|hello|hey|dear|good (?:morning|afternoon|evening))\b[^,.!\n]{0,40}[,.!]\s*/i;

/** @description Words as names are compared: plain ASCII, lower case, single-spaced. */
function nameKey(name) {
  return String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z' -]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** @description The e-mail address an entry keeps, also one kept as a mailto link; '' when none. */
function emailOf(row) {
  const own = String(row?.contact_email || (String(row?.contact_link || '').match(/^mailto:([^?\s]+)/i) || [])[1] || '');
  return own.trim().toLowerCase();
}

/**
 * @description Whether a kept message is this entry's: from its own e-mail address, or naming it in full.
 * @param {object} row - A recruiter_firms row.
 * @param {object} lead - A kept message.
 * @returns {boolean} Whether to link it.
 */
function belongs(row, lead) {
  const email = emailOf(row);
  if (email && String(lead?.email || '').toLowerCase() === email) return true;
  const name = nameKey(row?.contact_name);
  return name.includes(' ') && nameKey(lead?.name) === name;
}

/**
 * @description A message in two lines, by rule from its own words.
 * @param {object} lead - A kept message.
 * @returns {[string, string]} When, kind and subject; then its first sentences without the greeting.
 */
function summaryOf(lead) {
  const when = String(lead?.date || '').slice(0, 10);
  const first = [when, lead?.label || 'E-mail', lead?.subject ? String(lead.subject) : ''].filter(Boolean).join(' · ');
  const words = String(lead?.preview || '').replace(/\s+/g, ' ').trim().replace(GREETING, '');
  const sentences = words.match(/[^.!?]+[.!?]+/g) || (words ? [words] : []);
  let second = '';
  for (const sentence of sentences) {
    const next = (second + ' ' + sentence.trim()).trim();
    if (next.length > LINE) break;
    second = next;
  }
  if (!second && words) second = words.slice(0, LINE - 3).replace(/\s+\S*$/, '') + '...';
  return [first, second];
}

/**
 * @description The messages linked to one entry, newest first, each with its two lines and where to open it.
 * @param {object} row - A recruiter_firms row.
 * @param {Array<object>} leads - Every message the mail check kept.
 * @returns {Array<{id:string, date:string, kind:string, label:string, summary:[string,string], link:string|null}>} At most SHOWN.
 */
function messagesFor(row, leads) {
  return (leads || []).filter((lead) => lead?.state !== 'dismissed' && belongs(row, lead))
    .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, SHOWN)
    .map((lead) => ({ id: String(lead.id), date: String(lead.date), kind: lead.kind || 'message', label: lead.label || 'E-mail',
      summary: summaryOf(lead), link: lead.link || null }));
}

module.exports = { SHOWN, LINE, nameKey, emailOf, belongs, summaryOf, messagesFor };
