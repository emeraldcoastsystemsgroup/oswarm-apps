'use strict';

const DEFAULT_SERVICE_AREAS = [
  'Harborview, US',
  'Bayshore, US',
  'Midtown, US',
  'Westside, US',
  'Eastside, US',
  'Northgate, US',
];

const DEFAULT_HOURS = {
  periods: [
    { openDay: 'MONDAY', openTime: { hours: 7, minutes: 0 }, closeDay: 'MONDAY', closeTime: { hours: 19, minutes: 0 } },
    { openDay: 'TUESDAY', openTime: { hours: 7, minutes: 0 }, closeDay: 'TUESDAY', closeTime: { hours: 19, minutes: 0 } },
    { openDay: 'WEDNESDAY', openTime: { hours: 7, minutes: 0 }, closeDay: 'WEDNESDAY', closeTime: { hours: 19, minutes: 0 } },
    { openDay: 'THURSDAY', openTime: { hours: 7, minutes: 0 }, closeDay: 'THURSDAY', closeTime: { hours: 19, minutes: 0 } },
    { openDay: 'FRIDAY', openTime: { hours: 7, minutes: 0 }, closeDay: 'FRIDAY', closeTime: { hours: 19, minutes: 0 } },
    { openDay: 'SATURDAY', openTime: { hours: 8, minutes: 0 }, closeDay: 'SATURDAY', closeTime: { hours: 18, minutes: 0 } },
  ],
};

const SEED_GBP_LOCATIONS = [
  {
    business_slug: 'sample-handyman',
    title: 'Harborview Handyman',
    primary_category_gcid: 'gcid:handyman',
    additional_categories: ['gcid:home_repair_service', 'gcid:door_supplier', 'gcid:dry_wall_contractor'],
    service_areas: DEFAULT_SERVICE_AREAS,
    website_url: 'https://harborview-handyman.example',
    description: 'Fast, tidy minor repairs for condos, vacation rentals and homes. Balcony sliding glass door rollers, drywall patches, TV mounts, fixtures, caulk and between-guest rental punch-lists. Instant online estimate, written upfront quotes and before-and-after photo proof. Operated by Example Services LLC. Minor non-permit repairs under $2,500; not a licensed general contractor.',
    qanda: [
      { q: 'Do you repair stuck balcony sliding glass doors in local condos?', a: 'Yes — humid air wears down slider rollers and tracks. We replace rollers with stainless hardware and tune tracks so sliders glide smoothly.' },
      { q: 'How fast can you quote a repair before my next vacation rental check-in?', a: 'Use our instant online estimate builder or text a photo to our local number. Most written quotes go out within an hour.' },
      { q: 'What size projects do you take on?', a: 'We handle minor handyman repairs strictly under $2,500 (labor plus materials) that do not require a building permit.' },
    ],
    posts: [
      { title: 'Instant Online Handyman Estimate', body: 'Need balcony sliders tuned, drywall patched or hardware tightened before your next guest check-in? Build an instant ballpark estimate in 60 seconds and request your written quote.' },
      { title: 'Pre-Season Rental Condo Refresh', body: 'One scheduled visit to tighten railings and hardware, re-caulk showers, check slider locks and fix wear-and-tear with before-and-after photos sent to out-of-town owners.' },
    ],
  },
  {
    business_slug: 'sample-cleaning',
    title: 'Harborview Cleaning',
    primary_category_gcid: 'gcid:house_cleaning_service',
    additional_categories: ['gcid:cleaners', 'gcid:janitorial_service'],
    service_areas: DEFAULT_SERVICE_AREAS,
    website_url: 'https://harborview-cleaning.example',
    description: 'Reliable vacation-rental turnover cleaning and recurring home cleaning across our service area. Built around the 10 AM to 4 PM checkout window with Airbnb/VRBO calendar sync, room-by-room owner photo reports, linen service and instant damage alerts to our handyman team. Operated by Example Services LLC.',
    qanda: [
      { q: 'Do you clean vacation rentals between 10 AM checkout and 4 PM check-in?', a: 'Yes — turnover cleans are scheduled around the 10 AM to 4 PM window, and we sync directly with your Airbnb or VRBO export calendar.' },
      { q: 'Do out-of-town condo owners receive photo proof after each clean?', a: 'Every turnover includes a room-by-room checklist and photo report sent right after completion, plus immediate alerts if guests left damage or low supplies.' },
      { q: 'How is sales tax handled for residential vs commercial cleaning?', a: 'Tax rules are configured per locality in Business Ledger — template defaults apply 0% to residential/rental cleaning and 7% to commercial spaces (confirm with your CPA).' },
    ],
    posts: [
      { title: 'Guest-Ready Turnovers + Owner Photo Reports', body: 'Manage a short-term rental remotely? Sync your calendar, get an instant online estimate, and receive room-by-room photos after every checkout clean.' },
      { title: 'Bundle Cleaning + Same-Day Handyman Fixes', body: 'When our cleaning crew spots a broken towel bar, scuffed wall or stuck slider, we alert you immediately and can dispatch a handyman before your 4 PM check-in.' },
    ],
  },
];

/**
 * Build a validated Google Business Profile v1 Location payload (mybusinessbusinessinformation API)
 * configured as a Service-Area Business (CUSTOMER_LOCATION_ONLY) so a home office address is never published.
 */
function buildGbpLocationPayload(loc) {
  const errors = [];
  if (!loc.title || String(loc.title).trim().length < 3) errors.push('title is required');
  if (!loc.primary_category_gcid) errors.push('primary_category_gcid is required');
  if (!loc.phone_e164 || !/^\+1\d{10}$/.test(String(loc.phone_e164))) {
    errors.push('a published US E.164 phone number (+1XXXXXXXXXX) is required before submitting to Google Business Profile');
  }
  if (String(loc.business_slug || '').includes('handyman') && /\blicensed\s+(general\s+)?contractor\b/i.test(String(loc.description || '')) && !/\bnot\s+a\s+licensed/i.test(String(loc.description || ''))) {
    errors.push('Trade compliance refusal: handyman GBP description must never claim to be a licensed contractor');
  }
  const areas = Array.isArray(loc.service_areas) && loc.service_areas.length ? loc.service_areas : DEFAULT_SERVICE_AREAS;
  const payload = {
    languageCode: 'en',
    storeCode: loc.business_slug,
    title: String(loc.title || '').trim(),
    phoneNumbers: { primaryPhone: loc.phone_e164 || '' },
    categories: {
      primaryCategory: { name: loc.primary_category_gcid },
      additionalCategories: (loc.additional_categories || []).map((c) => ({ name: c })),
    },
    websiteUri: loc.website_url || '',
    regularHours: loc.hours || DEFAULT_HOURS,
    serviceArea: {
      businessType: 'CUSTOMER_LOCATION_ONLY',
      regionCode: 'US',
      places: { placeInfos: areas.map((placeName) => ({ placeName })) },
    },
    profile: { description: String(loc.description || '').slice(0, 750) },
  };
  return { ok: errors.length === 0, errors, payload, apiEndpoint: 'POST https://mybusinessbusinessinformation.googleapis.com/v1/{accountName}/locations?validateOnly=false' };
}

module.exports = { DEFAULT_SERVICE_AREAS, DEFAULT_HOURS, SEED_GBP_LOCATIONS, buildGbpLocationPayload };
