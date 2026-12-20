'use strict';
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');

/**
 * @description A price source answering from `table[productId]`, which the test may change between checks.
 * @param {Record<string, object|'not_found'|'unavailable'>} table - Quote fields per productId, or a refusal.
 * @param {{ locations?: boolean }} [options] - `locations`: whether the source prices a store or ZIP code.
 * @returns {{ name: string, retailer: string, locations: boolean, table: object, asked: string[], quote: Function }}
 */
function testPriceSource(table, options = {}) {
  const source = {
    name: 'test source', retailer: 'walmart', locations: !!options.locations, table, asked: [],
    async quote(item, now) {
      source.asked.push(item.productId);
      const row = source.table[item.productId];
      if (!row || row === 'not_found') return { ok: false, reason: 'not_found', message: 'The test source does not list this exact item.' };
      if (row === 'unavailable') return { ok: false, reason: 'unavailable', message: 'The test source did not answer.' };
      return {
        ok: true,
        quote: {
          productId: item.productId, title: row.title || item.title, variant: item.variant, seller: row.seller ?? null,
          amountCents: row.amountCents ?? null, currency: 'USD', availability: row.availability || 'unknown',
          location: item.location, url: row.url ?? null, checkedAt: now.toISOString(),
        },
      };
    },
  };
  return source;
}

/**
 * @description Load a compiled route module of this package, its relative imports loaded the same way.
 * @param {string} name - The module name under routes/ (no extension).
 * @param {{ express: object, pool?: object, provider?: { run: Function } }} seams - The runtime seams.
 * @returns {object} The module's exports.
 */
function loadCompiled(name, seams) {
  const loaded = seams.loaded || (seams.loaded = {});
  if (loaded[name]) return loaded[name];
  const file = path.join(PKG, 'routes', `${name}.js`);
  const mod = { exports: {} };
  loaded[name] = mod.exports;
  const stubs = {
    express: seams.express,
    path, crypto: require('node:crypto'),
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/shared/middleware/authz': { getTrustedServiceUserSub: () => undefined },
    '@/shared/services/database': {
      buildOwnerRlsPolicyStatements: () => [],
      runRuntimeSchemaBootstrap: async () => {},
    },
    '@/app/routes/connector-token-broker': { resolveServerOperationCreds: async () => ({ OSHAL_CRED_WALMART: 'request-credential' }) },
    '@/app/routes/provider-operation-clients': {
      runWalmartProviderOperation: async (_cred, args) => (seams.provider ? seams.provider.run(args) : { mode: 'not_connected' }),
    },
    '@/app/routes/concierge-reply': { cleanConciergeReply: (t) => t },
  };
  const shim = (request) => {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    if (/^\.\/[a-z-]+$/.test(request)) return loadCompiled(request.slice(2), seams);
    throw new Error(`unexpected require in ${name}.js: ${request}`);
  };
  new Function('require', 'module', 'exports', '__filename', '__dirname', fs.readFileSync(file, 'utf8'))(shim, mod, mod.exports, file, path.dirname(file));
  loaded[name] = mod.exports;
  return mod.exports;
}

module.exports = { PKG, testPriceSource, loadCompiled };
