'use strict';

const HANDYMAN_PROJECT_CAP_CENTS = 250000; // strictly under $2,500 aggregate labor + materials
const STANDARD_TAX_BPS = 700; // default 7% commercial / tangible-goods template rate (configure per locality)

const PROHIBITED_PERMIT_PATTERNS = [
  /\b(electrical\s+panel|breaker\s+panel|new\s+circuit|subpanel|rewir(e|ing))\b/i,
  /\b(main\s+plumbing|sewer\s+line|water\s+heater\s+install|gas\s+line|propane\s+line)\b/i,
  /\b(hvac\s+(install|replace|duct)|air\s+conditioner\s+install|roof\s+replace|structural\s+wall|load[- ]bearing)\b/i,
];

const TAXABLE_CATEGORIES = new Set(['nonresidential_cleaning', 'tangible_goods']);

const REVENUE_ROLE_BY_CATEGORY = {
  real_property_repair: 'rev_handyman_labor',
  materials_billed: 'rev_materials_billed',
  rental_turnover_cleaning: 'rev_cleaning_turnover',
  residential_cleaning: 'rev_cleaning_recurring',
  nonresidential_cleaning: 'rev_cleaning_commercial',
};

/** Apply basis points (10000 = 100%) using integer arithmetic, half away from zero. */
function applyBps(cents, bps) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(bps)) {
    throw new RangeError('cents and bps must be safe integers');
  }
  const sign = cents * bps < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(cents * bps) + 5000) / 10000);
}

/** Compute sales tax in cents for a service category under the active compliance pack. */
function salesTaxCents(subtotalCents, serviceCategory, compliancePack = 'US-LOCAL-STANDARD') {
  if (!Number.isSafeInteger(subtotalCents) || subtotalCents < 0) throw new RangeError('subtotal must be non-negative cents');
  if (compliancePack === 'NONE' || compliancePack === 'EXEMPT') return 0;
  return TAXABLE_CATEGORIES.has(serviceCategory) ? applyBps(subtotalCents, STANDARD_TAX_BPS) : 0;
}

/** Map a service category to its business-ledger revenue system role. */
function revenueRoleFor(serviceCategory) {
  return REVENUE_ROLE_BY_CATEGORY[serviceCategory] || 'rev_handyman_labor';
}

/**
 * Evaluate handyman trade compliance (project cap, anti-splitting, permit trades).
 * @param {{ tradePack: string, compliancePack?: string, title?: string, lineDescriptions?: string[], totalCents: number, openPropertyTotalCents?: number }} check
 */
function checkCompliance(check) {
  const errors = [];
  if (check.tradePack !== 'handyman') return { ok: true, errors };
  const pack = check.compliancePack || 'US-LOCAL-STANDARD';
  if (pack === 'NONE' || pack === 'EXEMPT') return { ok: true, errors };
  const combinedText = [check.title || '', ...(check.lineDescriptions || [])].join(' ');
  for (const rx of PROHIBITED_PERMIT_PATTERNS) {
    if (rx.test(combinedText)) {
      errors.push('Trade compliance refusal: permit-required electrical, plumbing/gas, HVAC, roofing or structural work requires a licensed contractor.');
      break;
    }
  }
  if (check.totalCents >= HANDYMAN_PROJECT_CAP_CENTS) {
    errors.push('Handyman scope cap refusal: handyman total (labor + materials) must stay strictly under $2,500.');
  }
  const aggregate = check.totalCents + (check.openPropertyTotalCents || 0);
  if (check.openPropertyTotalCents > 0 && aggregate >= HANDYMAN_PROJECT_CAP_CENTS) {
    errors.push('Anti-splitting refusal: combined open handyman quotes/jobs at this property reach or exceed $2,500.');
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Price one quote option (list of line items with quantity, unit_cents, optional markup_bps).
 * @param {{ key: string, label: string, recommended?: boolean, items: { description: string, kind?: 'labor'|'materials'|'service', quantity: number, unit_cents: number, markup_bps?: number }[] }} option
 * @param {{ serviceCategory: string, compliancePack?: string, depositBps?: number }} ctx
 */
function priceQuoteOption(option, ctx) {
  if (!option || !Array.isArray(option.items) || option.items.length === 0) {
    throw new RangeError('each quote option needs at least one line item');
  }
  let subtotal = 0;
  const pricedItems = option.items.map((item) => {
    const qty = Math.max(1, Math.trunc(Number(item.quantity) || 1));
    const unit = Math.trunc(Number(item.unit_cents) || 0);
    if (unit < 0) throw new RangeError('unit_cents must be non-negative');
    const base = qty * unit;
    const markup = item.kind === 'materials' && item.markup_bps ? applyBps(base, Math.trunc(item.markup_bps)) : 0;
    const lineTotal = base + markup;
    subtotal += lineTotal;
    return { description: String(item.description || '').slice(0, 200), kind: item.kind || 'service', quantity: qty, unit_cents: unit, markup_cents: markup, line_total_cents: lineTotal };
  });
  const tax = salesTaxCents(subtotal, ctx.serviceCategory, ctx.compliancePack);
  const total = subtotal + tax;
  const deposit = applyBps(total, ctx.depositBps ?? 2500);
  return { key: String(option.key || 'standard'), label: String(option.label || 'Standard'), recommended: Boolean(option.recommended), items: pricedItems, subtotal_cents: subtotal, tax_cents: tax, total_cents: total, deposit_cents: deposit };
}

/**
 * Price all Good/Better/Best options and run compliance against the highest option.
 */
function buildQuoteOptions(rawOptions, ctx) {
  const options = rawOptions.map((o) => priceQuoteOption(o, ctx));
  const highest = options.reduce((max, o) => (o.total_cents > max.total_cents ? o : max), options[0]);
  const descriptions = options.flatMap((o) => o.items.map((i) => i.description));
  const compliance = checkCompliance({
    tradePack: ctx.tradePack,
    compliancePack: ctx.compliancePack,
    title: ctx.title,
    lineDescriptions: descriptions,
    totalCents: highest.total_cents,
    openPropertyTotalCents: ctx.openPropertyTotalCents || 0,
  });
  if (!compliance.ok) return { ok: false, errors: compliance.errors };
  const primary = options.find((o) => o.recommended) || options[0];
  return { ok: true, options, primary };
}

module.exports = {
  HANDYMAN_PROJECT_CAP_CENTS,
  STANDARD_TAX_BPS,
  applyBps,
  salesTaxCents,
  revenueRoleFor,
  checkCompliance,
  priceQuoteOption,
  buildQuoteOptions,
};
