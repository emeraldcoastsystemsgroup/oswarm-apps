/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.27, plan 2026-12-01 "Career's mail matching, LinkedIn messages and signing in", sections 4.1 M6 and 4.2 (a) (the owner's decisions: recruiter and agency messages in his mailbox may be read by Career, and it sends nothing; LinkedIn pages are read by no automation). Messages from other places reach the person's Recruiters as leads, from a list of sources, not code per source: LinkedIn's own "new message" and InMail e-mails, kept only when the mail's own authentication says linkedin.com sent it (DKIM and DMARC pass) and it links to a LinkedIn conversation; and a person's own e-mail about a role, an interview or a call that fits none of the person's applications (no no-reply sender, no mailing list, no job board's alert). A lead records who wrote, the subject, the preview the mail carries and where to open it. Nothing replies, marks anything read, opens LinkedIn or creates an application.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.33, CAR-6 part 3 (the owner, 2026-12-01: "Any comms with the recruiter over email would be referenced and summarized and maybe linked"): two more kinds of message are kept, for the recruiters already in the person's list (the check hands them in as `kept`): any mail from a kept recruiter's own address (a third source, `from:` those addresses, whatever its words), and LinkedIn's own notification mails (signed by linkedin.com, as before) whose subject names a kept recruiter in full ("<name> accepted your invitation"), kept with no link of LinkedIn's. Both are filed as `linked`, never as new leads, and show on that recruiter's entry. Sends nothing; no LinkedIn page is opened.
 */
'use strict';

const FILE = 'recruiter-leads.json';
const MAX_LEADS = 300;
const MAX_SEEN = 2000;
const PER_SOURCE = 20;
const DAY = 86400000;
/** Job boards whose own mail is an alert or a newsletter, never a person writing. LinkedIn has its own source. */
const BOARD_DOMAINS = /(?:^|\.)(?:indeed\.com|ziprecruiter\.com|dice\.com|glassdoor\.com|monster\.com|careerbuilder\.com|simplyhired\.com|clearancejobs\.com|wellfound\.com|ladders\.com|hired\.com)$/i;
/** Sender names that are a system, not a person. */
const NOT_A_PERSON = /^(?:no-?reply|do-?not-?reply|notifications?|alerts?|jobs?|careers?|talent-?community|newsletters?|marketing|info|support|hello|team|news|updates|mailer-daemon|postmaster)\b/i;
const ROLE_WORDS = /\b(?:role|roles|position|positions|opportunity|opportunities|opening|openings|requisition|contract|full[- ]time|w-?2|c2c|hiring)\b/i;
const CONTACT_WORDS = /\b(?:interview|call|chat|connect|speak|talk|resume|résumé|background|experience|interested|availability|available|rate)\b/i;
/** The most kept addresses one search names. */
const KEPT_ADDRESSES = 30;
const MESSAGING_LINK = /https:\/\/(?:www\.)?linkedin\.com\/(?:comm\/)?messaging\/thread\/([A-Za-z0-9_=-]{4,200})/;

/** The sources, each a row: its Gmail search and how one of its messages becomes a lead (or not). */
const SOURCES = [
  { id: 'linkedin', label: 'LinkedIn message', query: 'from:linkedin.com', read: linkedInLead },
  { id: 'mail', label: 'E-mail', query: '{role position opportunity opening recruiter} -from:me -category:promotions -category:social -category:forums',
    read: personLead },
];

function header(message, name) {
  const found = (message.payload?.headers || []).find((h) => String(h.name).toLowerCase() === name);
  return String(found?.value || '');
}

/** @description "Name <address>" as its parts, the address lower-cased. */
function sender(message) {
  const from = header(message, 'from');
  const address = (from.match(/<([^>]+)>/)?.[1] || from).trim().toLowerCase();
  const name = from.replace(/<[^>]*>/, '').replace(/^"|"$/g, '').trim();
  return { name: name.replace(/"/g, '').trim(), address, domain: address.split('@')[1] || '' };
}

/**
 * @description Whether the receiving mail server says linkedin.com itself signed and sent this message: DKIM passes for
 * linkedin.com and DMARC passes for a From of linkedin.com. A look-alike sender, or a forward that broke the signature, fails.
 * @param {object} message A Gmail message with its headers.
 * @returns {boolean} True only on both passes.
 */
function fromLinkedIn(message) {
  const results = (message.payload?.headers || []).filter((h) => String(h.name).toLowerCase() === 'authentication-results')
    .map((h) => String(h.value).toLowerCase()).join(';');
  const dkim = /dkim=pass[^;]*header\.(?:d|i)=@?(?:[a-z0-9-]+\.)*linkedin\.com\b/.test(results);
  const dmarc = /dmarc=pass[^;]*header\.from=(?:[a-z0-9-]+\.)*linkedin\.com\b/.test(results);
  return dkim && dmarc && /(?:^|\.)linkedin\.com$/.test(sender(message).domain);
}

/** @description A LinkedIn "new message" or InMail e-mail as a lead, or null. The link keeps only the conversation's path. */
function linkedInLead(message, text, context) {
  if (!fromLinkedIn(message)) return null;
  const thread = text.match(MESSAGING_LINK);
  const subject = header(message, 'subject');
  if (!thread) return noticeLead(subject, context);
  const named = sender(message).name.replace(/\s+via LinkedIn$/i, '').trim();
  const fromSubject = subject.match(/^(?:New message from |)(.+?)(?: sent you a (?:new )?message| just messaged you|:)/i)?.[1];
  const name = (!/^linkedin\b/i.test(named) && named) || (fromSubject || '').trim();
  if (!name) return null;
  return { name: name.slice(0, 120), subject: subject.slice(0, 200), link: `https://www.linkedin.com/messaging/thread/${thread[1]}/` };
}

/** @description Words as names are compared: plain ASCII, lower case, single-spaced. */
function nameKey(name) {
  return String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z' -]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** @description A LinkedIn notification whose subject names a kept recruiter in full, kept with no link of LinkedIn's; else null. */
function noticeLead(subject, context) {
  const words = ` ${nameKey(subject)} `;
  const who = (context?.kept || []).find((kept) => nameKey(kept.name).includes(' ') && words.includes(` ${nameKey(kept.name)} `));
  return who ? { name: who.name.slice(0, 120), subject: subject.slice(0, 200), link: null, kind: 'notice', linked: true } : null;
}

/** @description Any mail from the address of a recruiter already in the list, whatever its words; else null. */
function keptLead(message, text, context) {
  const who = sender(message);
  const kept = (context?.kept || []).find((entry) => entry.email && entry.email === who.address);
  if (!kept || who.address === context.mailbox || context.isApplicationReply(message)) return null;
  return { name: (who.name || kept.name || who.address).slice(0, 120), email: who.address, subject: header(message, 'subject').slice(0, 200),
    link: message.threadId ? `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(message.threadId)}` : null, linked: true };
}

/**
 * @description The sources one check reads: LinkedIn's mail, mail from the kept recruiters' own addresses (when any), then
 * people's own mail about a role.
 * @param {Array<{name:string, email:string}>} kept The recruiters already in the person's list.
 * @returns {Array<object>} Sources, as SOURCES.
 */
function sourcesFor(kept) {
  const addresses = [...new Set((kept || []).map((entry) => entry.email).filter((email) => /^[^\s@()"]+@[^\s@()"]+$/.test(email || '')))].slice(0, KEPT_ADDRESSES);
  const own = addresses.length ? [{ id: 'kept', label: 'E-mail', query: `from:(${addresses.join(' OR ')})`, read: keptLead }] : [];
  return [SOURCES[0], ...own, SOURCES[1]];
}

/** @description A person's own e-mail about a role, an interview or a call, or null: no system sender, list, board or own mail. */
function personLead(message, text, context) {
  const who = sender(message);
  if (!who.address.includes('@') || who.address === context.mailbox) return null;
  if (NOT_A_PERSON.test(who.address.split('@')[0]) || BOARD_DOMAINS.test(who.domain) || /(?:^|\.)linkedin\.com$/.test(who.domain)) return null;
  if (header(message, 'list-unsubscribe') || header(message, 'list-id') || /bulk|list/i.test(header(message, 'precedence'))) return null;
  if (header(message, 'auto-submitted') && !/^no$/i.test(header(message, 'auto-submitted'))) return null;
  const subject = header(message, 'subject');
  const words = subject + '\n' + text.slice(0, 6000);
  if (!ROLE_WORDS.test(words) || !CONTACT_WORDS.test(words) || context.isApplicationReply(message)) return null;
  const firm = who.domain.replace(/^mail\./, '').split('.').slice(-2, -1)[0] || '';
  return { name: (who.name || who.address).slice(0, 120), email: who.address, firm: firm.slice(0, 80), subject: subject.slice(0, 200),
    link: message.threadId ? `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(message.threadId)}` : null };
}

/** @description The person's stored leads, or a new empty state. @param {object} fs @param {string} file */
function readLeads(fs, file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (state?.version === 1 && Array.isArray(state.leads) && Array.isArray(state.seen)) return state;
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  return { version: 1, after: null, seen: [], leads: [] };
}

/** @description One lead from one message of one source, or null. */
function leadOf(source, message, content, context) {
  const text = (message.snippet || '') + '\n\n' + content(message.payload);
  const found = source.read(message, text, context);
  const at = Number(message.internalDate);
  if (!found || !Number.isFinite(at)) return null;
  const { linked, ...lead } = found;
  return { id: String(message.id), source: source.id === 'kept' ? 'mail' : source.id, label: lead.kind === 'notice' ? 'LinkedIn notice' : source.label,
    ...lead, preview: String(message.snippet || '').slice(0, 240), date: new Date(at).toISOString(), state: linked ? 'linked' : 'new' };
}

/**
 * @description Read each source's newest messages since the last pass, within the check's own time, and file new leads.
 * @param {{dir:string, fs:object, path:object, api:Function, content:Function, mailbox:string, now:number,
 *   isApplicationReply:Function}} options The person's store, the check's mailbox reader and the application matcher.
 * @returns {Promise<{added:number}>} How many leads this pass filed.
 */
async function readSources(options) {
  const file = options.path.join(options.dir, FILE), state = readLeads(options.fs, file);
  const after = Math.floor((Date.parse(state.after) || options.now - 14 * DAY) / 1000) - 1;
  const seen = new Set(state.seen.concat(state.leads.map((lead) => lead.id)));
  let added = 0;
  try {
    const sources = sourcesFor(options.kept);
    for (const source of sources) {
      const q = `after:${after} ${source.query}`;
      const list = await options.api(`messages?maxResults=${PER_SOURCE}&q=${encodeURIComponent(q)}&fields=messages(id%2CthreadId)`);
      for (const row of list.messages || []) {
        if (seen.has(row.id)) continue;
        const message = await options.api('messages/' + encodeURIComponent(row.id) + '?format=full', true);
        // Each message is tried by every source, so one a source's search also finds is never lost to another.
        const lead = message && sources.map((each) => leadOf(each, message, options.content, options)).find(Boolean);
        if (lead) { state.leads.push(lead); added++; }
        seen.add(row.id); state.seen.push(row.id);
      }
    }
    state.after = new Date(options.now).toISOString();
  } finally {
    state.seen = state.seen.slice(-MAX_SEEN);
    state.leads = state.leads.sort((a, b) => a.date.localeCompare(b.date)).slice(-MAX_LEADS);
    writeLeads(options.fs, file, state);
  }
  return { added };
}

function writeLeads(fs, file, state) {
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(state) + '\n', { mode: 0o600 });
  fs.renameSync(temp, file);
}

/** @description The leads a person sees: newest first, without the bookkeeping. */
function publicLeads(state) {
  return state.leads.slice().reverse().map(({ id, source, label, kind, name, email, firm, subject, preview, link, date, state: s }) =>
    ({ id, source, label, kind: kind || 'message', name, email: email || null, firm: firm || null, subject, preview, link: link || null, date, state: s }));
}

module.exports = { FILE, SOURCES, sourcesFor, keptLead, noticeLead, nameKey, readSources, readLeads, writeLeads, publicLeads, fromLinkedIn, linkedInLead, personLead, sender };
