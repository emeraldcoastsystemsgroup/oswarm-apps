/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                     | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com    | The person's own searchable copy of their Gmail (Roger, 2026-10-29: "we shouldn't be hitting the api for emails when we access the tool... we should be storing a local copy of the emails"). A sync pass stores each message's sender, subject, Gmail preview, labels and time (never a body) in oshal_email_messages, new mail first and then older mail back to STORE_DAYS, inside the caller's deadline; a search reads that copy. Native-kernel safe: one-row reads by primary key, plain INSERTs (a duplicate is skipped), no ON CONFLICT, ORDER BY or DISTINCT (sorting is done here), so no statement copies the table into kernel memory.
 * 2   | maintainer@emeraldcoastsystemsgroup.com    | A pass resumes where the last one stopped (Roger's first live passes, 2026-10-29: 290 then only 73 more, still short of the first week). The copy is one contiguous range, oldest_at up to newest_at: a pass reads new mail after newest_at (less OVERLAP_MS), then continues downwards from oldest_at, so it never walks the messages already stored. Before, a pass that had not finished the first week started again from the newest message and re-checked every stored one, so each pass gained less and the copy stalled. A state left by the old passes (no newest_at) resumes from its last run. GET /messages answers from the copy only when the copy reaches back over the window asked for (storeCovers).
 * 3   | maintainer@emeraldcoastsystemsgroup.com    | listStored: one page of the person's inbox from the copy, newest first (Roger, 2026-10-30: "i still only see 30 emails in my inbox"; the Inbox asked for one page of 30 and never asked for more). A page is a keyset read: rows received at or before the cursor, in time windows that widen (1, 2, 4 … 32 days) and narrow again when a window holds too many rows, sorted here, light columns only (no search text). The next cursor is the last row's instant plus how many rows at that instant were listed, so a tie is neither dropped nor repeated. No ORDER BY or OFFSET (the native kernel copies a table for those).
 * 4   | maintainer@emeraldcoastsystemsgroup.com    | A demo installation's mailbox: with the EMAIL_DEMO_MAIL setting, POST /demo-mail plants sample rows in the stored copy and a person with no connection reads them through a mailbox that cannot send (Roger, 2026-10-31: visitors get mock email). Off by default; a real connection always wins.
 * 5   | maintainer@emeraldcoastsystemsgroup.com    | The demo mailbox answers when My Day names Google, and it has a day of sample events: "Summary unavailable" and an empty calendar were the first thing a demo visitor saw.
 * 6   | maintainer@emeraldcoastsystemsgroup.com    | Catching up on new mail resumes too (Roger's copy, 2026-11-03: after four days with the job stopped each pass started again at today's mail, re-checked every message the earlier passes had stored and gained 85, 65, then 13 messages, never closing the gap). A pass that runs out of time keeps the stored stretch above the gap (gap_top_at down to gap_low_at, migration 004); the next pass reads only mail newer than that stretch and the part of the gap below it, and when the gap is read the copy joins up to the stretch's top.
 * 7   | maintainer@emeraldcoastsystemsgroup.com    | Include empty links and attachments arrays on storedMessage so demo mailbox detail responses match MailDetail.
 * 8   | maintainer@emeraldcoastsystemsgroup.com    | A pass reads which of a Gmail page's messages are stored in one statement (msg_key IN) and writes the page's new ones in INSERTs of up to INSERT_ROWS rows, instead of one read and one insert per message (production, 2026-11-30: the native kernel loads the whole oshal_email_messages table for every statement on it, because the table is under row security, so Roger's 15,848 rows were read 2-15 s per message and a pass passed the 60 s call cap, PackageScheduleRefused). An INSERT refused for a duplicate (a concurrent pass stored one) is written row by row, skipping duplicates; what a page read before a Gmail failure is still written.
 */
/**
 * @module mail-store
 * @description Sync and search of the person's stored mail copy. The tables come from
 * migrations/001-email-mail-store.sql; every row carries user_sub (owner row security on PostgreSQL,
 * and the native kernel keeps the whole table per person).
 */

/** The query surface this module needs (a pg Pool, or the native bridge's pool). */
export interface MailStoreDb {
  query(sql: string, params?: unknown[]): Promise<{ rows: Array<Record<string, unknown>>; rowCount?: number | null }>;
}

/** The two Gmail reads a sync makes (through the kernel egress in production). */
export interface GmailReader {
  /** One page of message ids for a Gmail `q`, newest first. */
  list(q: string, pageToken?: string): Promise<{ ids: string[]; next?: string }>;
  /** One message's metadata (headers From/Subject/Date, snippet, labelIds, internalDate). */
  metadata(id: string): Promise<Record<string, unknown>>;
}

/** What one stored message reads back as: the same fields the live listing gives. */
export interface StoredMessage {
  id: string; from: string; subject: string; date: string; internalDate: string; receivedAt: string; snippet: string;
  unread: boolean; important: boolean; starred: boolean; providerFlags: { unread: boolean; important: boolean; starred: boolean };
}

/** The person's sync state, as the routes report it. */
export interface StoreState {
  provider: string; stored: number; syncedThrough: string | null; oldestAt: string | null; complete: boolean;
  lastRunAt: string | null; lastError: string | null;
}

const DAY_MS = 24 * 3600 * 1000;
/** How far back the copy reaches. */
export const STORE_DAYS = 180;
/** Re-read a little before the newest stored message: Gmail indexes late mail late; duplicates are skipped. */
const OVERLAP_MS = 10 * 60 * 1000;
/** The copy answers a search while its last pass is this recent (the schedule runs every 10 minutes). */
export const FRESH_MS = 30 * 60 * 1000;
/** Mail Gmail lists that is not mail to search. */
const NOT_MAIL = '-in:chats -in:drafts';
const PRUNE_EVERY_MS = DAY_MS;
const STOP = new Set(['a', 'an', 'and', 'any', 'about', 'for', 'from', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'the', 'to', 'with',
  'email', 'emails', 'mail', 'message', 'messages', 'inbox']);

/**
 * @description The primary key of one stored message: one text column, so an existence check is a read by id.
 * @param sub - The owner's subject.
 * @param provider - The mail provider.
 * @param id - The provider's message id.
 * @returns The key.
 */
export function messageKey(sub: string, provider: string, id: string): string {
  return `${sub}|${provider}|${id}`;
}

function header(msg: Record<string, unknown>, name: string): string {
  const payload = msg.payload as { headers?: Array<{ name: string; value: string }> } | undefined;
  return (payload?.headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
}

function bounded(value: unknown, max: number): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * @description The row a Gmail metadata answer is stored as (no body, bounded text, lower-case search text).
 * @param sub - The owner's subject.
 * @param id - The message id.
 * @param msg - Gmail's metadata answer.
 * @returns The insert parameters and the message's time in ms.
 */
export function gmailRow(sub: string, id: string, msg: Record<string, unknown>): { params: unknown[]; receivedMs: number } {
  const sender = bounded(header(msg, 'From'), 300);
  const subject = bounded(header(msg, 'Subject') || '(no subject)', 400);
  const snippet = bounded(msg.snippet, 600);
  const labels = ((msg.labelIds as string[]) || []).join(',').slice(0, 400);
  const receivedMs = Number(msg.internalDate) || Date.parse(header(msg, 'Date')) || Date.now();
  const search = `${sender} ${subject} ${snippet}`.toLowerCase();
  return {
    params: [messageKey(sub, 'google', id), sub, 'google', id, sender, subject, snippet, labels, search, new Date(receivedMs).toISOString()],
    receivedMs,
  };
}

const INSERT = `INSERT INTO oshal_email_messages (msg_key, user_sub, provider, message_id, sender, subject, snippet, labels, search_text, received_at)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`;

function duplicate(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  return e?.code === '23505' || /23505|unique (constraint|key)|duplicate key/i.test(String(e?.message || ''));
}

/** A missing table (the migration has not run for this person yet) reads as "nothing stored". */
function missingTable(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  return e?.code === '42P01' || /does not exist|unknown table|no such table|undefined table/i.test(String(e?.message || ''));
}

interface Progress { inserted: number; newestMs: number | null; oldestMs: number | null; stopped: boolean }

function track(p: Progress, ms: number): void {
  p.newestMs = p.newestMs === null ? ms : Math.max(p.newestMs, ms);
  p.oldestMs = p.oldestMs === null ? ms : Math.min(p.oldestMs, ms);
}

/** Message keys one existence read names at most (a Gmail id page is 100). */
const LOOKUP_KEYS = 100;
/** Rows one INSERT writes at most. */
const INSERT_ROWS = 50;
const INSERT_COLUMNS = 10;

/** One INSERT of `rows` messages, parameters numbered row by row in INSERT's column order. */
function insertRowsSql(rows: number): string {
  const values = Array.from({ length: rows }, (_, r) =>
    '(' + Array.from({ length: INSERT_COLUMNS }, (_, c) => '$' + String(r * INSERT_COLUMNS + c + 1)).join(', ') + ')');
  return INSERT.slice(0, INSERT.indexOf('VALUES')) + 'VALUES ' + values.join(', ');
}

/** The stored time of each of these messages that is stored already, read in statements of LOOKUP_KEYS keys. */
async function storedTimes(db: MailStoreDb, sub: string, ids: string[]): Promise<Map<string, number>> {
  const times = new Map<string, number>();
  for (let at = 0; at < ids.length; at += LOOKUP_KEYS) {
    const keys = ids.slice(at, at + LOOKUP_KEYS).map((id) => messageKey(sub, 'google', id));
    const marks = keys.map((_, i) => '$' + String(i + 1)).join(', ');
    const { rows } = await db.query(`SELECT msg_key, received_at FROM oshal_email_messages WHERE msg_key IN (${marks})`, keys);
    for (const row of rows) times.set(String(row.msg_key), toMs(row.received_at));
  }
  return times;
}

/** Write new rows in INSERTs of INSERT_ROWS; a statement refused for a duplicate is written row by row, skipping duplicates. */
async function insertRows(db: MailStoreDb, rows: Array<{ params: unknown[] }>): Promise<number> {
  let inserted = 0;
  for (let at = 0; at < rows.length; at += INSERT_ROWS) {
    const chunk = rows.slice(at, at + INSERT_ROWS);
    try {
      await db.query(insertRowsSql(chunk.length), chunk.flatMap((row) => row.params));
      inserted += chunk.length;
    } catch (err) {
      if (!duplicate(err)) throw err;
      for (const row of chunk) {
        try {
          await db.query(INSERT, row.params);
          inserted += 1;
        } catch (rowErr) {
          if (!duplicate(rowErr)) throw rowErr;
        }
      }
    }
  }
  return inserted;
}

/**
 * Store the messages of one id page that are not stored yet; stop at the deadline. Which are stored is one read for
 * the page and the new ones are written together: on the native kernel every statement on this table reads the whole
 * table, so a statement per message made a pass's time grow with the copy. What was read before a Gmail failure is
 * still written, then the failure is rethrown.
 */
async function storePage(db: MailStoreDb, sub: string, reader: GmailReader, ids: string[], deadline: number, p: Progress): Promise<void> {
  if (Date.now() >= deadline) { p.stopped = true; return; }
  const stored = await storedTimes(db, sub, ids);
  const fresh: Array<{ params: unknown[]; receivedMs: number }> = [];
  let failure: unknown = null;
  for (const id of ids) {
    if (Date.now() >= deadline) { p.stopped = true; break; }
    const at = stored.get(messageKey(sub, 'google', id));
    if (at !== undefined) { track(p, at); continue; }
    try {
      fresh.push(gmailRow(sub, id, await reader.metadata(id)));
    } catch (err) {
      failure = err;
      break;
    }
  }
  p.inserted += await insertRows(db, fresh);
  for (const row of fresh) track(p, row.receivedMs);
  if (failure) throw failure;
}

/** Walk every page of one Gmail search, storing as it goes; true when the search was exhausted. */
async function walk(db: MailStoreDb, sub: string, reader: GmailReader, q: string, deadline: number, p: Progress): Promise<boolean> {
  let token: string | undefined;
  do {
    if (Date.now() >= deadline) { p.stopped = true; return false; }
    const page = await reader.list(q, token);
    await storePage(db, sub, reader, page.ids, deadline, p);
    if (p.stopped) return false;
    token = page.next;
  } while (token);
  return true;
}

interface StateRow { newest_at: unknown; oldest_at: unknown; backfill_done: unknown; stored: unknown; pruned_at: unknown; last_run_at?: unknown; gap_top_at?: unknown; gap_low_at?: unknown }

async function readRow(db: MailStoreDb, sub: string, provider: string): Promise<StateRow | null> {
  const r = await db.query('SELECT newest_at, oldest_at, backfill_done, stored, pruned_at, last_run_at, last_error, gap_top_at, gap_low_at FROM oshal_email_sync WHERE sync_key = $1', [`${sub}|${provider}`]);
  return (r.rows[0] as unknown as StateRow) || null;
}

/** A stored time in ms: pg hands back a Date (String() would drop its milliseconds), the native bridge a string. */
const toMs = (v: unknown): number => (v instanceof Date ? v.getTime() : new Date(String(v)).getTime());
const ms = (v: unknown): number | null => (v == null || v === '' ? null : toMs(v));
const iso = (v: number | null): string | null => (v === null ? null : new Date(v).toISOString());

interface SyncRow { newest: number | null; oldest: number | null; done: boolean; stored: number; pruned: number | null; error: string | null; gap: Gap | null }

async function writeRow(db: MailStoreDb, sub: string, exists: boolean, s: SyncRow): Promise<void> {
  const values = [`${sub}|google`, sub, iso(s.newest), iso(s.oldest), s.done, s.stored, iso(s.pruned), s.error, iso(s.gap?.top ?? null), iso(s.gap?.low ?? null)];
  if (exists) {
    await db.query(`UPDATE oshal_email_sync SET newest_at = $3, oldest_at = $4, backfill_done = $5, stored = $6, pruned_at = $7,
      last_error = $8, gap_top_at = $9, gap_low_at = $10, last_run_at = now() WHERE sync_key = $1 AND user_sub = $2`, values);
  } else {
    await db.query(`INSERT INTO oshal_email_sync (sync_key, user_sub, provider, newest_at, oldest_at, backfill_done, stored, pruned_at, last_error, gap_top_at, gap_low_at, last_run_at)
      VALUES ($1, $2, 'google', $3, $4, $5, $6, $7, $8, $9, $10, now())`, values);
  }
}

/** A stored stretch above a gap in the copy: every message from `low` up to `top` is stored, the gap lies below `low`. */
interface Gap { top: number; low: number }

/**
 * Read new mail after the copy's newest message. Without a gap that is one newest-first walk; when it runs out of time
 * what it read is a stored stretch above the gap. With a gap, mail above the stretch is read first (it moves the
 * stretch's top up), then only the gap below it (each read lowers the stretch's floor), so no pass walks the stretch again.
 * @returns Whether the copy is caught up, and the gap that remains.
 */
async function catchUp(db: MailStoreDb, sub: string, reader: GmailReader, newest: number, gap: Gap | null, deadline: number, now: number, p: Progress): Promise<{ caughtUp: boolean; gap: Gap | null }> {
  const after = (at: number) => `after:${Math.floor((at - OVERLAP_MS) / 1000)}`;
  if (!gap) {
    if (await walk(db, sub, reader, `${after(newest)} ${NOT_MAIL}`, deadline, p)) return { caughtUp: true, gap: null };
    return { caughtUp: false, gap: p.oldestMs === null ? null : { top: now, low: p.oldestMs } };
  }
  const top: Progress = { inserted: 0, newestMs: null, oldestMs: null, stopped: false };
  const above = await walk(db, sub, reader, `${after(gap.top)} ${NOT_MAIL}`, deadline, top);
  p.inserted += top.inserted;
  if (!above) return { caughtUp: false, gap };
  const below = `before:${Math.floor((gap.low + OVERLAP_MS) / 1000)} ${after(newest)} ${NOT_MAIL}`;
  if (await walk(db, sub, reader, below, deadline, p)) return { caughtUp: true, gap: null };
  return { caughtUp: false, gap: { top: now, low: p.oldestMs === null ? gap.low : Math.min(gap.low, p.oldestMs) } };
}

/** Drop stored mail older than the window, at most once a day; returns how many rows went. */
async function prune(db: MailStoreDb, sub: string, now: number): Promise<number> {
  const r = await db.query('DELETE FROM oshal_email_messages WHERE user_sub = $1 AND received_at < $2', [sub, new Date(now - STORE_DAYS * DAY_MS).toISOString()]);
  return Number(r.rowCount || 0);
}

/** What one sync pass did. */
export interface SyncReport { inserted: number; pruned: number; caughtUp: boolean; complete: boolean; state: StoreState }

/**
 * @description One sync pass for the caller's Gmail: new mail since the newest stored message (the last week on a first
 * pass), then, once that is caught up, older mail backwards to STORE_DAYS, all before `deadline`. Progress is saved
 * even when a Gmail read fails, and the failure is recorded on the state and rethrown.
 * @param db - The caller-scoped pool.
 * @param sub - The caller's subject.
 * @param reader - The Gmail reads.
 * @param deadline - Epoch ms by which the pass stops starting new reads.
 * @param now - The pass's clock (tests).
 * @returns What was stored and the resulting state.
 */
export async function syncGmail(db: MailStoreDb, sub: string, reader: GmailReader, deadline: number, now = Date.now()): Promise<SyncReport> {
  const row = await readRow(db, sub, 'google');
  const stored = row ? Number(row.stored) || 0 : 0;
  let oldest = row ? ms(row.oldest_at) : null, done = Boolean(row?.backfill_done);
  // A state written before passes resumed has no newest_at: its stored range ends at its last run.
  let newest = row ? ms(row.newest_at) ?? (oldest === null ? null : ms(row.last_run_at)) : null;
  let pruned = row ? ms(row.pruned_at) : null, removed = 0, caughtUp = newest === null;
  const top = row ? ms(row.gap_top_at) : null, low = row ? ms(row.gap_low_at) : null;
  let gap: Gap | null = top !== null && low !== null ? { top, low } : null;
  const p: Progress = { inserted: 0, newestMs: null, oldestMs: null, stopped: false };
  const back: Progress = { inserted: 0, newestMs: null, oldestMs: null, stopped: false };
  const horizon = Math.floor((now - STORE_DAYS * DAY_MS) / 1000);
  let failure: unknown = null;
  try {
    if (newest !== null) ({ caughtUp, gap } = await catchUp(db, sub, reader, newest, gap, deadline, now, p));
    if (caughtUp && !done) {
      const below = oldest === null ? '' : `before:${Math.floor(oldest / 1000) + 1} `;
      done = await walk(db, sub, reader, `${below}after:${horizon} ${NOT_MAIL}`, deadline, back);
      if (done) oldest = horizon * 1000;
    }
    // Stored now: everything from oldest up to this pass (the next pass re-reads from OVERLAP_MS before it).
    if (caughtUp) newest = now;
    if (done && (pruned === null || now - pruned >= PRUNE_EVERY_MS)) { removed = await prune(db, sub, now); pruned = now; }
  } catch (err) {
    failure = err;
  }
  // What the downward walk stored is contiguous below the copy even when a read failed part way.
  if (!done && back.oldestMs !== null) oldest = Math.min(oldest ?? back.oldestMs, back.oldestMs);
  p.inserted += back.inserted;
  const error = failure ? bounded((failure as Error).message, 300) : null;
  const total = Math.max(0, stored + p.inserted - removed);
  await writeRow(db, sub, Boolean(row), { newest, oldest, done, stored: total, pruned, error, gap });
  if (failure) throw failure;
  const state: StoreState = { provider: 'google', stored: total, syncedThrough: iso(newest), oldestAt: iso(oldest), complete: done, lastRunAt: new Date().toISOString(), lastError: null };
  return { inserted: p.inserted, pruned: removed, caughtUp, complete: done, state };
}

/**
 * @description The caller's sync state, or null when nothing was ever stored (including before the migration ran).
 * @param db - The caller-scoped pool.
 * @param sub - The caller's subject.
 * @param provider - The provider whose copy to describe.
 * @returns The state.
 */
export async function readStoreState(db: MailStoreDb, sub: string, provider = 'google'): Promise<StoreState | null> {
  let row: (StateRow & { last_run_at?: unknown; last_error?: unknown }) | null;
  try {
    row = await readRow(db, sub, provider);
  } catch (err) {
    if (missingTable(err)) return null;
    throw err;
  }
  if (!row) return null;
  const at = ms(row.last_run_at);
  return {
    provider, stored: Number(row.stored) || 0, syncedThrough: iso(ms(row.newest_at)), oldestAt: iso(ms(row.oldest_at)),
    complete: Boolean(row.backfill_done), lastRunAt: iso(at), lastError: row.last_error ? String(row.last_error) : null,
  };
}

/**
 * @description Whether the copy can answer a search: a pass has caught up with new mail within FRESH_MS.
 * @param state - The caller's state.
 * @param now - The clock.
 * @returns True when the copy is current.
 */
export function storeIsFresh(state: StoreState | null, now = Date.now()): boolean {
  if (!state?.syncedThrough || !state.lastRunAt) return false;
  return now - new Date(state.lastRunAt).getTime() <= FRESH_MS && now - new Date(state.syncedThrough).getTime() <= FRESH_MS + OVERLAP_MS;
}

/**
 * @description The window a stored search covers: the search's own newer_than, else the days asked, within STORE_DAYS.
 * @param days - The days asked for.
 * @param query - The search words.
 * @returns The window in days.
 */
export function searchWindow(days: number, query?: string): number {
  return Math.min(Math.max(parseSearch(query).days ?? days, 1), STORE_DAYS);
}

/**
 * @description Whether the copy can answer a search over `days`: it is current and reaches back over the whole window.
 * @param state - The caller's state.
 * @param days - The search window in days.
 * @param now - The clock.
 * @returns True when every message of the window is in the copy.
 */
export function storeCovers(state: StoreState | null, days: number, now = Date.now()): boolean {
  if (!storeIsFresh(state, now) || !state) return false;
  return state.complete || (state.oldestAt !== null && new Date(state.oldestAt).getTime() <= now - days * DAY_MS);
}

/** A parsed search: alternatives (OR) of word lists (AND), and a window the words named. */
export interface ParsedSearch { any: string[][]; days: number | null }

/**
 * @description Read the person's (or the concierge's) search words the way Gmail would: quoted phrases stay whole,
 * OR / | separate alternatives, from:/subject: keep their value as a word, newer_than:Nd|w|m sets the window, other
 * operators (in:, is:, label:, has:, category:) and filler words are dropped.
 * @param query - The search text.
 * @returns The parsed search; `any` is empty when no word is left.
 */
export function parseSearch(query: string | undefined): ParsedSearch {
  let days: number | null = null;
  const text = String(query ?? '').toLowerCase().replace(/[\r\n]+/g, ' ').slice(0, 300)
    .replace(/\bnewer_than:(\d+)([dwmy])\b/g, (_m, n, unit) => { days = Number(n) * ({ d: 1, w: 7, m: 30, y: 365 } as Record<string, number>)[unit]; return ' '; })
    .replace(/\b(?:in|is|label|has|category|older_than|after|before):\S+/g, ' ')
    .replace(/\b(?:from|to|subject):/g, ' ');
  const any = text.split(/\s+(?:or)\s+|\|/).map((alt) => {
    const words: string[] = [];
    alt.replace(/"([^"]+)"|(\S+)/g, (_m, phrase, word) => {
      const w = String(phrase ?? word).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').trim();
      if (w.length >= 2 && (phrase || !STOP.has(w))) words.push(w);
      return '';
    });
    return words;
  }).filter((words) => words.length);
  return { any, days };
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const atWordStart = (text: string, word: string): boolean => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(word)}`, 'u').test(text);

function toMessage(r: Record<string, unknown>): StoredMessage {
  const labels = String(r.labels || '').split(',');
  const unread = labels.includes('UNREAD'), important = labels.includes('IMPORTANT'), starred = labels.includes('STARRED');
  const received = new Date(toMs(r.received_at));
  return {
    id: String(r.message_id), from: String(r.sender || ''), subject: String(r.subject || ''), date: received.toUTCString(),
    internalDate: String(received.getTime()), receivedAt: received.toISOString(), snippet: String(r.snippet || ''),
    unread, important, starred, providerFlags: { unread, important, starred },
  };
}

/** What a stored search answers. */
export interface StoredSearch { messages: StoredMessage[]; matched: number; matchedAll: boolean; days: number; words: string[][] }

/**
 * @description Search the caller's stored copy: messages within the window that hold every word of one alternative
 * (word-start matches, so "prep" finds "preparation"); when none does, the messages holding the most of the words,
 * marked matchedAll=false. No words lists the window's newest mail. Newest first, at most `max`.
 * @param db - The caller-scoped pool.
 * @param sub - The caller's subject.
 * @param days - The window asked for (the words' own newer_than wins), within STORE_DAYS.
 * @param max - How many to return.
 * @param query - The search words.
 * @param now - The clock (tests).
 * @returns The matching messages.
 */
export async function searchStored(db: MailStoreDb, sub: string, days: number, max: number, query?: string, now = Date.now()): Promise<StoredSearch> {
  const parsed = parseSearch(query);
  const window = searchWindow(days, query);
  const words = [...new Set(parsed.any.flat())];
  const params: unknown[] = [sub, new Date(now - window * DAY_MS).toISOString()];
  const like = words.map((w) => { params.push(`%${w.replace(/[\\%_]/g, '\\$&')}%`); return `search_text LIKE $${params.length}`; });
  const sql = `SELECT message_id, sender, subject, snippet, labels, received_at, search_text FROM oshal_email_messages
    WHERE user_sub = $1 AND received_at >= $2${like.length ? ` AND (${like.join(' OR ')})` : ''}`;
  const rows = (await db.query(sql, params)).rows;
  const scored = rows.map((r) => {
    const text = String(r.search_text || '');
    const all = parsed.any.some((alt) => alt.every((w) => atWordStart(text, w)));
    return { r, all, hits: words.filter((w) => atWordStart(text, w)).length, at: toMs(r.received_at) };
  }).filter((s) => !words.length || s.hits > 0);
  const full = scored.filter((s) => s.all);
  const pick = (words.length && !full.length ? scored.sort((a, b) => b.hits - a.hits || b.at - a.at) : (words.length ? full : scored).sort((a, b) => b.at - a.at));
  return { messages: pick.slice(0, max).map((s) => toMessage(s.r)), matched: words.length && full.length ? full.length : pick.length, matchedAll: !words.length || full.length > 0, days: window, words: parsed.any };
}

/** One page of the stored inbox listing. */
export interface StoredPage {
  messages: StoredMessage[];
  /** Where the next page starts, or null when the listing reached the copy's floor. */
  next: { before: string; skip: number } | null;
  /** The instant the listing stops at: the copy's oldest message, or STORE_DAYS ago. */
  reach: string;
}

/** A listing cursor: rows received at or before `before`, less the first `skip` rows at exactly that instant (listed already). */
export interface ListCursor { before?: unknown; skip?: unknown }

/** A window read that returns this many rows may have been cut by the LIMIT: it is read again, narrower. */
const WINDOW_CAP = 500;
const WINDOW_MIN_MS = 3600 * 1000;
const WINDOW_MAX_MS = 32 * DAY_MS;

/** Newest first; the id breaks a tie so a cursor's skip count is exact. */
function newestFirst(a: { at: number; id: string }, b: { at: number; id: string }): number {
  return b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * @description One page of the caller's stored inbox, newest first, by keyset: rows received at or before the cursor,
 * read in time windows that widen while they come back sparse and narrow when one holds WINDOW_CAP rows, sorted here.
 * Native-kernel safe: a bounded window and a LIMIT only, never ORDER BY or OFFSET; light columns, no search text.
 * @param db - The caller-scoped pool.
 * @param sub - The caller's subject.
 * @param max - The page size.
 * @param cursor - Where the page starts (the previous page's `next`); absent for the first page.
 * @param oldestAt - The copy's oldest message (the listing stops there), or null for a copy without one.
 * @param now - The clock (tests).
 * @returns The page, where the next one starts, and how far back the listing reaches.
 */
export async function listStored(db: MailStoreDb, sub: string, max: number, cursor: ListCursor = {}, oldestAt: string | null = null, now = Date.now()): Promise<StoredPage> {
  const cursorMs = Date.parse(String(cursor.before ?? ''));
  const top = Number.isFinite(cursorMs) ? cursorMs : now + 60_000;
  const skip = Math.max(0, Math.trunc(Number(cursor.skip)) || 0);
  const floor = Math.max(now - STORE_DAYS * DAY_MS, oldestAt ? Date.parse(oldestAt) || 0 : 0);
  const want = max + skip;
  const found: Array<{ r: Record<string, unknown>; at: number; id: string }> = [];
  let upper = top, span = DAY_MS, done = top < floor;
  while (!done && found.length < want + 1) {
    const lower = Math.max(upper - span, floor);
    const last = lower <= floor;
    const sql = `SELECT message_id, sender, subject, snippet, labels, received_at FROM oshal_email_messages
      WHERE user_sub = $1 AND received_at <= $2 AND received_at ${last ? '>=' : '>'} $3 AND labels LIKE '%INBOX%' LIMIT ${WINDOW_CAP}`;
    const rows = (await db.query(sql, [sub, new Date(upper).toISOString(), new Date(lower).toISOString()])).rows;
    if (rows.length >= WINDOW_CAP && span > WINDOW_MIN_MS) { span = Math.max(Math.floor(span / 2), WINDOW_MIN_MS); continue; }
    for (const r of rows) found.push({ r, at: toMs(r.received_at), id: String(r.message_id) });
    upper = lower; span = Math.min(span * 2, WINDOW_MAX_MS); done = last;
  }
  found.sort(newestFirst);
  let dropped = 0;
  const rest = found.filter((f) => !(dropped < skip && f.at === top && ++dropped));
  const page = rest.slice(0, max);
  const tail = page[page.length - 1];
  const more = rest.length > max || !done;
  const atTail = tail ? page.filter((f) => f.at === tail.at).length + (tail.at === top ? skip : 0) : 0;
  return {
    messages: page.map((f) => toMessage(f.r)),
    next: more && tail ? { before: new Date(tail.at).toISOString(), skip: atTail } : null,
    reach: new Date(floor).toISOString(),
  };
}

/** One sample message a demo installation plants (the setting EMAIL_DEMO_MAIL; never real mail). */
export interface DemoMail { id: string; from: string; subject: string; snippet: string; receivedAt: string; unread?: boolean }

/**
 * @description Plant sample messages in the caller's stored copy and mark the copy complete. A message already
 * planted is skipped, so a repeat does not duplicate. Only the demo route calls this.
 * @param db - The caller's store.
 * @param sub - The owner's subject.
 * @param messages - The sample messages.
 * @returns How many rows are new.
 */
export async function plantDemoMail(db: MailStoreDb, sub: string, messages: DemoMail[]): Promise<number> {
  const p: Progress = { inserted: 0, newestMs: null, oldestMs: null, stopped: false };
  for (const m of messages) {
    const internalDate = String(Date.parse(m.receivedAt) || Date.now());
    const labelIds = m.unread ? ['INBOX', 'UNREAD'] : ['INBOX'];
    const headers = [{ name: 'From', value: m.from }, { name: 'Subject', value: m.subject }];
    const row = gmailRow(sub, m.id, { payload: { headers }, snippet: m.snippet, labelIds, internalDate });
    try {
      await db.query(INSERT, row.params);
      p.inserted += 1;
    } catch (err) {
      if (!duplicate(err)) throw err;
    }
    track(p, row.receivedMs);
  }
  const existing = await readRow(db, sub, 'google');
  await writeRow(db, sub, Boolean(existing), { newest: p.newestMs, oldest: p.oldestMs, done: true, stored: messages.length, pruned: Date.now(), error: null, gap: null });
  return p.inserted;
}

/**
 * @description Whether a demo installation's sample mailbox answers this read. My Day remembers the provider the first read
 * reported and names it on the next call, so naming Google must reach the sample too; naming another mailbox, or a person whose
 * real connection only needs reconnecting, must not.
 * @param on - Whether the installation set EMAIL_DEMO_MAIL.
 * @param requested - The provider the call named, or null.
 * @param reconnect - Whether the person has a connection that needs reconnecting.
 * @returns True when the sample mailbox answers.
 */
export function demoMailAnswers(on: boolean, requested: string | null | undefined, reconnect: boolean): boolean {
  return on && !reconnect && (!requested || requested === 'google');
}

/**
 * @description Today's events on a demo mailbox, worked out from the clock so a person seated days after being set up still has a
 * day. The same titles and hours are on the sample person's Calendar.
 * @param now - The clock.
 * @returns Today's sample events, in order.
 */
export function demoEventsToday(now: Date = new Date()): Array<{ summary: string; start: string; location: string }> {
  const zone = 'America/Chicago';
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(now);
  const named = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(now);
  const utcShift = (named.find((part) => part.type === 'timeZoneName')?.value || 'GMT-06:00').replace('GMT', '');
  // With its shift from UTC, as Google answers, so the model reads the time a person reads on the screen.
  const at = (hour: number) => `${date}T${String(hour).padStart(2, '0')}:00:00${utcShift}`;
  return [{ summary: 'Team standup', start: at(9), location: 'Video call' },
    { summary: 'Budget review', start: at(13), location: 'Conference room A' },
    { summary: 'Coffee with Maya', start: at(16), location: 'Downtown' }];
}

/**
 * @description One stored message read by id, with its snippet as the body (the copy keeps no bodies).
 * @param db - The caller's store.
 * @param sub - The owner's subject.
 * @param id - The message id.
 * @returns The message, or null when the caller has no such message.
 */
export async function storedMessage(
  db: MailStoreDb, sub: string, id: string,
): Promise<(StoredMessage & { to: string; body: string; links: []; attachments: [] }) | null> {
  const r = (await db.query('SELECT message_id, sender, subject, snippet, labels, received_at FROM oshal_email_messages WHERE msg_key = $1', [messageKey(sub, 'google', id)])).rows[0];
  if (!r) return null;
  const message = toMessage(r);
  return { ...message, to: '', body: message.snippet, links: [], attachments: [] };
}
