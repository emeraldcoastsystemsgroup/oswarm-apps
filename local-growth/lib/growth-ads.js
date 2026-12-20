'use strict';

const DEFAULT_GEO_ZIPS = ['10001', '10002', '10003', '10004', '10005', '10006'];

const NEGATIVE_KEYWORDS = [
  'free', 'jobs', 'hiring', 'salary', 'careers', 'diy', 'youtube', 'how to',
  'tutorial', 'franchise', 'wholesale', 'parts store', 'home depot', 'lowes',
];

const SEED_CAMPAIGNS = [
  {
    business_slug: 'sample-handyman',
    channel: 'google_lsa',
    name: 'Google Local Services Ads — Local Handyman',
    objective: 'Pay-per-lead phone calls & message leads at top of Google Search ("Google Guaranteed")',
    geo_zips: DEFAULT_GEO_ZIPS,
    keywords: ['handyman near me', 'condo repair local', 'sliding glass door repair near me'],
    negative_keywords: NEGATIVE_KEYWORDS,
    creatives: [
      { headline: 'Local Condo & Home Handyman', body: 'Insured minor repairs under $2,500. Balcony sliders, drywall, fixtures & turnover punch-lists.' },
    ],
    utm_campaign: 'lsa-sample-handyman',
    daily_cap_cents: 2500, // $25/day suggested once owner approves
    monthly_cap_cents: 50000,
  },
  {
    business_slug: 'sample-cleaning',
    channel: 'google_lsa',
    name: 'Google Local Services Ads — Vacation Rental & Home Cleaning',
    objective: 'Pay-per-lead calls from local homeowners and STR owners needing reliable turnovers',
    geo_zips: DEFAULT_GEO_ZIPS,
    keywords: ['vacation rental cleaning near me', 'airbnb cleaner near me', 'house cleaning service'],
    negative_keywords: NEGATIVE_KEYWORDS,
    creatives: [
      { headline: 'Turnover & Home Cleaning', body: '10 AM–4 PM guest-ready cleans with Airbnb/VRBO calendar sync and owner photo reports.' },
    ],
    utm_campaign: 'lsa-sample-cleaning',
    daily_cap_cents: 2500,
    monthly_cap_cents: 50000,
  },
  {
    business_slug: 'sample-handyman',
    channel: 'google_search',
    name: 'Google Search — High-Intent Local Handyman (Exact & Phrase)',
    objective: 'Capture ready-to-book local searches straight into the 60-second Instant Estimate funnel',
    geo_zips: DEFAULT_GEO_ZIPS,
    keywords: [
      '"local handyman"', '"handyman service near me"', '"condo sliding door repair"',
      '"rental property handyman"', '"home repair service"', '"vacation rental maintenance"',
    ],
    negative_keywords: NEGATIVE_KEYWORDS,
    creatives: [
      { headline: 'Local Handyman — Instant Online Estimate', body: 'Balcony sliders, drywall, TV mounts & rental fixes. See your ballpark price in 60 seconds.' },
      { headline: 'Condo & Rental Repairs — Fast Written Quotes', body: 'Fast written quotes, insured minor repairs under $2,500 and photo proof after every visit.' },
    ],
    utm_campaign: 'gsearch-sample-handyman',
    daily_cap_cents: 1500,
    monthly_cap_cents: 30000,
  },
  {
    business_slug: 'sample-cleaning',
    channel: 'meta_local',
    name: 'Meta (FB/IG) Local Ads — Airbnb/VRBO Owners',
    objective: 'Reach local vacation-rental owners and homeowners with instant online estimate calculator',
    geo_zips: DEFAULT_GEO_ZIPS,
    keywords: ['Airbnb Host', 'VRBO Owner', 'Vacation Rental Management', 'Local Homeowners'],
    negative_keywords: [],
    creatives: [
      { headline: 'Tired of Turnover Surprises?', body: 'Get a room-by-room photo report after every 10 AM–4 PM guest clean + instant damage alerts. Try our 60-second estimate calculator.' },
    ],
    utm_campaign: 'meta-sample-cleaning',
    daily_cap_cents: 1500,
    monthly_cap_cents: 30000,
  },
  {
    business_slug: 'sample-handyman',
    channel: 'crew_recruiting',
    name: 'Contractor Recruiting — Vetted Local 1099 Handymen & Cleaning Crews',
    objective: 'Build a roster of insured local 1099 handymen and turnover cleaning crews so Swarm dispatches every accepted job hands-free',
    geo_zips: DEFAULT_GEO_ZIPS,
    keywords: ['local 1099 handyman', 'vacation rental cleaner contractor', 'condo cleaning crew'],
    negative_keywords: [],
    creatives: [
      { headline: 'Steady Local Jobs — We Handle Leads, Quotes & Billing', body: 'Insured local handymen & turnover cleaning crews wanted (1099). Claim jobs on your phone, upload completion photos, get paid fast. Zero lead fees.' },
    ],
    utm_campaign: 'recruit-sample-crews',
    daily_cap_cents: 0, // Free local boards / groups / Nextdoor first
    monthly_cap_cents: 0,
  },
];

const SEED_CITATIONS = [
  { directory: 'Google Business Profile', notes: 'Primary local pack driver; submitted via GBP module + owner video verification' },
  { directory: 'Apple Business Connect', notes: 'Powers Apple Maps & Siri voice searches on iPhones in your service area' },
  { directory: 'Bing Places for Business', notes: 'Imports directly from verified Google Business Profile ($0)' },
  { directory: 'Nextdoor Business Page', notes: 'High-trust neighborhood referrals across your local service zones ($0)' },
  { directory: 'Facebook Business Page', notes: 'Required for Meta local ads + local community group posts ($0)' },
  { directory: 'Yelp for Business', notes: 'Strong tourist & vacation-rental owner search authority ($0 free profile)' },
  { directory: 'Thumbtack Pro', notes: 'Optional pay-per-lead marketplace ($0 to list, only pay on approved leads)' },
  { directory: 'Local Chamber of Commerce', notes: 'High-authority local backlink & STR manager networking' },
];

const SEED_OUTREACH = [
  {
    business_slug: 'sample-cleaning',
    segment: 'str_property_manager',
    org_name: 'Local Boutique STR Property Managers (Batch 1)',
    estimated_units: 25,
    draft_subject: 'Backup & primary 10 AM–4 PM turnover cleaning + photo reports',
    draft_message: 'Hi — we run Harborview Cleaning and Handyman. We built our workflow around Saturday 10 AM–4 PM turnovers: automatic iCal checkout sync, room-by-room photo reports on every clean, and same-day handyman dispatch when guests break sliders, towel bars or locks. Would you like our flat unit rate sheet for your managed properties?',
  },
  {
    business_slug: 'sample-handyman',
    segment: 'condo_hoa',
    org_name: 'Local Condo & HOA Associations (Batch 1)',
    estimated_units: 40,
    draft_subject: 'Fast condo slider, lock & minor repair vendor for unit owners',
    draft_message: 'Hi — Harborview Handyman handles minor condo repairs (strictly under $2,500, no permit trades) across the service area: balcony sliding door rollers, drywall dings, door hardware and pre-season checks. Owners get an instant online estimate and before-and-after photos. Happy to be on your preferred vendor list.',
  },
  {
    business_slug: 'sample-cleaning',
    segment: 'contractor_recruit',
    org_name: 'Local 1099 Cleaning & Handyman Crew Roster',
    estimated_units: 10,
    draft_subject: 'Steady condo turnovers & minor repairs — zero lead fees',
    draft_message: 'Looking for reliable, insured 1099 cleaning crews and experienced handymen in our service area. We bring the customers, quotes, scheduling and billing; you claim the jobs that fit your schedule, complete the photo checklist, and get paid promptly. Reply with your trade, service area and COI status.',
  },
];

/** Compute deterministic channel CPL, cost per booked job, and ROAS (basis points: 10000 = 1.00x). */
function computeChannelRoas(campaigns) {
  let totalSpent = 0;
  let totalLeads = 0;
  let totalBooked = 0;
  let totalRevenue = 0;
  const rows = campaigns.map((c) => {
    const spent = Number(c.spent_cents || 0);
    const leads = Number(c.leads_count || 0);
    const booked = Number(c.booked_count || 0);
    const rev = Number(c.revenue_cents || 0);
    totalSpent += spent;
    totalLeads += leads;
    totalBooked += booked;
    totalRevenue += rev;
    const cplCents = leads > 0 ? Math.round(spent / leads) : null;
    const cpaCents = booked > 0 ? Math.round(spent / booked) : null;
    const roasBps = spent > 0 ? Math.round((rev * 10000) / spent) : null;
    const recommendation = spent >= 10000 && leads === 0 ? 'pause_no_leads'
      : roasBps !== null && roasBps >= 30000 ? 'scale_winner'
        : roasBps !== null && roasBps < 10000 ? 'review_and_tighten' : 'collect_data';
    return { id: c.id, business_slug: c.business_slug, channel: c.channel, name: c.name, status: c.status, spent_cents: spent, leads_count: leads, booked_count: booked, revenue_cents: rev, cpl_cents: cplCents, cpa_cents: cpaCents, roas_bps: roasBps, recommendation };
  });
  return {
    rows,
    totals: {
      spent_cents: totalSpent,
      leads_count: totalLeads,
      booked_count: totalBooked,
      revenue_cents: totalRevenue,
      roas_bps: totalSpent > 0 ? Math.round((totalRevenue * 10000) / totalSpent) : null,
    },
  };
}

module.exports = { DEFAULT_GEO_ZIPS, NEGATIVE_KEYWORDS, SEED_CAMPAIGNS, SEED_CITATIONS, SEED_OUTREACH, computeChannelRoas };
