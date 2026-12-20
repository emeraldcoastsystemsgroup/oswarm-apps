"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEMO_ONLY = exports.NOT_CONFIRMED = void 0;
exports.dollarsToCents = dollarsToCents;
exports.rowAvailability = rowAvailability;
exports.walmartPriceSource = walmartPriceSource;
const purchasing_routes_1 = require("./purchasing-routes");
/** What a person is told when the Walmart catalog does not confirm the exact item. */
exports.NOT_CONFIRMED = 'The Walmart catalog did not confirm this exact item, so there is no price for it now.';
/** What a person is told when the catalog answered only from its demo rows. */
exports.DEMO_ONLY = 'Walmart did not answer with a live price (only the demo catalog answered), so there is no price for it now.';
/**
 * @description Convert a provider price in dollars to whole cents.
 * @param value - The provider's price.
 * @returns Cents, or null when the value is not a positive finite number.
 */
function dollarsToCents(value) {
    const n = typeof value === 'number' ? value : Number.NaN;
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}
/**
 * @description Read stock from a catalog row. The provider's rows carry no stock today, so this answers
 * `unknown` unless a row states it in Walmart's own words.
 * @param product - The catalog row.
 * @returns The availability claim.
 */
function rowAvailability(product) {
    const stock = typeof product.stock === 'string' ? product.stock.toLowerCase() : '';
    if (stock === 'not available' || product.availableOnline === false)
        return 'out_of_stock';
    if (stock === 'available' || stock === 'limited supply' || stock === 'last few items')
        return 'in_stock';
    return 'unknown';
}
/**
 * @description Build the quote for a confirmed catalog row.
 * @param item - The watched item.
 * @param product - The row whose productId equals the item's.
 * @param now - The check time.
 * @returns The quote.
 */
function walmartQuote(item, product, now) {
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
function walmartPriceSource(run) {
    let rail = null;
    return {
        name: 'walmart',
        retailer: 'walmart',
        locations: false,
        async quote(item, now) {
            rail ??= run(['status']).then((status) => !(status && status.mode === 'not_connected'));
            if (!(await rail))
                return { ok: false, reason: 'unavailable', message: purchasing_routes_1.PURCHASING_NO_RAIL };
            const match = await (0, purchasing_routes_1.lookupCatalogProduct)(run, item.productId, item.title);
            if (!match)
                return { ok: false, reason: 'not_found', message: exports.NOT_CONFIRMED };
            if (match.response?.source !== 'walmart')
                return { ok: false, reason: 'unavailable', message: exports.DEMO_ONLY };
            return { ok: true, quote: walmartQuote(item, match.product, now) };
        },
    };
}
//# sourceMappingURL=price-watch-sources.js.map