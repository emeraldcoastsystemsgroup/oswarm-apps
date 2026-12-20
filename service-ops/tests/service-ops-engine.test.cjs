'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const comp = require('../lib/service-compliance');
const ical = require('../lib/service-ical');
const vm = require('../lib/service-voicemail');
const bridge = require('../lib/service-ledger-bridge');
const contractors = require('../lib/service-contractors');

test('compliance: handyman refuses >= $2,500, anti-splitting and permit trades', () => {
  const ok = comp.buildQuoteOptions([
    { key: 'good', label: 'Good', items: [{ description: 'Slider rollers', kind: 'labor', quantity: 2, unit_cents: 9500 }] },
    { key: 'better', label: 'Better', recommended: true, items: [{ description: 'Rollers + track', kind: 'labor', quantity: 2, unit_cents: 9500 }, { description: 'Stainless rollers', kind: 'materials', quantity: 1, unit_cents: 6000, markup_bps: 1500 }] },
  ], { tradePack: 'handyman', title: 'Balcony slider fix', serviceCategory: 'real_property_repair', depositBps: 2500 });
  assert.equal(ok.ok, true);
  assert.equal(ok.primary.subtotal_cents, 25900);
  assert.equal(ok.primary.tax_cents, 0);
  assert.equal(ok.primary.deposit_cents, 6475);

  const overCap = comp.checkCompliance({ tradePack: 'handyman', title: 'Large deck rebuild', totalCents: 250000 });
  assert.equal(overCap.ok, false);
  assert.match(overCap.errors[0], /\$2,500/);

  const split = comp.checkCompliance({ tradePack: 'handyman', title: 'Second phase', totalCents: 130000, openPropertyTotalCents: 130000 });
  assert.equal(split.ok, false);
  assert.match(split.errors[0], /anti-splitting/i);

  const permit = comp.checkCompliance({ tradePack: 'handyman', title: 'Replace electrical panel', totalCents: 90000 });
  assert.equal(permit.ok, false);
  assert.match(permit.errors[0], /licensed contractor/i);
});

test('compliance: sales tax template is 0% for STR/home cleaning and 7% for commercial cleaning', () => {
  assert.equal(comp.salesTaxCents(20000, 'rental_turnover_cleaning'), 0);
  assert.equal(comp.salesTaxCents(20000, 'residential_cleaning'), 0);
  assert.equal(comp.salesTaxCents(20000, 'real_property_repair'), 0);
  assert.equal(comp.salesTaxCents(30000, 'nonresidential_cleaning'), 2100);
});

test('scheduling: recurring plan generates 8 weeks of biweekly dates; iCal extracts checkouts', () => {
  const dates = ical.generateRecurringDates({ cadence: 'biweekly', start_date: '2026-12-14' }, 8);
  assert.deepEqual(dates, ['2026-12-14', '2026-12-28', '2027-01-11', '2027-01-25']);

  const sampleIcs = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'UID:airbnb-res-101@airbnb.com',
    'DTSTART;VALUE=DATE:20261218',
    'DTEND;VALUE=DATE:20261221',
    'SUMMARY:Reserved',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:vrbo-res-202@vrbo.com',
    'DTSTART;VALUE=DATE:20261223',
    'DTEND;VALUE=DATE:20261227',
    'SUMMARY:Guest Stay',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const turnovers = ical.parseIcalTurnovers(sampleIcs);
  assert.equal(turnovers.length, 2);
  assert.equal(turnovers[0].checkout_date, '2026-12-21');
  assert.equal(turnovers[1].checkout_date, '2026-12-27');
});

test('scheduling: drive-buffer conflict check and corridor crew routing', () => {
  const existing = [{ id: 'v1', visit_date: '2026-12-20', start_time: '10:00', duration_minutes: 120, staff_id: 'c1', status: 'scheduled' }];
  assert.equal(ical.hasScheduleConflict(existing, { visit_date: '2026-12-20', start_time: '12:15', duration_minutes: 90, staff_id: 'c1' }, 25).conflict, true);
  assert.equal(ical.hasScheduleConflict(existing, { visit_date: '2026-12-20', start_time: '12:30', duration_minutes: 90, staff_id: 'c1' }, 25).conflict, false);

  const routes = ical.routeCrewDay([
    { id: 'v-a', start_time: '10:00', zone: 'bayshore' },
    { id: 'v-b', start_time: '10:00', zone: 'harborview' },
    { id: 'v-c', start_time: '13:00', zone: 'coastal-west' },
  ], ['crew-1', 'crew-2']);
  assert.equal(routes['crew-1'][0].id, 'v-b');
  assert.equal(routes['crew-2'][0].id, 'v-a');
  assert.equal(routes['crew-1'][1].route_order, 2);
});

test('voicemail & sms: generates resilient TwiML, callback alert and honors STOP/START keywords', () => {
  const xml = vm.buildVoicemailTwiml({ display_name: 'Harborview Handyman', trade_pack: 'handyman', owner_forward_phone: '(555) 010-0199' });
  assert.match(xml, /<Dial timeout="20">\+15550100199<\/Dial>/);
  assert.match(xml, /<Record maxLength="120"/);
  assert.equal(vm.parseSmsKeyword('stop'), 'opt_out');
  assert.equal(vm.parseSmsKeyword('START'), 'opt_in');
  assert.equal(vm.parseSmsKeyword('Can you come Tuesday?'), null);

  const alert = vm.formatVoicemailAlert('Harborview Handyman', '+15550100142', 'Slider lock broke, guests arrive today', 24);
  assert.match(alert.title, /Call back \+15550100142/);
  assert.equal(vm.inferUrgency('guests arrive today'), 'urgent');
});

test('ledger bridge: balanced lines succeed and unbalanced lines are refused', () => {
  const byRole = new Map([['accounts_receivable', 'a-ar'], ['rev_handyman_labor', 'a-rev'], ['sales_tax_payable', 'a-tax']]);
  const templates = [
    { role: 'accounts_receivable', side: 'debit', amount: 'receivable_cents' },
    { role: '@revenue_role', side: 'credit', amount: 'subtotal_cents' },
    { role: 'sales_tax_payable', side: 'credit', amount: 'tax_cents' },
  ];
  const good = bridge.buildBalancedLines(templates, { amounts: { receivable_cents: 32100, subtotal_cents: 30000, tax_cents: 2100 }, roles: { revenue_role: 'rev_handyman_labor' } }, byRole);
  assert.equal(good.ok, true);
  assert.equal(good.totalCents, 32100);

  const bad = bridge.buildBalancedLines(templates, { amounts: { receivable_cents: 30000, subtotal_cents: 30000, tax_cents: 2100 }, roles: { revenue_role: 'rev_handyman_labor' } }, byRole);
  assert.equal(bad.ok, false);
});

test('contractors: enforces W-9 & unexpired COI gate, exact payout split and $2,000 1099-NEC threshold', () => {
  const noW9 = contractors.checkContractorEligible({ status: 'active', w9_on_file: false, coi_expires_on: '2027-06-01' }, '2026-12-14');
  assert.equal(noW9.ok, false);
  const expiredCoi = contractors.checkContractorEligible({ status: 'active', w9_on_file: true, coi_expires_on: '2026-12-01' }, '2026-12-14');
  assert.equal(expiredCoi.ok, false);
  const good = contractors.checkContractorEligible({ status: 'active', w9_on_file: true, coi_expires_on: '2027-06-01' }, '2026-12-14');
  assert.equal(good.ok, true);

  const split = contractors.computePayoutSplit(20000, 6500);
  assert.equal(split.contractor_payout_cents, 13000);
  assert.equal(split.company_margin_cents, 7000);

  const nec = contractors.check1099Threshold(190000, 15000);
  assert.equal(nec.requires_1099_nec, true);
  assert.equal(nec.next_ytd_cents, 205000);
});
