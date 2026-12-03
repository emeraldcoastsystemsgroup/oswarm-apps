/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Index the signed-in person's Slack feed through kernel-held credentials and the package's durable index.
 */
import type { AppContext } from '@/app/composition/app-context';

const SLACK = 'https://slack.com/api/';
type Fields = Record<string, unknown>;
type FeedSettings = { maxChannels: number; perChannel: number };
type Message = { channelId: string; channel: string; type: string; userId: string | null; user: string | null;
  text: string; ts: string; time: string };
type NativeContext = AppContext & { intent?(name: string, input: Fields): Promise<Fields> };

export const nativeSlack = (): boolean => process.env.OSHAL_EGRESS === 'kernel';
const object = (value: unknown): Fields => value && typeof value === 'object' ? value as Fields : {};
const list = (value: unknown): Fields[] => Array.isArray(value) ? value.map(object) : [];
const text = (value: unknown, size: number): string => typeof value === 'string' ? value.slice(0, size) : '';

export async function hasNativeSlack(ctx: NativeContext): Promise<boolean> {
  const metadata = await ctx.intent?.('connectors.metadata', {});
  if (!Array.isArray(metadata?.connections)) throw new Error('Slack connection status is unavailable.');
  return list(metadata.connections).some(row => row.provider === 'slack' && row.revoked !== true && row.shared !== true &&
    (row.expires_at_ms == null || Number(row.expires_at_ms) > Date.now() || row.renewable === true));
}

class SlackFailure extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function slackGet(method: string, params: Record<string, string>): Promise<Fields> {
  const url = SLACK + method + '?' + new URLSearchParams(params).toString();
  const response = await fetch(url);
  if (response.status === 429) throw new SlackFailure(429, 'Slack is limiting requests. Try again later.');
  if (!response.ok) throw new SlackFailure(502, `Slack returned HTTP ${response.status}.`);
  const body = object(await response.json());
  if (body.ok) return body;
  if (['invalid_auth', 'token_revoked', 'account_inactive', 'not_authed'].includes(String(body.error))) {
    throw new SlackFailure(409, 'Reconnect Slack on Connections, then sync again.');
  }
  if (['not_in_channel', 'channel_not_found'].includes(String(body.error))) {
    throw new SlackFailure(403, 'Slack did not admit this conversation.');
  }
  throw new SlackFailure(502, body.error === 'missing_scope'
    ? 'Slack did not grant the feed read permissions. Review the Slack connection.' : 'Slack refused the feed read.');
}

async function conversations(maxChannels: number): Promise<Fields[]> {
  const result = new Map<string, Fields>();
  const seen = new Set<string>();
  let cursor = '';
  do {
    seen.add(cursor);
    const page = await slackGet('users.conversations', {
      types: 'public_channel,private_channel,im,mpim', exclude_archived: 'true', limit: '200', cursor,
    });
    for (const channel of list(page.channels)) {
      const id = text(channel.id, 64);
      if (id) result.set(id, channel);
    }
    cursor = text(object(page.response_metadata).next_cursor, 300);
  } while (cursor && !seen.has(cursor) && seen.size < 5 && result.size < maxChannels);
  return Array.from(result.values()).slice(0, maxChannels);
}

function message(channel: Fields, row: Fields): Message | null {
  if (row.subtype && row.subtype !== 'thread_broadcast') return null;
  const ts = text(row.ts, 64);
  if (!/^\d{1,12}(?:\.\d{1,9})?$/.test(ts)) return null;
  const date = new Date(Number(ts) * 1000);
  const body = text(row.text, 4000);
  if (!body.trim() || !Number.isFinite(date.getTime())) return null;
  const channelId = text(channel.id, 64);
  const userId = text(row.user, 64) || null;
  const type = channel.is_im ? 'im' : channel.is_mpim ? 'mpim' : channel.is_private ? 'private' : 'channel';
  return { channelId, channel: text(channel.name, 300) || (type === 'im' ? `DM · ${text(channel.user, 64) || channelId}` : channelId),
    type, userId, user: userId, text: body, ts, time: date.toISOString() };
}

async function saveChannel(ctx: AppContext, subject: string, messages: Message[]): Promise<number> {
  if (!messages.length) return 0;
  const unique = Array.from(new Map(messages.map(row => [row.ts, row])).values());
  const result = await ctx.pool.query(`INSERT INTO feed_messages
    (user_sub, source, channel_id, channel_name, channel_type, author_id, author_name, text, ts, posted_at)
    SELECT $1, 'slack', rows."channelId", rows.channel, rows.type, rows."userId", rows."user", rows.text, rows.ts, rows.time
    FROM jsonb_to_recordset($2::jsonb) AS rows("channelId" text, channel text, type text, "userId" text,
      "user" text, text text, ts text, time timestamptz)
    ON CONFLICT (user_sub, source, channel_id, ts) DO UPDATE
    SET text = EXCLUDED.text, channel_name = EXCLUDED.channel_name, author_name = EXCLUDED.author_name`,
  [subject, JSON.stringify(unique)]);
  return result.rowCount ?? 0;
}

async function nameAuthors(messages: Message[], names: Map<string, string>): Promise<void> {
  for (const id of new Set(messages.flatMap(row => row.userId ? [row.userId] : []))) {
    if (names.has(id) || names.size >= 24) continue;
    names.set(id, id);
    try {
      const info = object((await slackGet('users.info', { user: id })).user);
      const name = text(object(info.profile).display_name, 200) || text(info.real_name, 200) || text(info.name, 200);
      if (name) names.set(id, name);
    } catch { /* User details are optional. The feed can still display the exact message and Slack user ID. */ }
  }
  for (const row of messages) if (row.userId) row.user = names.get(row.userId) || row.userId;
}

const active = new Map<string, Promise<{ stored: number; skipped: number }>>();

async function runSync(ctx: AppContext, subject: string, settings: FeedSettings): Promise<{ stored: number; skipped: number }> {
  let stored = 0;
  let skipped = 0;
  let scanned = 0;
  const names = new Map<string, string>();
  const channels = await conversations(settings.maxChannels);
  for (const channel of channels) {
    try {
      const reply = await slackGet('conversations.history', {
        channel: text(channel.id, 64), limit: String(settings.perChannel),
      });
      if (!Array.isArray(reply.messages)) throw new SlackFailure(502, 'Slack did not return a message list.');
      const rows = list(reply.messages).slice(0, settings.perChannel).map(row => message(channel, row))
        .filter((row): row is Message => row !== null);
      await nameAuthors(rows, names);
      stored += await saveChannel(ctx, subject, rows);
      scanned++;
    } catch (error) {
      if (!(error instanceof SlackFailure) || error.status !== 403) throw error;
      skipped++;
    }
  }
  if (skipped && !scanned) throw new SlackFailure(403, 'Slack did not admit any of the selected conversations.');
  await ctx.pool.query(`INSERT INTO feed_settings (user_sub, last_synced_at, updated_at) VALUES ($1, NOW(), NOW())
    ON CONFLICT (user_sub) DO UPDATE SET last_synced_at = NOW(), updated_at = NOW()`, [subject]);
  return { stored, skipped };
}

export async function indexNativeSlack(ctx: AppContext, subject: string, settings: FeedSettings): Promise<{ stored: number; skipped: number }> {
  const existing = active.get(subject);
  if (existing) return existing;
  const sync = runSync(ctx, subject, settings);
  active.set(subject, sync);
  try { return await sync; } finally { active.delete(subject); }
}

export function slackFailure(error: unknown): { status: number; detail: string } {
  if (error instanceof SlackFailure) return { status: error.status, detail: error.message };
  return { status: 502, detail: 'Slack could not finish syncing. Previously indexed messages are still available.' };
}
