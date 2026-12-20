/**
 * -----------------------------------------------------------------------------
 * @module cards-export
 */

const FORMULA_LEAD = /^[\s\u0000]*[=+\-@\t\r]/;
const ALLOWED_KEYS = new Set(['relationship', 'commitments', 'q']);
const VALID_COMMITMENTS = new Set(['all', 'open']);
const MAX_REL_LEN = 60;
const MAX_Q_LEN = 100;
const EXCLUDED_FIELDS = ['selfProfile', 'facts', 'email', 'phone', 'recentQuotes', 'notes'];
export const CARDS_EXPORT_SCHEMA = 'oshal.person-model.business-cards.v1';
export const CARDS_SUMMARY_SCHEMA = 'oshal.person-model.summary.v1';
export const CALLER_OVERRIDE_HEADERS = [
  'x-oshal-user-sub',
  'x-user-sub',
  'x-owner-sub',
  'x-forwarded-user',
  'x-tenant-id',
  'x-act-as',
];

/** @description Return the first present caller-override header name if the client attempted to spoof identity or tenant scope. */
export function findCallerOverrideHeader(headers) {
  if (!headers || typeof headers !== 'object') return null;
  const lowered = new Map();
  for (const [key, val] of Object.entries(headers)) lowered.set(key.toLowerCase(), val);
  for (const forbidden of CALLER_OVERRIDE_HEADERS) {
    const val = lowered.get(forbidden);
    if (typeof val === 'string' && val.trim().length > 0) return forbidden;
    if (Array.isArray(val) && val.some((entry) => typeof entry === 'string' && entry.trim().length > 0)) {
      return forbidden;
    }
  }
  return null;
}

/** @description Escape one CSV cell per RFC 4180 and neutralize spreadsheet formula prefixes on strings. */
export function csvCell(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function singleQueryString(raw) {
  if (raw === undefined || raw === null) return '';
  return typeof raw === 'string' ? raw : null;
}

/** @description Validate allowlisted business-card export query parameters fail-closed. */
export function parseCardsExportQuery(query) {
  const input = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(input)) {
    if (!ALLOWED_KEYS.has(key)) return { ok: false, error: `Unknown query parameter: ${key}` };
  }
  const rawRel = singleQueryString(input.relationship);
  const rawCom = singleQueryString(input.commitments);
  const rawQ = singleQueryString(input.q);
  if (rawRel === null || rawCom === null || rawQ === null) {
    return { ok: false, error: 'Query parameters must be single strings.' };
  }
  const relationship = rawRel.trim() || 'all';
  const commitments = rawCom.trim().toLowerCase() || 'all';
  const q = rawQ.trim();
  if (relationship.length > MAX_REL_LEN) {
    return { ok: false, error: `Relationship filter must be ${MAX_REL_LEN} characters or fewer.` };
  }
  if (!VALID_COMMITMENTS.has(commitments)) {
    return { ok: false, error: `Invalid commitments filter: ${commitments}` };
  }
  if (q.length > MAX_Q_LEN) {
    return { ok: false, error: `Search query must be ${MAX_Q_LEN} characters or fewer.` };
  }
  return { ok: true, filter: { relationship, commitments, q } };
}

function cleanStringList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => String(item || '').trim()).filter(Boolean);
}

/**
 * @description Project one business card to strict privacy-safe directory metadata.
 * Deliberately excludes raw email, phone, address, clearance, household facts, notes,
 * and verbatim overheard quotes.
 */
export function projectRedactedCard(card) {
  const src = card && typeof card === 'object' ? card : {};
  const topics = cleanStringList(src.topics);
  const openCommitments = cleanStringList(src.openCommitments);
  const quoteCount = Array.isArray(src.recentQuotes) ? src.recentQuotes.length : 0;
  const hasContactInfo = Boolean(
    (typeof src.email === 'string' && src.email.trim()) ||
    (typeof src.phone === 'string' && src.phone.trim()),
  );
  return {
    cardId: typeof src.cardId === 'string' ? src.cardId : '',
    name: typeof src.name === 'string' ? src.name : '',
    role: typeof src.role === 'string' ? src.role : '',
    organization: typeof src.organization === 'string' ? src.organization : '',
    relationship: typeof src.relationship === 'string' ? src.relationship : 'Contact',
    source: typeof src.source === 'string' ? src.source : 'eavesdrop',
    utterances: Number.isFinite(Number(src.utterances)) ? Number(src.utterances) : 0,
    lastHeardAt: typeof src.lastHeardAt === 'string' ? src.lastHeardAt : '',
    topics,
    openCommitments,
    quoteCount,
    hasContactInfo,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : '',
  };
}

/** @description Filter redacted business cards by relationship, open commitments, and search query. */
export function filterRedactedCards(cards, filter) {
  const relNeedle = filter.relationship.toLowerCase();
  const needle = filter.q.toLowerCase();
  return (Array.isArray(cards) ? cards : []).map(projectRedactedCard).filter((c) => {
    if (relNeedle !== 'all' && c.relationship.toLowerCase() !== relNeedle) return false;
    if (filter.commitments === 'open' && c.openCommitments.length === 0) return false;
    if (!needle) return true;
    const hay = [
      c.name, c.role, c.organization, c.relationship, ...c.topics, ...c.openCommitments,
    ].join(' ').toLowerCase();
    return hay.includes(needle);
  });
}

const CSV_HEADER = [
  'card_id', 'name', 'role', 'organization', 'relationship', 'source',
  'utterances', 'last_heard_at', 'topics', 'open_commitments',
  'quote_count', 'has_contact_info', 'updated_at',
].join(',');

/** @description Serialize filtered redacted business cards into RFC 4180 formula-safe CSV. */
export function cardsToCsv(cards, filter) {
  const rows = filterRedactedCards(cards, filter).map((c) => [
    c.cardId, c.name, c.role, c.organization, c.relationship, c.source,
    c.utterances, c.lastHeardAt, c.topics.join('; '), c.openCommitments.join('; '),
    c.quoteCount, c.hasContactInfo, c.updatedAt,
  ].map(csvCell).join(','));
  return [CSV_HEADER, ...rows].join('\r\n') + '\r\n';
}

/** @description Serialize filtered redacted business cards into a structured privacy-safe JSON payload. */
export function buildCardsJsonExport(cards, filter) {
  const list = Array.isArray(cards) ? cards : [];
  const rows = filterRedactedCards(list, filter);
  const totalUtterances = rows.reduce((sum, c) => sum + c.utterances, 0);
  const withOpenCommitments = rows.filter((c) => c.openCommitments.length > 0).length;
  return {
    schema: CARDS_EXPORT_SCHEMA,
    exported: 'oshal.person-model.business-cards',
    redacted: true,
    excludedFields: [...EXCLUDED_FIELDS],
    filter,
    total: list.length,
    matched: rows.length,
    summary: { totalUtterances, withOpenCommitments },
    cards: rows,
  };
}

/** @description Aggregate filtered redacted business cards into privacy-safe relationship and commitment counts. */
export function buildCardsSummary(cards, filter) {
  const list = Array.isArray(cards) ? cards : [];
  const rows = filterRedactedCards(list, filter);
  const relCounts = new Map();
  let totalUtterances = 0;
  let withOpenCommitments = 0;
  let withContactInfo = 0;
  for (const c of rows) {
    totalUtterances += c.utterances;
    if (c.openCommitments.length > 0) withOpenCommitments += 1;
    if (c.hasContactInfo) withContactInfo += 1;
    const rel = c.relationship || 'Contact';
    relCounts.set(rel, (relCounts.get(rel) || 0) + 1);
  }
  const relationships = Array.from(relCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([relationship, count]) => ({ relationship, count }));
  return {
    schema: CARDS_SUMMARY_SCHEMA,
    redacted: true,
    excludedFields: [...EXCLUDED_FIELDS],
    filter,
    total: list.length,
    matched: rows.length,
    summary: { totalUtterances, withOpenCommitments, withContactInfo, relationships },
  };
}

function escapeMdLine(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
}

/** @description Serialize filtered redacted business cards into a privacy-safe Markdown directory. */
export function cardsToMarkdown(cards, filter) {
  const list = Array.isArray(cards) ? cards : [];
  const rows = filterRedactedCards(list, filter);
  const lines = [
    '# Ambient Recall — Redacted Business Cards Directory',
    '',
    `- **Schema:** \`${CARDS_EXPORT_SCHEMA}\``,
    `- **Matched:** ${rows.length} of ${list.length} card${list.length === 1 ? '' : 's'}`,
    `- **Privacy posture:** Redacted directory metadata only (excludes ${EXCLUDED_FIELDS.join(', ')}).`,
    '',
  ];
  if (!rows.length) {
    lines.push('_No business cards match the current filter._', '');
    return lines.join('\n');
  }
  for (const c of rows) {
    const title = [escapeMdLine(c.name) || 'Unnamed contact', escapeMdLine(c.relationship)].filter(Boolean).join(' — ');
    lines.push(`## ${title}`);
    const meta = [
      c.role ? `Role: ${escapeMdLine(c.role)}` : '',
      c.organization ? `Organization: ${escapeMdLine(c.organization)}` : '',
      `Utterances: ${c.utterances}`,
      `Quotes recorded: ${c.quoteCount}`,
    ].filter(Boolean);
    lines.push(`- ${meta.join(' | ')}`);
    if (c.topics.length) lines.push(`- **Topics:** ${c.topics.map(escapeMdLine).join(', ')}`);
    if (c.openCommitments.length) lines.push(`- **Open commitments:** ${c.openCommitments.map(escapeMdLine).join('; ')}`);
    lines.push('');
  }
  return lines.join('\n');
}
