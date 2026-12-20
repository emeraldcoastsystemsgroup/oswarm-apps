'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const gbp = require('../lib/growth-gbp');
const ps = require('../lib/growth-phone-site');
const ads = require('../lib/growth-ads');

test('gbp: builds valid Service-Area Business v1 payload and refuses unlicensed contractor claim', () => {
  const valid = gbp.buildGbpLocationPayload({ ...gbp.SEED_GBP_LOCATIONS[0], phone_e164: '+15550100142' });
  assert.equal(valid.ok, true);
  assert.equal(valid.payload.serviceArea.businessType, 'CUSTOMER_LOCATION_ONLY');
  assert.equal(valid.payload.categories.primaryCategory.name, 'gcid:handyman');
  assert.ok(valid.payload.serviceArea.places.placeInfos.some((p) => p.placeName === 'Harborview, US'));

  const missingPhone = gbp.buildGbpLocationPayload({ ...gbp.SEED_GBP_LOCATIONS[0], phone_e164: '' });
  assert.equal(missingPhone.ok, false);

  const badClaim = gbp.buildGbpLocationPayload({ ...gbp.SEED_GBP_LOCATIONS[0], phone_e164: '+15550100142', description: 'We are a licensed general contractor in Harborview.' });
  assert.equal(badClaim.ok, false);
  assert.match(badClaim.errors[0], /licensed contractor/i);
});

test('phone & site publisher: formats live site-config.json and escapes flyer HTML', () => {
  const spec = ps.buildTwilioProvisionSpec({ business_slug: 'sample-handyman', area_code: '555', monthly_cents: 115 });
  assert.match(spec.searchEndpoint, /AreaCode=555/);

  const cfg = ps.buildPublishedSiteConfig([{ slug: 'sample-handyman', display_name: 'Harborview Handyman', phone_number: '+15552694400' }], [], 'live');
  assert.equal(cfg.mode, 'live');
  assert.equal(cfg.businesses.handyman.phone_display, '(555) 269-4400');
  assert.equal(cfg.businesses.handyman.phone_status, 'published_live');
  assert.equal(cfg.businesses.cleaning.phone_status, 'placeholder_awaiting_local_number');

  const html = ps.renderLocalFlyerHtml({ ...cfg.businesses.handyman, display_name: '<script>x</script>' }, 'local-test');
  assert.ok(!html.includes('<script>'));
  assert.match(html, /utm_campaign=local-test/);
});

test('ads ROAS: computes CPL, CPA, ROAS and pause/scale recommendations in integer math', () => {
  const report = ads.computeChannelRoas([
    { id: 'c1', business_slug: 'sample-handyman', channel: 'google_lsa', name: 'LSA', status: 'active', spent_cents: 10000, leads_count: 4, booked_count: 2, revenue_cents: 52000 },
    { id: 'c2', business_slug: 'sample-cleaning', channel: 'meta_local', name: 'Meta', status: 'active', spent_cents: 12000, leads_count: 0, booked_count: 0, revenue_cents: 0 },
  ]);
  assert.equal(report.rows[0].cpl_cents, 2500);
  assert.equal(report.rows[0].roas_bps, 52000);
  assert.equal(report.rows[0].recommendation, 'scale_winner');
  assert.equal(report.rows[1].recommendation, 'pause_no_leads');
  assert.equal(report.totals.revenue_cents, 52000);
});
