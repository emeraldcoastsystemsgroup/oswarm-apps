
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Router, Request, Response } from 'express';
import { kernelEgress, readConnections, connectionState, kernelFetch } from './kernel-mail';
import { messageKey, gmailRow } from './mail-store';
import {
  PRESETS,
  CandidateMessage,
  WatchDb,
  WatchHitRecord,
  WatchRecord,
  bounded,
  deleteWatch,
  ensureDefaultWatches,
  listRecentHits,
  listWatches,
  matchesWatchMessage,
  missingWatchTable,
  normalizeWatchInput,
  parseWatchQuery,
  recordWatchCheck,
  saveWatch,
} from './mail-watches-store';

const GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
const INSERT_MESSAGE_SQL =
  'INSERT INTO oshal_email_messages (msg_key, user_sub, provider, message_id, sender, subject, snippet, labels, search_text, received_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)';
const MAX_REPORT_ITEMS = 32;
const MAX_REPORT_BYTES = 28000;
const CHECK_BUDGET_MS = 45000;

export interface GmailWatchReader {
  list(q: string): Promise<string[]>;
  metadata(id: string): Promise<Record<string, any>>;
}

export interface MailWatchContext {
  pool: WatchDb;
  appPackageDir?: string;
  intent?: (name: string, payload: Record<string, unknown>) => Promise<unknown>;
  gmailReader?: GmailWatchReader;
  getAccessToken?: (sub: string, provider: string) => Promise<string | null>;
  logger?: { warn?: (...args: unknown[]) => void; error?: (...args: unknown[]) => void };
}

export interface WatchReportItem {
  watchId: string;
  label: string;
  account: string;
  category: string;
  messageId: string;
  sender: string;
  subject: string;
  snippet: string;
  receivedAt: string;
}

/** Extract the signed-in caller's OIDC subject, or null if unauthenticated. */
function callerSub(req: Request): string | null {
  const oidc = (req as any).oidc;
  if (!oidc || (typeof oidc.isAuthenticated === 'function' && oidc.isAuthenticated() !== true)) return null;
  const sub = oidc.user?.sub || oidc.user?.oid;
  return sub ? String(sub) : null;
}

function duplicateMessage(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  return e?.code === '23505' || /23505|unique (constraint|key)|duplicate key/i.test(String(e?.message || ''));
}

/** Build a live Gmail reader over kernel egress or an injected access-token callback when connected. */
async function resolveGmailReader(ctx: MailWatchContext, sub: string): Promise<GmailWatchReader | null> {
  if (ctx.gmailReader) return ctx.gmailReader;
  if (kernelEgress()) {
    const meta = await readConnections(ctx as any);
    const state = connectionState(meta, 'google');
    if (state === 'none' || state === 'reconnect') return null;
    const kfetch = kernelFetch('google');
    return buildHttpGmailReader((url) => kfetch(url, { headers: { Accept: 'application/json' } }));
  }
  if (typeof ctx.getAccessToken === 'function') {
    const token = await ctx.getAccessToken(sub, 'google');
    if (!token) return null;
    return buildHttpGmailReader((url) => fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }));
  }
  return null;
}

function buildHttpGmailReader(get: (url: string) => Promise<globalThis.Response>): GmailWatchReader {
  const getJson = async (url: string): Promise<Record<string, any>> => {
    const r = await get(url);
    if (!r.ok) throw new Error(`gmail ${r.status}`);
    return (await r.json()) as Record<string, any>;
  };
  return {
    list: async (q: string) => {
      const page = await getJson(`${GMAIL_BASE}/messages?q=${encodeURIComponent(q)}&maxResults=25`);
      return Array.isArray(page.messages) ? page.messages.map((m: any) => String(m?.id || '')).filter(Boolean) : [];
    },
    metadata: (id: string) =>
      getJson(`${GMAIL_BASE}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`),
  };
}

/** Fetch recent live Gmail matches for one watch and warm `oshal_email_messages` when present. */
async function fetchLiveWatchCandidates(
  db: WatchDb,
  sub: string,
  reader: GmailWatchReader,
  query: string,
  deadline: number,
): Promise<CandidateMessage[]> {
  const ids = await reader.list(`(${query}) newer_than:2d -in:chats -in:drafts`);
  const found: CandidateMessage[] = [];
  for (const id of ids.slice(0, 25)) {
    if (Date.now() >= deadline) break;
    let stored: Record<string, any> | undefined;
    try {
      stored = (await db.query('SELECT message_id, sender, subject, snippet, received_at FROM oshal_email_messages WHERE msg_key = $1 AND user_sub = $2', [messageKey(sub, 'google', id), sub])).rows[0];
    } catch (err) {
      if (!missingWatchTable(err)) throw err;
    }
    if (stored) {
      found.push({
        messageId: String(stored.message_id || id),
        sender: String(stored.sender || ''),
        subject: String(stored.subject || ''),
        snippet: String(stored.snippet || ''),
        receivedAt: new Date(stored.received_at).toISOString(),
      });
      continue;
    }
    const row = gmailRow(sub, id, await reader.metadata(id));
    try {
      await db.query(INSERT_MESSAGE_SQL, row.params);
    } catch (err) {
      if (!duplicateMessage(err) && !missingWatchTable(err)) throw err;
    }
    found.push({
      messageId: id,
      sender: String(row.params[4] || ''),
      subject: String(row.params[5] || ''),
      snippet: String(row.params[6] || ''),
      receivedAt: String(row.params[9]),
    });
  }
  return found;
}

/** Read candidate messages from the stored Gmail copy over the lookback window. */
async function loadStoredCandidates(db: WatchDb, sub: string, sinceIso: string): Promise<CandidateMessage[]> {
  try {
    const { rows } = await db.query(
      'SELECT message_id, sender, subject, snippet, received_at FROM oshal_email_messages WHERE user_sub = $1 AND received_at >= $2',
      [sub, sinceIso],
    );
    return rows
      .filter((r) => r.message_id && r.received_at)
      .map((r) => ({
        messageId: String(r.message_id),
        sender: String(r.sender || ''),
        subject: String(r.subject || ''),
        snippet: String(r.snippet || ''),
        receivedAt: new Date(r.received_at).toISOString(),
      }));
  } catch (err) {
    if (missingWatchTable(err)) return [];
    throw err;
  }
}

/** Append unseen hits into the bounded `schedule_completion.rs` report array (`<= 32` items, `< 28 KB`). */
function appendReportItems(target: WatchReportItem[], watch: WatchRecord, hits: WatchHitRecord[]): void {
  for (const hit of hits) {
    if (target.length >= MAX_REPORT_ITEMS) return;
    const candidate: WatchReportItem = {
      watchId: watch.watchId,
      label: bounded(watch.label, 120),
      account: bounded(watch.accountHint || 'gmail', 160),
      category: hit.category,
      messageId: bounded(hit.messageId, 128),
      sender: bounded(hit.sender, 200),
      subject: bounded(hit.subject, 240),
      snippet: bounded(hit.snippet, 300),
      receivedAt: hit.receivedAt,
    };
    if (JSON.stringify([...target, candidate]).length > MAX_REPORT_BYTES) return;
    target.push(candidate);
  }
}

/** Execute one deterministic check pass across all enabled watches owned by `sub`. */
export async function checkCallerWatches(
  ctx: MailWatchContext,
  sub: string,
  options: { days?: unknown; nowMs?: number; gmailConnected?: boolean; skipLiveGmail?: boolean } = {},
): Promise<{ checked: number; newHits: number; watches: WatchRecord[]; hits: WatchHitRecord[]; report: WatchReportItem[] }> {
  const nowMs = options.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let reader: GmailWatchReader | null = null;
  if (!options.skipLiveGmail) {
    try {
      reader = await resolveGmailReader(ctx, sub);
    } catch (err) {
      ctx.logger?.warn?.({ err }, 'Live Gmail reader unavailable for watch check; using stored mail copy');
    }
  }
  if (options.gmailConnected || reader || !kernelEgress()) {
    await ensureDefaultWatches(ctx.pool, sub, nowIso);
  }
  const enabledWatches = (await listWatches(ctx.pool, sub)).filter((w) => w.enabled);
  if (enabledWatches.length === 0) {
    return { checked: 0, newHits: 0, watches: [], hits: [], report: [] };
  }
  const days = Math.max(1, Math.min(30, Number(options.days) || 7));
  const sinceIso = new Date(nowMs - days * 24 * 3600 * 1000).toISOString();
  const deadline = nowMs + CHECK_BUDGET_MS;
  const stored = await loadStoredCandidates(ctx.pool, sub, sinceIso);
  const checkedWatches: WatchRecord[] = [];
  const allHits: WatchHitRecord[] = [];
  const report: WatchReportItem[] = [];
  for (const watch of enabledWatches) {
    const byId = new Map<string, CandidateMessage>(stored.map((m) => [m.messageId, m]));
    if (reader && Date.now() < deadline) {
      try {
        for (const liveMsg of await fetchLiveWatchCandidates(ctx.pool, sub, reader, watch.query, deadline)) {
          byId.set(liveMsg.messageId, liveMsg);
        }
      } catch (err) {
        ctx.logger?.warn?.({ err, watchId: watch.watchId }, 'Live Gmail query failed for watch; falling back to stored copy');
      }
    }
    const clauses = parseWatchQuery(watch.query);
    const matched = [...byId.values()].filter((msg) => matchesWatchMessage(clauses, msg));
    const outcome = await recordWatchCheck(ctx.pool, sub, watch, matched, nowIso);
    checkedWatches.push(outcome.watch);
    allHits.push(...outcome.newHits);
    appendReportItems(report, outcome.watch, outcome.newHits);
  }
  return { checked: enabledWatches.length, newHits: allHits.length, watches: checkedWatches, hits: allHits, report };
}

function csvCell(value: unknown): string {
  const s = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Build the `/api/email-watches` Express router for Intelligent Communication. */
export function createMailWatchRoutes(ctx: MailWatchContext): Router {
  const router = Router();
  const assetPath = path.join(ctx.appPackageDir || path.join(__dirname, '..'), 'tools', 'email-watches-ui.js');

  router.get('/ui.js', (_req: Request, res: Response) => {
    if (!fs.existsSync(assetPath)) { res.status(404).end(); return; }
    res.type('application/javascript; charset=utf-8').send(fs.readFileSync(assetPath, 'utf8'));
  });

  router.get('/hits.csv', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    try {
      const watchFilter = bounded(req.query?.watchId, 64).toLowerCase();
      const hits = (await listRecentHits(ctx.pool, sub, 200))
        .filter((h) => !watchFilter || h.watchId === watchFilter);
      const header = 'received_at,watch_id,category,sender,subject,snippet,message_id';
      const lines = hits.map((h) => [
        h.receivedAt, h.watchId, h.category, h.sender, h.subject, h.snippet, h.messageId,
      ].map(csvCell).join(','));
      res.setHeader('Content-Disposition', 'attachment; filename="mailbox-watch-alerts.csv"');
      res.type('text/csv; charset=utf-8').send([header, ...lines].join('\r\n'));
    } catch (err) {
      ctx.logger?.error?.({ err }, 'Failed to export mailbox watch alerts CSV');
      res.status(503).json({ error: 'watch_export_failed', message: 'Mailbox watch alerts could not be exported.' });
    }
  });

  router.get('/', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    try {
      const [watches, recentHits] = await Promise.all([listWatches(ctx.pool, sub), listRecentHits(ctx.pool, sub, 25)]);
      res.json({ watches, recentHits, presets: Object.values(PRESETS) });
    } catch (err) {
      ctx.logger?.error?.({ err }, 'Failed to read mailbox watches');
      res.status(503).json({ error: 'watches_unavailable', message: 'Mailbox watches could not be read.' });
    }
  });

  router.post('/', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    const parsed = normalizeWatchInput(req.body);
    if (!parsed.ok) { res.status(parsed.code).json({ error: parsed.error, message: parsed.message }); return; }
    try {
      const { created, watch } = await saveWatch(ctx.pool, sub, parsed.value);
      res.json({ ok: true, created, watch });
    } catch (err) {
      ctx.logger?.error?.({ err }, 'Failed to save mailbox watch');
      res.status(503).json({ error: 'watch_save_failed', message: 'Mailbox watch could not be saved.' });
    }
  });

  router.delete('/:watchId', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    try {
      const removed = await deleteWatch(ctx.pool, sub, req.params.watchId);
      if (!removed) { res.status(404).json({ error: 'not_found', message: 'Mailbox watch not found.' }); return; }
      res.json({ ok: true, deleted: bounded(req.params.watchId, 64).toLowerCase() });
    } catch (err) {
      ctx.logger?.error?.({ err }, 'Failed to delete mailbox watch');
      res.status(503).json({ error: 'watch_delete_failed', message: 'Mailbox watch could not be deleted.' });
    }
  });

  router.post('/check', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    try {
      const result = await checkCallerWatches(ctx, sub, { days: req.body?.days });
      res.json(result);
    } catch (err) {
      ctx.logger?.error?.({ err }, 'Mailbox watch check failed');
      res.status(503).json({ error: 'watch_check_failed', message: 'Mailbox watch check could not complete.' });
    }
  });

  return router;
}
