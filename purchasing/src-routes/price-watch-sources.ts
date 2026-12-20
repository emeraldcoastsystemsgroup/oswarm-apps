
import { lookupCatalogProduct, PURCHASING_NO_RAIL } from './purchasing-routes';

/** What a price source says about stock: only `in_stock` and `out_of_stock` are claims. */
export type Availability = 'in_stock' | 'out_of_stock' | 'unknown';

/** The exact item a watch follows: its catalog id, the variant the person chose and a title to search by. */
export interface WatchedItem {
  productId: string;
  variant: string;
  title: string;
  location: string | null;
}

/** One verified quote for one exact item. `amountCents` is null when the source names no price. */
export interface PriceQuote {
  productId: string;
  title: string;
  variant: string;
  seller: string | null;
  amountCents: number | null;
  currency: string;
  availability: Availability;
  location: string | null;
  url: string | null;
  checkedAt: string;
}

/** A source's answer: a quote, or why there is none (`not_found`: the catalog does not confirm this exact item). */
export type QuoteAnswer =
  | { ok: true; quote: PriceQuote }
  | { ok: false; reason: 'unavailable' | 'not_found'; message: string };

/** Where a watch's prices come from. `locations` is true only for a source that prices a store or ZIP code. */
export interface PriceSource {
  readonly name: string;
  readonly retailer: string;
  readonly locations: boolean;
  quote(item: WatchedItem, now: Date): Promise<QuoteAnswer>;
}

/** What a person is told when the Walmart catalog does not confirm the exact item. */
export const NOT_CONFIRMED = 'The Walmart catalog did not confirm this exact item, so there is no price for it now.';

/** What a person is told when the catalog answered only from its demo rows. */
export const DEMO_ONLY = 'Walmart did not answer with a live price (only the demo catalog answered), so there is no price for it now.';

/**
 * @description Convert a provider price in dollars to whole cents.
 * @param value - The provider's price.
 * @returns Cents, or null when the value is not a positive finite number.
 */
export function dollarsToCents(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

/**
 * @description Read stock from a catalog row. The provider's rows carry no stock today, so this answers
 * `unknown` unless a row states it in Walmart's own words.
 * @param product - The catalog row.
 * @returns The availability claim.
 */
export function rowAvailability(product: Record<string, unknown>): Availability {
  const stock = typeof product.stock === 'string' ? product.stock.toLowerCase() : '';
  if (stock === 'not available' || product.availableOnline === false) return 'out_of_stock';
  if (stock === 'available' || stock === 'limited supply' || stock === 'last few items') return 'in_stock';
  return 'unknown';
}

/**
 * @description Build the quote for a confirmed catalog row.
 * @param item - The watched item.
 * @param product - The row whose productId equals the item's.
 * @param now - The check time.
 * @returns The quote.
 */
function walmartQuote(item: WatchedItem, product: Record<string, unknown>, now: Date): PriceQuote {
  const url = typeof product.productUrl === 'string' && /^https:\/\//.test(product.productUrl) ? product.productUrl : null;
  const seller = typeof product.seller === 'string' && product.seller.trim() ? product.seller.trim().slice(0, 120) : null;
  return {
    productId: item.productId,
    title: typeof product.title === 'string' && product.title ? product.title.slice(0, 300) : item.title,
    variant: item.variant,
    seller,
    amountCents: dollarsToCents(product.price),
    currency: 'USD',
    availability: rowAvailability(product),
    location: null,
    url,
    checkedAt: now.toISOString(),
  };
}

/**
 * @description The Walmart price source over the request-scoped provider call. It asks `status` once per source (one
 * per request): where the runtime runs no Walmart operations it answers unavailable with Shopping's own no-rail
 * sentence. A demo-catalog answer is never a price.
 * @param run - The provider call bound to the caller (the same call Shopping's search uses).
 * @returns The source.
 */
export function walmartPriceSource(run: (args: string[]) => Promise<any>): PriceSource {
  let rail: Promise<boolean> | null = null;
  return {
    name: 'walmart',
    retailer: 'walmart',
    locations: false,
    async quote(item: WatchedItem, now: Date): Promise<QuoteAnswer> {
      rail ??= run(['status']).then((status) => !(status && status.mode === 'not_connected'));
      if (!(await rail)) return { ok: false, reason: 'unavailable', message: PURCHASING_NO_RAIL };
      const match = await lookupCatalogProduct(run, item.productId, item.title);
      if (!match) return { ok: false, reason: 'not_found', message: NOT_CONFIRMED };
      if (match.response?.source !== 'walmart') return { ok: false, reason: 'unavailable', message: DEMO_ONLY };
      return { ok: true, quote: walmartQuote(item, match.product, now) };
    },
  };
}
