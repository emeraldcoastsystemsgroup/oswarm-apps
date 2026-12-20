/**
 *
 * @module marketing-roi-model
 */

import {
  OPENS_OMITTED_NOTE,
  sanitizeCampaignSlug,
  sanitizeMedium,
} from './marketing-attribution-model';

/** @description Per-channel ROI and multi-touch attribution row. */
export interface ChannelRoiRow {
  channel: string;
  status: 'ok' | 'NO DATA';
  spendCents: number;
  revenueCents: number;
  netCents: number;
  roas: number | null;
  cacCents: number | null;
  visits: number;
  conversions: number;
  signups: number;
  purchases: number;
  activations: number;
  conversionRatePct: number | null;
  firstTouchRevenueCents: number;
  lastTouchRevenueCents: number;
}

/** @description Per-campaign ROI, engagement, and multi-touch attribution row. */
export interface CampaignRoiRow {
  campaignId: string | null;
  campaignSlug: string;
  campaignName: string;
  campaignStatus: string | null;
  status: 'ok' | 'NO DATA';
  spendCents: number;
  revenueCents: number;
  netCents: number;
  roas: number | null;
  cacCents: number | null;
  visits: number;
  conversions: number;
  signups: number;
  purchases: number;
  activations: number;
  delivered: number;
  clicked: number;
  unsubscribed: number;
  bounced: number;
  complained: number;
  conversionRatePct: number | null;
  clickRatePct: number | null;
  firstTouchRevenueCents: number;
  lastTouchRevenueCents: number;
}

/** @description Full channel & campaign ROI report payload. */
export interface AttributionRoiReport {
  opensNote: string;
  window: { from: string | null; to: string | null };
  totals: {
    status: 'ok' | 'NO DATA';
    spendCents: number;
    revenueCents: number;
    netCents: number;
    roas: number | null;
    cacCents: number | null;
    visits: number;
    conversions: number;
    signups: number;
    purchases: number;
    activations: number;
    delivered: number;
    clicked: number;
    conversionRatePct: number | null;
    clickRatePct: number | null;
  };
  channels: ChannelRoiRow[];
  campaigns: CampaignRoiRow[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * @description Parse an optional date or ISO-8601 boundary (`from` starts at 00:00:00.000Z,
 * `to` ends at 23:59:59.999Z when given as `YYYY-MM-DD`).
 */
export function parseDateBoundary(
  raw: unknown,
  endOfDay: boolean,
): { ok: true; iso: string | null; ms: number | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, iso: null, ms: null };
  if (typeof raw !== 'string') return { ok: false, error: 'invalid_date_range' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, iso: null, ms: null };
  const candidate = ISO_DATE_RE.test(trimmed)
    ? `${trimmed}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`
    : trimmed;
  const ms = Date.parse(candidate);
  if (!Number.isFinite(ms)) return { ok: false, error: 'invalid_date_range' };
  return { ok: true, iso: new Date(ms).toISOString(), ms };
}

/** Resolve timestamp in ms from a row across candidate date/timestamp column names. */
function rowTimestampMs(row: Record<string, unknown>, keys: string[]): number | null {
  for (const k of keys) {
    const val = row?.[k];
    if (val === undefined || val === null || val === '') continue;
    const raw = val instanceof Date ? val.toISOString() : String(val).trim();
    const ms = Date.parse(ISO_DATE_RE.test(raw) ? `${raw}T12:00:00.000Z` : raw);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

/** Keep rows falling within an optional [fromMs, toMs] inclusive window. */
export function filterRowsByWindow(
  items: Array<Record<string, unknown>>,
  keys: string[],
  fromMs: number | null,
  toMs: number | null,
): Array<Record<string, unknown>> {
  if (fromMs === null && toMs === null) return items;
  return items.filter((row) => {
    const ts = rowTimestampMs(row, keys);
    if (ts === null) return false;
    if (fromMs !== null && ts < fromMs) return false;
    if (toMs !== null && ts > toMs) return false;
    return true;
  });
}

function round2(n: number): number { return Math.round(n * 100) / 100; }

function computeRatios(spendCents: number, revenueCents: number, visits: number, conversions: number, delivered: number, clicked: number): {
  netCents: number;
  roas: number | null;
  cacCents: number | null;
  conversionRatePct: number | null;
  clickRatePct: number | null;
} {
  return {
    netCents: revenueCents - spendCents,
    roas: spendCents > 0 ? round2(revenueCents / spendCents) : null,
    cacCents: spendCents > 0 && conversions > 0 ? Math.round(spendCents / conversions) : null,
    conversionRatePct: visits > 0 ? round2((conversions / visits) * 100) : null,
    clickRatePct: delivered > 0 ? round2((clicked / delivered) * 100) : null,
  };
}

function emptyChannel(channel: string): ChannelRoiRow {
  return {
    channel, status: 'NO DATA', spendCents: 0, revenueCents: 0, netCents: 0,
    roas: null, cacCents: null, visits: 0, conversions: 0, signups: 0,
    purchases: 0, activations: 0, conversionRatePct: null,
    firstTouchRevenueCents: 0, lastTouchRevenueCents: 0,
  };
}

function emptyCampaignRoi(slug: string, id: string | null, name: string, status: string | null): CampaignRoiRow {
  return {
    campaignId: id, campaignSlug: slug, campaignName: name, campaignStatus: status,
    status: 'NO DATA', spendCents: 0, revenueCents: 0, netCents: 0, roas: null, cacCents: null,
    visits: 0, conversions: 0, signups: 0, purchases: 0, activations: 0,
    delivered: 0, clicked: 0, unsubscribed: 0, bounced: 0, complained: 0,
    conversionRatePct: null, clickRatePct: null,
    firstTouchRevenueCents: 0, lastTouchRevenueCents: 0,
  };
}

function ensureChannel(map: Map<string, ChannelRoiRow>, raw: unknown): ChannelRoiRow {
  const key = sanitizeMedium(raw) ?? 'unattributed';
  let row = map.get(key);
  if (!row) { row = emptyChannel(key); map.set(key, row); }
  return row;
}

function ensureCampaign(map: Map<string, CampaignRoiRow>, slug: string): CampaignRoiRow {
  let row = map.get(slug);
  if (!row) { row = emptyCampaignRoi(slug, null, slug, null); map.set(slug, row); }
  return row;
}

/** Resolve each contact's earliest attributed campaign + channel for first-touch comparison. */
function mapContactFirstTouch(
  conversions: Array<Record<string, unknown>>,
): Map<string, { campaignSlug: string | null; channel: string | null }> {
  const sorted = conversions.slice().sort((a, b) => {
    const ta = rowTimestampMs(a, ['occurred_at', 'occurredAt', 'created_at']) ?? 0;
    const tb = rowTimestampMs(b, ['occurred_at', 'occurredAt', 'created_at']) ?? 0;
    return ta - tb;
  });
  const firstByContact = new Map<string, { campaignSlug: string | null; channel: string | null }>();
  for (const row of sorted) {
    const cid = row?.contact_id ? String(row.contact_id) : '';
    if (!cid || firstByContact.has(cid)) continue;
    const campaignSlug = sanitizeCampaignSlug(row.campaign_slug ?? row.campaignSlug);
    const channel = sanitizeMedium(row.medium ?? row.source);
    if (campaignSlug || channel) firstByContact.set(cid, { campaignSlug, channel });
  }
  return firstByContact;
}

function foldEventsIntoRoi(
  events: Array<Record<string, unknown>>,
  byChannel: Map<string, ChannelRoiRow>,
  byCampaign: Map<string, CampaignRoiRow>,
): number {
  let totalVisits = 0;
  for (const ev of events) {
    if (String(ev?.event || '').toLowerCase() === 'impressions') continue;
    const rawVal = Number(ev?.value ?? 0);
    const val = Number.isFinite(rawVal) && rawVal >= 0 ? round2(rawVal) : 0;
    if (val <= 0) continue;
    totalVisits = round2(totalVisits + val);
    const ch = ensureChannel(byChannel, ev?.medium ?? ev?.source);
    ch.visits = round2(ch.visits + val);
    ch.status = 'ok';
    const slug = sanitizeCampaignSlug(ev?.campaign_slug ?? ev?.campaignSlug);
    if (slug) {
      const c = ensureCampaign(byCampaign, slug);
      c.visits = round2(c.visits + val);
      c.status = 'ok';
    }
  }
  return totalVisits;
}

function foldActualsIntoRoi(
  actuals: Array<Record<string, unknown>>,
  slugById: Map<string, string>,
  byChannel: Map<string, ChannelRoiRow>,
  byCampaign: Map<string, CampaignRoiRow>,
): number {
  let totalSpend = 0;
  for (const act of actuals) {
    const cents = Math.max(0, Math.round(Number(act?.amount_cents ?? act?.amountCents ?? 0) || 0));
    if (cents <= 0) continue;
    totalSpend += cents;
    const ch = ensureChannel(byChannel, act?.channel ?? act?.source);
    ch.spendCents += cents;
    ch.status = 'ok';
    const cid = act?.campaign_id ? String(act.campaign_id) : '';
    const slug = sanitizeCampaignSlug(act?.campaign_slug) ?? (cid ? slugById.get(cid) ?? null : null);
    if (slug) {
      const c = ensureCampaign(byCampaign, slug);
      c.spendCents += cents;
      c.status = 'ok';
    }
  }
  return totalSpend;
}

function foldConversionsIntoRoi(
  conversions: Array<Record<string, unknown>>,
  firstByContact: Map<string, { campaignSlug: string | null; channel: string | null }>,
  byChannel: Map<string, ChannelRoiRow>,
  byCampaign: Map<string, CampaignRoiRow>,
): { total: number; signups: number; purchases: number; activations: number; revenueCents: number } {
  const agg = { total: 0, signups: 0, purchases: 0, activations: 0, revenueCents: 0 };
  for (const conv of conversions) {
    const kind = String(conv?.kind || '').toLowerCase();
    const cents = Math.max(0, Math.round(Number(conv?.amount_cents ?? conv?.amountCents ?? 0) || 0));
    agg.total += 1;
    if (kind === 'signup') agg.signups += 1;
    else if (kind === 'purchase') agg.purchases += 1;
    else if (kind === 'activation') agg.activations += 1;
    agg.revenueCents += cents;

    const lastChKey = sanitizeMedium(conv?.medium ?? conv?.source) ?? 'unattributed';
    const lastSlug = sanitizeCampaignSlug(conv?.campaign_slug ?? conv?.campaignSlug);
    const contactId = conv?.contact_id ? String(conv.contact_id) : '';
    const ft = contactId ? firstByContact.get(contactId) : undefined;
    const firstChKey = ft?.channel ?? lastChKey;
    const firstSlug = ft?.campaignSlug ?? lastSlug;

    const ch = ensureChannel(byChannel, lastChKey);
    ch.conversions += 1;
    if (kind === 'signup') ch.signups += 1;
    else if (kind === 'purchase') ch.purchases += 1;
    else if (kind === 'activation') ch.activations += 1;
    ch.revenueCents += cents;
    ch.lastTouchRevenueCents += cents;
    ch.status = 'ok';
    const ftCh = ensureChannel(byChannel, firstChKey);
    ftCh.firstTouchRevenueCents += cents;
    if (cents > 0) ftCh.status = 'ok';

    if (lastSlug) {
      const c = ensureCampaign(byCampaign, lastSlug);
      c.conversions += 1;
      if (kind === 'signup') c.signups += 1;
      else if (kind === 'purchase') c.purchases += 1;
      else if (kind === 'activation') c.activations += 1;
      c.revenueCents += cents;
      c.lastTouchRevenueCents += cents;
      c.status = 'ok';
    }
    if (firstSlug) {
      const fc = ensureCampaign(byCampaign, firstSlug);
      fc.firstTouchRevenueCents += cents;
      if (cents > 0) fc.status = 'ok';
    }
  }
  return agg;
}

function foldDeliveriesIntoRoi(
  deliveries: Array<Record<string, unknown>>,
  slugById: Map<string, string>,
  byCampaign: Map<string, CampaignRoiRow>,
): { delivered: number; clicked: number } {
  let delivered = 0; let clicked = 0;
  for (const del of deliveries) {
    const isSent = String(del?.status || '').toLowerCase() === 'sent';
    const hasEng = Boolean(del?.clicked_at || del?.bounced_at || del?.complained_at || del?.unsubscribed_at);
    if (!isSent && !hasEng) continue;
    if (isSent) delivered += 1;
    if (del?.clicked_at) clicked += 1;
    const cid = del?.campaign_id ? String(del.campaign_id) : '';
    const slug = sanitizeCampaignSlug(del?.campaign_slug) ?? (cid ? slugById.get(cid) ?? null : null);
    if (!slug) continue;
    const c = ensureCampaign(byCampaign, slug);
    c.status = 'ok';
    if (isSent) c.delivered += 1;
    if (del?.clicked_at) c.clicked += 1;
    if (del?.unsubscribed_at) c.unsubscribed += 1;
    if (del?.bounced_at) c.bounced += 1;
    if (del?.complained_at) c.complained += 1;
  }
  return { delivered, clicked };
}

function finalizeRows(byChannel: Map<string, ChannelRoiRow>, byCampaign: Map<string, CampaignRoiRow>): {
  channels: ChannelRoiRow[];
  campaigns: CampaignRoiRow[];
} {
  const channels = [...byChannel.values()].map((r) => {
    const kpi = computeRatios(r.spendCents, r.revenueCents, r.visits, r.conversions, 0, 0);
    return { ...r, netCents: kpi.netCents, roas: kpi.roas, cacCents: kpi.cacCents, conversionRatePct: kpi.conversionRatePct };
  }).sort((a, b) => b.revenueCents - a.revenueCents || b.spendCents - a.spendCents || a.channel.localeCompare(b.channel));

  const campaigns = [...byCampaign.values()].map((r) => {
    const kpi = computeRatios(r.spendCents, r.revenueCents, r.visits, r.conversions, r.delivered, r.clicked);
    return { ...r, ...kpi };
  }).sort((a, b) => b.revenueCents - a.revenueCents || b.spendCents - a.spendCents || a.campaignSlug.localeCompare(b.campaignSlug));

  return { channels, campaigns };
}

/**
 * @description Build the deterministic per-channel and per-campaign ROI + multi-touch attribution
 * breakdown over recorded spend actuals, traffic, conversions, and messaging deliveries.
 */
export function buildChannelRoiBreakdown(input: {
  campaigns?: Array<Record<string, unknown>>;
  events?: Array<Record<string, unknown>>;
  conversions?: Array<Record<string, unknown>>;
  deliveries?: Array<Record<string, unknown>>;
  actuals?: Array<Record<string, unknown>>;
  fromIso?: string | null;
  toIso?: string | null;
  fromMs?: number | null;
  toMs?: number | null;
}): AttributionRoiReport {
  const fromMs = input.fromMs ?? null;
  const toMs = input.toMs ?? null;
  const byChannel = new Map<string, ChannelRoiRow>();
  const byCampaign = new Map<string, CampaignRoiRow>();
  const slugById = new Map<string, string>();
  for (const camp of Array.isArray(input.campaigns) ? input.campaigns : []) {
    const slug = sanitizeCampaignSlug(camp?.slug);
    if (!slug) continue;
    const cid = camp?.campaign_id ? String(camp.campaign_id) : null;
    if (cid) slugById.set(cid, slug);
    const name = typeof camp?.name === 'string' && camp.name.trim() ? camp.name.trim() : slug;
    byCampaign.set(slug, emptyCampaignRoi(slug, cid, name, typeof camp?.status === 'string' ? camp.status : null));
  }

  const allConversions = Array.isArray(input.conversions) ? input.conversions : [];
  const firstByContact = mapContactFirstTouch(allConversions);
  const events = filterRowsByWindow(Array.isArray(input.events) ? input.events : [], ['ts', 'created_at'], fromMs, toMs);
  const conversions = filterRowsByWindow(allConversions, ['occurred_at', 'occurredAt', 'created_at'], fromMs, toMs);
  const deliveries = filterRowsByWindow(Array.isArray(input.deliveries) ? input.deliveries : [], ['created_at', 'sent_at'], fromMs, toMs);
  const actuals = filterRowsByWindow(Array.isArray(input.actuals) ? input.actuals : [], ['occurred_on', 'occurredOn', 'created_at'], fromMs, toMs);

  const visits = foldEventsIntoRoi(events, byChannel, byCampaign);
  const spendCents = foldActualsIntoRoi(actuals, slugById, byChannel, byCampaign);
  const convAgg = foldConversionsIntoRoi(conversions, firstByContact, byChannel, byCampaign);
  const delAgg = foldDeliveriesIntoRoi(deliveries, slugById, byCampaign);
  const { channels, campaigns } = finalizeRows(byChannel, byCampaign);
  const kpi = computeRatios(spendCents, convAgg.revenueCents, visits, convAgg.total, delAgg.delivered, delAgg.clicked);
  const hasAny = spendCents > 0 || convAgg.total > 0 || visits > 0 || delAgg.delivered > 0;

  return {
    opensNote: OPENS_OMITTED_NOTE,
    window: { from: input.fromIso ?? null, to: input.toIso ?? null },
    totals: {
      status: hasAny ? 'ok' : 'NO DATA',
      spendCents, revenueCents: convAgg.revenueCents,
      visits, conversions: convAgg.total, signups: convAgg.signups,
      purchases: convAgg.purchases, activations: convAgg.activations,
      delivered: delAgg.delivered, clicked: delAgg.clicked,
      ...kpi,
    },
    channels,
    campaigns,
  };
}

/** @description Escape one CSV cell per RFC 4180 and neutralize spreadsheet formula prefixes. */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (FORMULA_PREFIX_RE.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function centsToUsd(cents: number | null): string {
  return cents === null ? 'NO DATA' : (cents / 100).toFixed(2);
}

/** @description Render a formula-safe RFC-4180 CSV export of channel + campaign ROI rows. */
export function renderAttributionRoiCsv(report: AttributionRoiReport): string {
  const header = [
    'scope', 'key', 'label', 'status', 'visits', 'conversions', 'signups', 'purchases',
    'activations', 'delivered', 'clicked', 'spend_usd', 'revenue_usd', 'net_usd',
    'first_touch_revenue_usd', 'last_touch_revenue_usd', 'roas', 'cac_usd', 'conversion_rate_pct',
  ];
  const lines = [header.join(',')];
  const pushRow = (cols: unknown[]) => lines.push(cols.map(sanitizeCsvCell).join(','));

  for (const ch of report.channels) {
    pushRow([
      'channel', ch.channel, ch.channel, ch.status, ch.visits, ch.conversions, ch.signups,
      ch.purchases, ch.activations, '', '', centsToUsd(ch.spendCents), centsToUsd(ch.revenueCents),
      centsToUsd(ch.netCents), centsToUsd(ch.firstTouchRevenueCents), centsToUsd(ch.lastTouchRevenueCents),
      ch.roas === null ? 'NO DATA' : ch.roas.toFixed(2), centsToUsd(ch.cacCents),
      ch.conversionRatePct === null ? 'NO DATA' : ch.conversionRatePct.toFixed(2),
    ]);
  }
  for (const camp of report.campaigns) {
    pushRow([
      'campaign', camp.campaignSlug, camp.campaignName, camp.status, camp.visits, camp.conversions,
      camp.signups, camp.purchases, camp.activations, camp.delivered, camp.clicked,
      centsToUsd(camp.spendCents), centsToUsd(camp.revenueCents), centsToUsd(camp.netCents),
      centsToUsd(camp.firstTouchRevenueCents), centsToUsd(camp.lastTouchRevenueCents),
      camp.roas === null ? 'NO DATA' : camp.roas.toFixed(2), centsToUsd(camp.cacCents),
      camp.conversionRatePct === null ? 'NO DATA' : camp.conversionRatePct.toFixed(2),
    ]);
  }
  const t = report.totals;
  pushRow([
    'total', 'all', 'All recorded', t.status, t.visits, t.conversions, t.signups, t.purchases,
    t.activations, t.delivered, t.clicked, centsToUsd(t.spendCents), centsToUsd(t.revenueCents),
    centsToUsd(t.netCents), '', '', t.roas === null ? 'NO DATA' : t.roas.toFixed(2),
    centsToUsd(t.cacCents), t.conversionRatePct === null ? 'NO DATA' : t.conversionRatePct.toFixed(2),
  ]);
  return `${lines.join('\r\n')}\r\n`;
}
