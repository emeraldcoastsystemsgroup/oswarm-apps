
export interface FeedMessageItem {
  channelId: string;
  channel: string;
  type: string;
  userId?: string | null;
  user?: string | null;
  text: string;
  ts: string;
  time: string;
  sentiment: number | null;
  sentimentLabel: string | null;
}

export interface FeedFilter {
  channel: string;
  type: 'all' | 'channel' | 'dm';
  mood: 'all' | 'positive' | 'neutral' | 'negative';
  q: string;
  limit: number;
}

export interface FeedMoodCounts {
  positive: number;
  neutral: number;
  negative: number;
  unscored: number;
}

export interface FeedChannelSummaryItem {
  channel: string;
  type: 'channel' | 'dm';
  messageCount: number;
  authorCount: number;
  moodCounts: FeedMoodCounts;
  latestMessageAt: string | null;
}

export interface FeedSummaryPayload {
  exportedAt: string;
  lastSyncedAt: string | null;
  filter: {
    channel: string | null;
    type: 'all' | 'channel' | 'dm';
    mood: 'all' | 'positive' | 'neutral' | 'negative';
    q: string | null;
  };
  summary: {
    messageCount: number;
    channelCount: number;
    dmCount: number;
    channelMessageCount: number;
    authorCount: number;
    moodCounts: FeedMoodCounts;
  };
  channels: FeedChannelSummaryItem[];
}

export interface FeedVoiceSummaryItem {
  author: string;
  messageCount: number;
  channelCount: number;
  dmCount: number;
  channelMessageCount: number;
  moodCounts: FeedMoodCounts;
  latestMessageAt: string | null;
}

export interface FeedVoicesSummaryPayload {
  schema: 'feeds-voices-summary.v1';
  exportedAt: string;
  lastSyncedAt: string | null;
  filter: {
    channel: string | null;
    type: 'all' | 'channel' | 'dm';
    mood: 'all' | 'positive' | 'neutral' | 'negative';
    q: string | null;
  };
  summary: {
    messageCount: number;
    voiceCount: number;
    channelCount: number;
    dmCount: number;
    channelMessageCount: number;
    moodCounts: FeedMoodCounts;
  };
  voices: FeedVoiceSummaryItem[];
}

const ALLOWED_FILTER_KEYS = new Set(['channel', 'type', 'mood', 'q', 'limit']);
const DM_TYPES = new Set(['im', 'mpim', 'dm']);

/** @description Escape an RFC 4180 CSV field and neutralize leading spreadsheet formula characters. */
export function csvCell(value: unknown): string {
  let text = String(value ?? '').replace(/\0/g, '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** @description Strip Slack angle-bracket tokens into readable plain text. */
export function cleanSlackMarkup(text: unknown): string {
  return String(text ?? '')
    .replace(/<@[^>]+>/g, '@someone')
    .replace(/<#[^|>]+\|([^>]+)>/g, '#$1')
    .replace(/<([^|>]+)\|([^>]+)>/g, '$2')
    .replace(/<(https?:[^>]+)>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** @description Derive honest mood word from numeric score or stored label, or empty when unscored. */
export function moodWord(msg: Pick<FeedMessageItem, 'sentiment' | 'sentimentLabel'>): 'positive' | 'neutral' | 'negative' | '' {
  if (typeof msg.sentiment === 'number' && Number.isFinite(msg.sentiment)) {
    if (msg.sentiment > 0.15) return 'positive';
    if (msg.sentiment < -0.15) return 'negative';
    return 'neutral';
  }
  const label = String(msg.sentimentLabel || '').trim().toLowerCase();
  if (label === 'positive' || label === 'neutral' || label === 'negative') return label;
  return '';
}

function parseBoundedText(raw: unknown, max: number): string {
  if (raw == null || raw === '') return '';
  if (typeof raw !== 'string' || raw.length > max) throw new Error('invalid_feed_filter');
  return raw.trim();
}

/** @description Parse and validate optional feed filter query parameters. */
export function parseFeedFilter(
  query: Record<string, unknown>,
  opts: { defaultLimit?: number; maxLimit?: number; strictKeys?: boolean } = {},
): FeedFilter {
  const defaultLimit = opts.defaultLimit ?? 200;
  const maxLimit = opts.maxLimit ?? 500;
  for (const k of Object.keys(query || {})) {
    if (opts.strictKeys !== false && !ALLOWED_FILTER_KEYS.has(k)) throw new Error('invalid_feed_filter');
    if (Array.isArray(query[k])) throw new Error('invalid_feed_filter');
  }
  const typeRaw = String(query?.type ?? 'all').trim().toLowerCase() || 'all';
  if (typeRaw !== 'all' && typeRaw !== 'channel' && typeRaw !== 'dm') throw new Error('invalid_feed_filter');
  const moodRaw = String(query?.mood ?? 'all').trim().toLowerCase() || 'all';
  if (moodRaw !== 'all' && moodRaw !== 'positive' && moodRaw !== 'neutral' && moodRaw !== 'negative') {
    throw new Error('invalid_feed_filter');
  }
  const rawLimit = query?.limit;
  let limit = defaultLimit;
  if (rawLimit != null && rawLimit !== '') {
    const parsed = parseInt(String(rawLimit), 10);
    if (!Number.isFinite(parsed) || parsed < 1) throw new Error('invalid_feed_filter');
    limit = Math.min(maxLimit, Math.max(1, parsed));
  }
  return {
    channel: parseBoundedText(query?.channel, 120),
    type: typeRaw,
    mood: moodRaw,
    q: parseBoundedText(query?.q, 120),
    limit,
  };
}

/** @description Filter indexed feed messages by channel, conversation type, mood, and keyword. */
export function filterFeedMessages(messages: FeedMessageItem[], filter: Partial<FeedFilter> = {}): FeedMessageItem[] {
  const channel = String(filter.channel || '').trim().toLowerCase();
  const type = filter.type || 'all';
  const mood = filter.mood || 'all';
  const q = String(filter.q || '').trim().toLowerCase();
  return (messages || []).filter((m) => {
    if (channel && String(m.channel || '').toLowerCase() !== channel && String(m.channelId || '').toLowerCase() !== channel) return false;
    const isDm = DM_TYPES.has(String(m.type || '').toLowerCase());
    if (type === 'dm' && !isDm) return false;
    if (type === 'channel' && isDm) return false;
    if (mood !== 'all' && moodWord(m) !== mood) return false;
    if (!q) return true;
    const hay = [m.channel, m.user, cleanSlackMarkup(m.text)].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });
}

/** @description Serialize filtered messages into formula-safe RFC 4180 CSV with CRLF endings. */
export function messagesToCsv(messages: FeedMessageItem[]): string {
  const lines = ['Posted At,Channel,Type,Author,Mood,Sentiment Score,Message'];
  for (const m of messages || []) {
    const score = typeof m.sentiment === 'number' && Number.isFinite(m.sentiment) ? m.sentiment.toFixed(3) : '';
    const kind = DM_TYPES.has(String(m.type || '').toLowerCase()) ? 'DM' : 'Channel';
    lines.push([
      csvCell(m.time || ''),
      csvCell(m.channel || m.channelId || ''),
      csvCell(kind),
      csvCell(m.user || 'unknown'),
      csvCell(moodWord(m) || 'unscored'),
      score,
      csvCell(cleanSlackMarkup(m.text)),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Build a credential-free structured JSON digest over the caller's filtered messages. */
export function buildFeedDigestPayload(
  messages: FeedMessageItem[],
  meta: { filter: Partial<FeedFilter>; lastSyncedAt: string | null; now?: string },
) {
  const byChannel = new Map<string, number>();
  const authors = new Set<string>();
  const moodCounts = { positive: 0, neutral: 0, negative: 0, unscored: 0 };
  const safeMessages = (messages || []).map((m) => {
    const ch = String(m.channel || m.channelId || '');
    byChannel.set(ch, (byChannel.get(ch) || 0) + 1);
    if (m.user) authors.add(String(m.user));
    const mw = moodWord(m);
    if (mw) moodCounts[mw] += 1;
    else moodCounts.unscored += 1;
    return {
      channel: ch,
      type: DM_TYPES.has(String(m.type || '').toLowerCase()) ? 'dm' : 'channel',
      author: String(m.user || 'unknown'),
      postedAt: String(m.time || ''),
      mood: mw || null,
      sentiment: typeof m.sentiment === 'number' && Number.isFinite(m.sentiment) ? m.sentiment : null,
      text: cleanSlackMarkup(m.text),
    };
  });
  const topChannels = Array.from(byChannel.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([channel, count]) => ({ channel, count }));
  return {
    exportedAt: meta.now || new Date().toISOString(),
    lastSyncedAt: meta.lastSyncedAt || null,
    filter: {
      channel: meta.filter.channel || null,
      type: meta.filter.type || 'all',
      mood: meta.filter.mood || 'all',
      q: meta.filter.q || null,
    },
    summary: {
      messageCount: safeMessages.length,
      channelCount: byChannel.size,
      authorCount: authors.size,
      moodCounts,
    },
    topChannels,
    messages: safeMessages,
  };
}

interface ChannelBucket {
  channel: string;
  type: 'channel' | 'dm';
  messageCount: number;
  authors: Set<string>;
  moodCounts: FeedMoodCounts;
  latestMessageAt: string | null;
  latestMs: number;
}

function emptyMoodCounts(): FeedMoodCounts {
  return { positive: 0, neutral: 0, negative: 0, unscored: 0 };
}

function addMood(counts: FeedMoodCounts, mood: 'positive' | 'neutral' | 'negative' | ''): void {
  if (mood) counts[mood] += 1;
  else counts.unscored += 1;
}

function recordChannelMessage(buckets: Map<string, ChannelBucket>, msg: FeedMessageItem): { isDm: boolean; mood: 'positive' | 'neutral' | 'negative' | '' } {
  const channel = String(msg.channel || msg.channelId || 'unknown');
  const isDm = DM_TYPES.has(String(msg.type || '').toLowerCase());
  const mood = moodWord(msg);
  let bucket = buckets.get(channel);
  if (!bucket) {
    bucket = { channel, type: isDm ? 'dm' : 'channel', messageCount: 0, authors: new Set(), moodCounts: emptyMoodCounts(), latestMessageAt: null, latestMs: -Infinity };
    buckets.set(channel, bucket);
  }
  if (isDm) bucket.type = 'dm';
  bucket.messageCount += 1;
  if (msg.user) bucket.authors.add(String(msg.user));
  addMood(bucket.moodCounts, mood);
  const tsMs = Date.parse(String(msg.time || ''));
  if (Number.isFinite(tsMs) && tsMs >= bucket.latestMs) {
    bucket.latestMs = tsMs;
    bucket.latestMessageAt = String(msg.time);
  }
  return { isDm, mood };
}

/** @description Aggregate filtered feed messages into per-channel volume, author, and mood counts. */
export function summarizeFeedChannels(
  messages: FeedMessageItem[],
  meta: { filter: Partial<FeedFilter>; lastSyncedAt: string | null; now?: string },
): FeedSummaryPayload {
  const buckets = new Map<string, ChannelBucket>();
  const authors = new Set<string>();
  const moodCounts = emptyMoodCounts();
  let dmCount = 0;
  let channelMessageCount = 0;
  for (const msg of messages || []) {
    const { isDm, mood } = recordChannelMessage(buckets, msg);
    if (isDm) dmCount += 1;
    else channelMessageCount += 1;
    if (msg.user) authors.add(String(msg.user));
    addMood(moodCounts, mood);
  }
  const channels: FeedChannelSummaryItem[] = Array.from(buckets.values())
    .sort((a, b) => b.messageCount - a.messageCount || a.channel.localeCompare(b.channel))
    .map((b) => ({
      channel: b.channel,
      type: b.type,
      messageCount: b.messageCount,
      authorCount: b.authors.size,
      moodCounts: b.moodCounts,
      latestMessageAt: b.latestMessageAt,
    }));
  return {
    exportedAt: meta.now || new Date().toISOString(),
    lastSyncedAt: meta.lastSyncedAt || null,
    filter: {
      channel: meta.filter.channel || null,
      type: meta.filter.type || 'all',
      mood: meta.filter.mood || 'all',
      q: meta.filter.q || null,
    },
    summary: {
      messageCount: (messages || []).length,
      channelCount: channels.length,
      dmCount,
      channelMessageCount,
      authorCount: authors.size,
      moodCounts,
    },
    channels,
  };
}

/** @description Serialize a channel activity summary into formula-safe RFC 4180 CSV with CRLF endings. */
export function channelSummaryToCsv(payload: FeedSummaryPayload): string {
  const lines = ['Channel,Type,Messages,Authors,Positive,Neutral,Negative,Unscored,Latest Message At'];
  for (const item of payload.channels || []) {
    lines.push([
      csvCell(item.channel),
      csvCell(item.type === 'dm' ? 'DM' : 'Channel'),
      String(item.messageCount),
      String(item.authorCount),
      String(item.moodCounts.positive),
      String(item.moodCounts.neutral),
      String(item.moodCounts.negative),
      String(item.moodCounts.unscored),
      csvCell(item.latestMessageAt || ''),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Wrap a channel activity summary in a schema-versioned JSON attachment payload. */
export function buildChannelsJsonExport(payload: FeedSummaryPayload): Record<string, unknown> {
  return {
    schema: 'feeds-channels-export.v1',
    exportedAt: payload.exportedAt,
    lastSyncedAt: payload.lastSyncedAt,
    filter: payload.filter,
    summary: payload.summary,
    channels: payload.channels,
  };
}

interface VoiceBucket {
  author: string;
  messageCount: number;
  channels: Set<string>;
  dmCount: number;
  channelMessageCount: number;
  moodCounts: FeedMoodCounts;
  latestMessageAt: string | null;
  latestMs: number;
}

/** @description Aggregate filtered feed messages into per-author (top voices) volume, channel spread, and mood counts without exposing user IDs or tokens. */
export function summarizeFeedVoices(
  messages: FeedMessageItem[],
  meta: { filter: Partial<FeedFilter>; lastSyncedAt: string | null; now?: string },
): FeedVoicesSummaryPayload {
  const buckets = new Map<string, VoiceBucket>();
  const allChannels = new Set<string>();
  const moodCounts = emptyMoodCounts();
  let dmCount = 0;
  let channelMessageCount = 0;
  for (const msg of messages || []) {
    const author = String(msg.user || 'unknown').trim() || 'unknown';
    const channel = String(msg.channel || msg.channelId || 'unknown');
    const isDm = DM_TYPES.has(String(msg.type || '').toLowerCase());
    const mood = moodWord(msg);
    allChannels.add(channel);
    if (isDm) dmCount += 1;
    else channelMessageCount += 1;
    addMood(moodCounts, mood);
    let bucket = buckets.get(author);
    if (!bucket) {
      bucket = {
        author,
        messageCount: 0,
        channels: new Set(),
        dmCount: 0,
        channelMessageCount: 0,
        moodCounts: emptyMoodCounts(),
        latestMessageAt: null,
        latestMs: -Infinity,
      };
      buckets.set(author, bucket);
    }
    bucket.messageCount += 1;
    bucket.channels.add(channel);
    if (isDm) bucket.dmCount += 1;
    else bucket.channelMessageCount += 1;
    addMood(bucket.moodCounts, mood);
    const tsMs = Date.parse(String(msg.time || ''));
    if (Number.isFinite(tsMs) && tsMs >= bucket.latestMs) {
      bucket.latestMs = tsMs;
      bucket.latestMessageAt = String(msg.time);
    }
  }
  const voices: FeedVoiceSummaryItem[] = Array.from(buckets.values())
    .sort((a, b) => b.messageCount - a.messageCount || a.author.localeCompare(b.author))
    .map((b) => ({
      author: b.author,
      messageCount: b.messageCount,
      channelCount: b.channels.size,
      dmCount: b.dmCount,
      channelMessageCount: b.channelMessageCount,
      moodCounts: b.moodCounts,
      latestMessageAt: b.latestMessageAt,
    }));
  return {
    schema: 'feeds-voices-summary.v1',
    exportedAt: meta.now || new Date().toISOString(),
    lastSyncedAt: meta.lastSyncedAt || null,
    filter: {
      channel: meta.filter.channel || null,
      type: meta.filter.type || 'all',
      mood: meta.filter.mood || 'all',
      q: meta.filter.q || null,
    },
    summary: {
      messageCount: (messages || []).length,
      voiceCount: voices.length,
      channelCount: allChannels.size,
      dmCount,
      channelMessageCount,
      moodCounts,
    },
    voices,
  };
}

/** @description Serialize a top-voices activity summary into formula-safe RFC 4180 CSV with CRLF endings. */
export function voicesSummaryToCsv(payload: FeedVoicesSummaryPayload): string {
  const lines = ['Author,Messages,Channels,Channel Messages,DM Messages,Positive,Neutral,Negative,Unscored,Latest Message At'];
  for (const item of payload.voices || []) {
    lines.push([
      csvCell(item.author),
      String(item.messageCount),
      String(item.channelCount),
      String(item.channelMessageCount),
      String(item.dmCount),
      String(item.moodCounts.positive),
      String(item.moodCounts.neutral),
      String(item.moodCounts.negative),
      String(item.moodCounts.unscored),
      csvCell(item.latestMessageAt || ''),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
