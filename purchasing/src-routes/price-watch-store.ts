
import type { Pool } from 'pg';
import { buildOwnerRlsPolicyStatements, runRuntimeSchemaBootstrap } from '@/shared/services/database';
import type { Availability, PriceQuote } from './price-watch-sources';

/** The most active watches one person keeps; each daily check reads at most this many, and a report holds 32. */
export const MAX_WATCHES = 32;

const COLUMNS = `watch_id, user_sub, retailer, product_id, variant, title, seller, target_cents, location, status,
  created_at, stopped_at, last_checked_at, last_verified_at, last_amount_cents, last_currency, last_availability, last_url`;

/** The table, created where the migration has not run yet (the same statement as migration 039). */
export const PRICE_WATCH_TABLE = `
    CREATE TABLE IF NOT EXISTS shop_price_watches (
      watch_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id UUID NOT NULL DEFAULT '00000000-0000-4000-8000-00000000c001',
      user_sub VARCHAR(255) NOT NULL, retailer VARCHAR(40) NOT NULL DEFAULT 'walmart',
      product_id VARCHAR(128) NOT NULL, variant VARCHAR(120) NOT NULL DEFAULT '', title TEXT NOT NULL,
      seller TEXT, target_cents INT CHECK (target_cents IS NULL OR target_cents > 0), location TEXT,
      status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stopped')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      stopped_at TIMESTAMPTZ, last_checked_at TIMESTAMPTZ, last_verified_at TIMESTAMPTZ,
      last_amount_cents INT, last_currency VARCHAR(3), last_availability VARCHAR(20), last_url TEXT,
      UNIQUE (user_sub, retailer, product_id, variant))`;

/** A stored watch as the routes answer it. */
export interface WatchView {
  watchId: string;
  retailer: string;
  productId: string;
  variant: string;
  title: string;
  seller: string | null;
  targetCents: number | null;
  location: string | null;
  status: 'active' | 'stopped';
  createdAt: string;
  stoppedAt: string | null;
  checkedAt: string | null;
  lastVerified: { amountCents: number | null; currency: string; availability: Availability; url: string | null; checkedAt: string } | null;
}

/** What a person asks to watch, already checked. */
export interface WatchRequest {
  productId: string;
  variant: string;
  title: string;
  targetCents: number | null;
  location: string | null;
}

/**
 * @description Create the table and its owner row security where they are missing.
 * @param pool - The package pool.
 */
export async function ensurePriceWatchSchema(pool: Pool): Promise<void> {
  await runRuntimeSchemaBootstrap({
    pool,
    moduleName: 'purchasing price watches',
    statements: [PRICE_WATCH_TABLE, ...buildOwnerRlsPolicyStatements('shop_price_watches', 'user_sub')],
    requirements: [{ table: 'shop_price_watches', columns: ['watch_id', 'tenant_id', 'user_sub', 'retailer', 'product_id', 'variant', 'title', 'status', 'created_at'] }],
  });
}

const iso = (value: unknown): string | null => (value == null ? null : new Date(value as string).toISOString());
const int = (value: unknown): number | null => (value == null ? null : Number(value));

/**
 * @description Shape one stored row for an answer.
 * @param row - A shop_price_watches row.
 * @returns The view.
 */
export function watchView(row: Record<string, unknown>): WatchView {
  const verified = row.last_verified_at != null;
  return {
    watchId: String(row.watch_id),
    retailer: String(row.retailer),
    productId: String(row.product_id),
    variant: String(row.variant ?? ''),
    title: String(row.title),
    seller: (row.seller as string | null) ?? null,
    targetCents: int(row.target_cents),
    location: (row.location as string | null) ?? null,
    status: row.status === 'stopped' ? 'stopped' : 'active',
    createdAt: iso(row.created_at) as string,
    stoppedAt: iso(row.stopped_at),
    checkedAt: iso(row.last_checked_at),
    lastVerified: verified
      ? {
          amountCents: int(row.last_amount_cents),
          currency: String(row.last_currency || 'USD'),
          availability: (row.last_availability as Availability) || 'unknown',
          url: (row.last_url as string | null) ?? null,
          checkedAt: iso(row.last_verified_at) as string,
        }
      : null,
  };
}

/**
 * @description The caller's active watches, the least recently checked first.
 * @param pool - The package pool.
 * @param sub - The caller.
 * @returns At most MAX_WATCHES rows.
 */
export async function activeWatches(pool: Pool, sub: string): Promise<Record<string, unknown>[]> {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS} FROM shop_price_watches WHERE user_sub = $1 AND status = 'active'
     ORDER BY last_checked_at ASC NULLS FIRST, created_at ASC LIMIT ${MAX_WATCHES}`,
    [sub],
  );
  return rows;
}

/**
 * @description The caller's active and stopped watches, active first, bounded to 100 rows.
 * @param pool - The package pool.
 * @param sub - The caller.
 * @returns At most 100 owner-scoped watch rows.
 */
export async function allWatches(pool: Pool, sub: string): Promise<Record<string, unknown>[]> {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS} FROM shop_price_watches WHERE user_sub = $1
     ORDER BY status ASC, last_checked_at ASC NULLS FIRST, created_at DESC LIMIT 100`,
    [sub],
  );
  return rows;
}

/**
 * @description When the caller's watches were last checked (by the daily job or a check they asked for).
 * @param pool - The package pool.
 * @param sub - The caller.
 * @returns The newest check time, or null when none has run.
 */
export async function lastCheck(pool: Pool, sub: string): Promise<string | null> {
  const { rows } = await pool.query('SELECT MAX(last_checked_at) AS at FROM shop_price_watches WHERE user_sub = $1', [sub]);
  return iso(rows[0]?.at);
}

/**
 * @description The caller's watch on this exact item and variant, active or stopped.
 * @param pool - The package pool.
 * @param sub - The caller.
 * @param retailer - The source's retailer.
 * @param want - The request.
 * @returns The row, or null.
 */
export async function findWatch(pool: Pool, sub: string, retailer: string, want: WatchRequest): Promise<Record<string, unknown> | null> {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS} FROM shop_price_watches WHERE user_sub = $1 AND retailer = $2 AND product_id = $3 AND variant = $4`,
    [sub, retailer, want.productId, want.variant],
  );
  return rows[0] ?? null;
}

/**
 * @description How many active watches the caller keeps.
 * @param pool - The package pool.
 * @param sub - The caller.
 * @returns The count.
 */
export async function activeCount(pool: Pool, sub: string): Promise<number> {
  const { rows } = await pool.query(`SELECT COUNT(*)::int AS n FROM shop_price_watches WHERE user_sub = $1 AND status = 'active'`, [sub]);
  return Number(rows[0]?.n || 0);
}

/**
 * @description Keep a new watch, or start a stopped one again with the new request.
 * @param pool - The package pool.
 * @param sub - The caller.
 * @param retailer - The source's retailer.
 * @param want - The request.
 * @param quote - The quote that confirmed the item.
 * @returns The stored row.
 */
export async function keepWatch(pool: Pool, sub: string, retailer: string, want: WatchRequest, quote: PriceQuote): Promise<Record<string, unknown>> {
  const { rows } = await pool.query(
    `INSERT INTO shop_price_watches (user_sub, retailer, product_id, variant, title, seller, target_cents, location)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (user_sub, retailer, product_id, variant) DO UPDATE SET
       title = EXCLUDED.title, seller = EXCLUDED.seller, target_cents = EXCLUDED.target_cents,
       location = EXCLUDED.location, status = 'active', stopped_at = NULL, updated_at = NOW()
     RETURNING ${COLUMNS}`,
    [sub, retailer, want.productId, want.variant, quote.title, quote.seller, want.targetCents, want.location],
  );
  return rows[0];
}

/**
 * @description Record one check of a watch: the time always, the quote only when the source verified one.
 * @param pool - The package pool.
 * @param sub - The caller.
 * @param watchId - The watch.
 * @param at - The check time.
 * @param quote - The verified quote, or null after a refusal.
 * @returns The stored row, or null when the watch is no longer the caller's active watch.
 */
export async function recordCheck(pool: Pool, sub: string, watchId: string, at: string, quote: PriceQuote | null): Promise<Record<string, unknown> | null> {
  const { rows } = quote
    ? await pool.query(
        `UPDATE shop_price_watches SET last_checked_at = $3, last_verified_at = $3, last_amount_cents = $4, last_currency = $5,
           last_availability = $6, last_url = $7, seller = COALESCE($8, seller), updated_at = NOW()
         WHERE watch_id = $1 AND user_sub = $2 AND status = 'active' RETURNING ${COLUMNS}`,
        [watchId, sub, at, quote.amountCents, quote.currency, quote.availability, quote.url, quote.seller],
      )
    : await pool.query(
        `UPDATE shop_price_watches SET last_checked_at = $3, updated_at = NOW()
         WHERE watch_id = $1 AND user_sub = $2 AND status = 'active' RETURNING ${COLUMNS}`,
        [watchId, sub, at],
      );
  return rows[0] ?? null;
}

/**
 * @description Stop the caller's watch. A repeat answers the same stopped time.
 * @param pool - The package pool.
 * @param sub - The caller.
 * @param watchId - The watch.
 * @returns The stored row, or null when the caller has no such watch.
 */
export async function stopWatch(pool: Pool, sub: string, watchId: string): Promise<Record<string, unknown> | null> {
  const { rows } = await pool.query(
    `UPDATE shop_price_watches SET status = 'stopped', stopped_at = COALESCE(stopped_at, NOW()), updated_at = NOW()
     WHERE watch_id = $1 AND user_sub = $2 RETURNING ${COLUMNS}`,
    [watchId, sub],
  );
  return rows[0] ?? null;
}
