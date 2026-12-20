
import { Router, type Request, type Response, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { createChildLogger } from '@/shared/logger';
import { getTrustedServiceUserSub } from '@/shared/middleware/authz';
import { resolveServerOperationCreds } from '@/app/routes/connector-token-broker';
import { runWalmartProviderOperation } from '@/app/routes/provider-operation-clients';
import type { AppContext } from '@/app/composition/app-context';
import { walmartPriceSource, type PriceQuote, type PriceSource, type QuoteAnswer } from './price-watch-sources';
import {
  MAX_WATCHES, activeCount, activeWatches, allWatches, ensurePriceWatchSchema, findWatch, keepWatch, lastCheck, recordCheck,
  stopWatch, watchView, type WatchRequest, type WatchView,
} from './price-watch-store';
import {
  buildWatchExportSnapshot, filterAndSummarizeWatches, parseWatchExportFilters, watchesToCsv,
} from './price-watch-export';

const logger = createChildLogger({ module: 'purchasing-price-watches' });

/** The schedule a person accepts to have their watches checked each morning (oshal-app.yaml). */
export const DAILY_SCHEDULE = {
  id: 'purchasing-price-watch-daily',
  offer: 'Check my watched product prices once each morning',
  time: '08:00 in your time zone',
};

const PRODUCT_ID = /^[A-Za-z0-9._-]{1,64}$/;
const WATCH_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REPORT_BYTES = 28000;

/** The context the routes need; `priceSource` replaces the Walmart source (the package's tests use it). */
export type PriceWatchContext = Pick<AppContext, 'pool'> & { priceSource?: PriceSource };

/** One line of the daily briefing. Field names avoid "key" and "cookie", which the kernel strips from a report. */
export interface WatchReportItem {
  watchId: string;
  title: string;
  productId: string;
  variant: string;
  seller: string | null;
  retailer: string;
  status: 'current' | 'unavailable';
  amountCents: number | null;
  currency: string | null;
  availability: string | null;
  location: string | null;
  checkedAt: string;
  url: string | null;
  targetCents: number | null;
  atOrBelowTarget: boolean | null;
  note: string | null;
  lastVerified: WatchView['lastVerified'];
}

/**
 * @description The admitted caller: the kernel's trusted service subject (a scheduled run as the person), else the
 * signed-in person. A subject in the body or query is never read.
 * @param req - The request.
 * @returns The subject, or null when nobody is admitted.
 */
function callerSub(req: Request): string | null {
  const trusted = getTrustedServiceUserSub(req);
  if (trusted) return trusted;
  const oidc = (req as any).oidc;
  if (!oidc || typeof oidc.isAuthenticated !== 'function' || !oidc.isAuthenticated()) return null;
  const sub = oidc.user?.sub || oidc.user?.oid;
  return sub ? String(sub) : null;
}

/**
 * @description The Walmart source over the caller's request-scoped provider credential (as Shopping's search).
 * @param pool - The package pool.
 * @param sub - The caller.
 * @returns The source.
 */
function walmartFor(pool: Pool, sub: string): PriceSource {
  return walmartPriceSource(async (args: string[]) => {
    const creds = await resolveServerOperationCreds(pool as unknown as never, sub, ['walmart'], 'fixed-server-operation');
    return runWalmartProviderOperation(creds.OSHAL_CRED_WALMART, args);
  });
}

/**
 * @description Read a watch request from the body, or say what is wrong with it.
 * @param body - The request body.
 * @returns The request, or the refusal text.
 */
export function readRequest(body: any): { ok: true; want: WatchRequest } | { ok: false; message: string } {
  const productId = String(body?.productId ?? '').trim();
  if (!PRODUCT_ID.test(productId)) return { ok: false, message: 'productId must be the exact catalog item id from a Shopping result.' };
  const variant = String(body?.variant ?? '').trim();
  if (variant.length > 120) return { ok: false, message: 'variant is at most 120 characters.' };
  const title = String(body?.title ?? '').trim().slice(0, 300);
  let targetCents: number | null = null;
  if (body?.targetPrice != null && body.targetPrice !== '') {
    const dollars = Number(body.targetPrice);
    targetCents = Number.isFinite(dollars) && dollars <= 1_000_000 ? Math.round(dollars * 100) : 0;
    if (targetCents < 1) return { ok: false, message: 'targetPrice is a price in dollars of at least one cent.' };
  }
  const location = body?.location == null ? '' : String(body.location).trim();
  if (location.length > 120) return { ok: false, message: 'location is at most 120 characters.' };
  return { ok: true, want: { productId, variant, title: title || productId, targetCents, location: location || null } };
}

/**
 * @description What the package knows of the daily check: its offer, its default time and when the caller's watches
 * were last checked. Whether the person accepted the schedule is kept by the kernel (the Schedules screen shows it).
 * @param pool - The package pool.
 * @param sub - The caller.
 * @returns The schedule block of an answer.
 */
async function scheduleBlock(pool: Pool, sub: string): Promise<Record<string, unknown>> {
  const lastCheckedAt = await lastCheck(pool, sub);
  const note = lastCheckedAt
    ? `Your watches were last checked at ${lastCheckedAt}. The daily check runs at ${DAILY_SCHEDULE.time} once you accept "${DAILY_SCHEDULE.offer}"; the Schedules screen shows whether it is on.`
    : `No check has run for you yet. Accept "${DAILY_SCHEDULE.offer}" to have your watches checked at ${DAILY_SCHEDULE.time}; the Schedules screen shows whether it is on.`;
  return { ...DAILY_SCHEDULE, lastCheckedAt, note };
}

/**
 * @description Keep a watch for the caller, or answer why not.
 * @param pool - The package pool.
 * @param source - The price source.
 * @param sub - The caller.
 * @param want - The checked request.
 * @returns The status code and body.
 */
export async function createWatch(pool: Pool, source: PriceSource, sub: string, want: WatchRequest): Promise<{ status: number; body: Record<string, unknown> }> {
  if (want.location && !source.locations) {
    return { status: 400, body: { error: 'location_unsupported', message: `The ${source.name} price source does not price a store or ZIP code, so a watch cannot be tied to a location yet.` } };
  }
  const existing = await findWatch(pool, sub, source.retailer, want);
  if (existing && existing.status === 'active') {
    return { status: 200, body: { ok: true, created: false, watch: watchView(existing), schedule: await scheduleBlock(pool, sub) } };
  }
  if ((await activeCount(pool, sub)) >= MAX_WATCHES) {
    return { status: 409, body: { error: 'too_many_watches', message: `You already watch ${MAX_WATCHES} items; stop one before adding another.` } };
  }
  const now = new Date();
  const answer = await source.quote(want, now);
  if (!answer.ok) {
    const status = answer.reason === 'not_found' ? 404 : 503;
    return { status, body: { error: answer.reason === 'not_found' ? 'item_not_confirmed' : 'price_source_unavailable', message: answer.message } };
  }
  const kept = await keepWatch(pool, sub, source.retailer, want, answer.quote);
  const checked = (await recordCheck(pool, sub, String(kept.watch_id), now.toISOString(), answer.quote)) ?? kept;
  return {
    status: 200,
    body: { ok: true, created: !existing, resumed: !!existing, watch: watchView(checked), quote: answer.quote, schedule: await scheduleBlock(pool, sub) },
  };
}

/**
 * @description One report line for one checked watch.
 * @param view - The watch after its check.
 * @param answer - The source's answer.
 * @param at - The check time.
 * @returns The line.
 */
export function reportItem(view: WatchView, answer: QuoteAnswer, at: string): WatchReportItem {
  const quote: PriceQuote | null = answer.ok ? answer.quote : null;
  const last = view.lastVerified;
  const why = answer.ok ? '' : answer.message;
  const unavailable = last
    ? `The current quote is unavailable: ${why} The last verified quote is from ${last.checkedAt}.`
    : `The current quote is unavailable: ${why}`;
  const amount = quote?.amountCents ?? null;
  return {
    watchId: view.watchId, title: quote?.title ?? view.title, productId: view.productId, variant: view.variant,
    seller: quote?.seller ?? view.seller, retailer: view.retailer, status: quote ? 'current' : 'unavailable',
    amountCents: amount, currency: quote?.currency ?? null, availability: quote?.availability ?? null,
    location: quote?.location ?? view.location, checkedAt: at, url: quote?.url ?? null, targetCents: view.targetCents,
    atOrBelowTarget: amount != null && view.targetCents != null ? amount <= view.targetCents : null,
    note: quote ? null : unavailable.replace(/\s+/g, ' ').trim(),
    lastVerified: quote ? null : last,
  };
}

/**
 * @description Quote each of the caller's active watches now and build the bounded report.
 * @param pool - The package pool.
 * @param source - The price source.
 * @param sub - The caller.
 * @param now - The check time.
 * @returns How many were checked and the report (empty when nothing is watched).
 */
export async function checkWatches(pool: Pool, source: PriceSource, sub: string, now: Date = new Date()): Promise<{ checked: number; report: WatchReportItem[] }> {
  const rows = await activeWatches(pool, sub);
  const at = now.toISOString();
  const report: WatchReportItem[] = [];
  for (const row of rows) {
    const view = watchView(row);
    let answer: QuoteAnswer;
    try {
      answer = await source.quote({ productId: view.productId, variant: view.variant, title: view.title, location: view.location }, now);
    } catch (err) {
      logger.warn({ err, watchId: view.watchId }, 'price source refused a watch check');
      answer = { ok: false, reason: 'unavailable', message: `The ${source.name} price source did not answer.` };
    }
    const stored = await recordCheck(pool, sub, view.watchId, at, answer.ok ? answer.quote : null);
    if (!stored) continue;
    const item = reportItem(watchView(stored), answer, at);
    if (JSON.stringify([...report, item]).length > MAX_REPORT_BYTES) break;
    report.push(item);
  }
  return { checked: rows.length, report };
}

/**
 * @description Wrap a handler with the admitted caller and a worded failure.
 * @param fn - The handler body.
 * @returns The Express handler.
 */
function asCaller(fn: (req: Request, res: Response, sub: string) => Promise<void>): RequestHandler {
  return async (req, res) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    try { await fn(req, res, sub); }
    catch (err) {
      logger.error({ err, path: req.path }, 'price watch route failed');
      res.status(503).json({ error: 'price_watch_failed', message: 'Your price watches could not be read or saved just now.' });
    }
  };
}

function setNoStore(res: Response): void {
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
}

function registerWatchExportRoutes(
  router: Router,
  pool: Pool,
  sourceFor: (sub: string) => PriceSource,
): void {
  router.get('/summary', asCaller(async (req, res, sub) => {
    setNoStore(res);
    const parsed = parseWatchExportFilters(req.query as Record<string, unknown>);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error, message: parsed.message }); return; }
    const raw = (await allWatches(pool, sub)).map(watchView);
    const { summary, watches } = filterAndSummarizeWatches(raw, parsed.filters);
    res.json({ summary, watches, filters: parsed.filters, source: sourceFor(sub).name, schedule: await scheduleBlock(pool, sub) });
  }));

  const sendExport = (format: 'csv' | 'json', forceHead: boolean) => asCaller(async (req, res, sub) => {
    setNoStore(res);
    const parsed = parseWatchExportFilters(req.query as Record<string, unknown>);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error, message: parsed.message }); return; }
    const raw = (await allWatches(pool, sub)).map(watchView);
    const { summary, watches } = filterAndSummarizeWatches(raw, parsed.filters);
    const body = format === 'csv'
      ? watchesToCsv(watches)
      : JSON.stringify(buildWatchExportSnapshot(watches, summary, parsed.filters), null, 2);
    res.setHeader('content-type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="shopping-price-watches.${format}"`);
    res.setHeader('content-length', String(Buffer.byteLength(body, 'utf8')));
    if (forceHead || req.method === 'HEAD') { res.status(200).end(); return; }
    res.status(200).send(body);
  });

  if (typeof (router as any).head === 'function') {
    router.head('/export.csv', sendExport('csv', true));
    router.head('/export.json', sendExport('json', true));
  }
  router.get('/export.csv', sendExport('csv', false));
  router.get('/export.json', sendExport('json', false));
}

/**
 * @description Build the /api/purchasing/price-watches router.
 * @param ctx - The package context (its pool; `priceSource` only in the package's tests).
 * @returns The router.
 */
export function createPriceWatchRoutes(ctx: PriceWatchContext): Router {
  const router = Router();
  const pool = ctx.pool as Pool;
  const sourceFor = (sub: string): PriceSource => ctx.priceSource ?? walmartFor(pool, sub);
  ensurePriceWatchSchema(pool).catch((err) => logger.warn({ err }, 'Price watch schema bootstrap deferred'));

  router.get('/', asCaller(async (_req, res, sub) => {
    const watches = (await activeWatches(pool, sub)).map(watchView);
    res.json({ watches, source: sourceFor(sub).name, schedule: await scheduleBlock(pool, sub) });
  }));
  registerWatchExportRoutes(router, pool, sourceFor);
  router.post('/', asCaller(async (req, res, sub) => {
    const read = readRequest(req.body);
    if (!read.ok) { res.status(400).json({ error: 'invalid_watch', message: read.message }); return; }
    const out = await createWatch(pool, sourceFor(sub), sub, read.want);
    res.status(out.status).json(out.body);
  }));
  router.post('/check', asCaller(async (_req, res, sub) => {
    res.json(await checkWatches(pool, sourceFor(sub), sub));
  }));
  router.post('/:watchId/stop', asCaller(async (req, res, sub) => {
    const id = String(req.params.watchId || '');
    const row = WATCH_ID.test(id) ? await stopWatch(pool, sub, id) : null;
    if (!row) { res.status(404).json({ error: 'not_found', message: 'You have no price watch with that id.' }); return; }
    res.json({ ok: true, watch: watchView(row) });
  }));
  return router;
}
