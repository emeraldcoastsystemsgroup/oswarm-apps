'use strict';

const { DEFAULT_SERVICE_AREAS } = require('./growth-gbp');

function formatUsPhone(e164) {
  const d = String(e164 || '').replace(/\D/g, '');
  const ten = d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
  if (ten.length !== 10) return String(e164 || '');
  return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Build the Twilio REST API search + buy specification for a local number (executed only after owner approval). */
function buildTwilioProvisionSpec(order) {
  const area = /^\d{3}$/.test(String(order.area_code || '')) ? String(order.area_code) : '555';
  return {
    searchEndpoint: `GET https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/AvailablePhoneNumbers/US/Local.json?AreaCode=${area}&SmsEnabled=true&VoiceEnabled=true&PageSize=5`,
    purchaseEndpoint: 'POST https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/IncomingPhoneNumbers.json',
    purchaseBody: {
      PhoneNumber: order.candidate_phone_e164 || `+1${area}XXXXXXX`,
      FriendlyName: `ServiceOps ${order.business_slug}`,
      VoiceUrl: order.twiml_bin_url || '<paste-service-ops-twiml-bin-url>',
      VoiceFallbackUrl: order.twiml_bin_url || '<paste-service-ops-twiml-bin-url>',
    },
    estimatedMonthlyCents: Number(order.monthly_cents || 115),
  };
}

/**
 * Assemble the live `shared/site-config.json` document from Service Ops businesses + GBP locations.
 * Drop this JSON directly into Cloudflare Pages (or serve from API) so both websites publish live numbers & review URLs.
 */
function buildPublishedSiteConfig(businesses, gbpLocations, mode = 'preview') {
  const bySlug = new Map((gbpLocations || []).map((g) => [g.business_slug, g]));
  const pick = (slug, fallback) => {
    const b = (businesses || []).find((x) => x.slug === slug);
    const g = bySlug.get(slug);
    const e164 = b?.phone_number || g?.phone_e164 || fallback.phone_e164;
    const isReal = Boolean(b?.phone_number || g?.phone_e164) && !String(e164).includes('55501');
    return {
      slug,
      display_name: b?.display_name || g?.title || fallback.display_name,
      legal_operator: 'Example Services LLC',
      phone_display: formatUsPhone(e164),
      phone_e164: e164,
      phone_status: isReal ? 'published_live' : 'placeholder_awaiting_local_number',
      lead_endpoint: `/api/web-lead/${slug}`,
      gbp_review_url: g?.review_url || '',
      schema_type: fallback.schema_type,
      price_range: '$$',
    };
  };

  return {
    version: 1,
    mode,
    generated_by: 'local-growth',
    generated_at: new Date().toISOString(),
    service_areas: DEFAULT_SERVICE_AREAS,
    businesses: {
      handyman: pick('sample-handyman', { display_name: 'Harborview Handyman', phone_e164: '+15550100142', schema_type: 'HomeAndConstructionBusiness' }),
      cleaning: pick('sample-cleaning', { display_name: 'Harborview Cleaning', phone_e164: '+15550100188', schema_type: 'HousekeepingService' }),
    },
  };
}

/** Render a print-ready local door-hanger / condo welcome card HTML flyer with UTM estimate link. */
function renderLocalFlyerHtml(bizCfg, utmCampaign = 'local-door-hanger') {
  const isHandyman = String(bizCfg.slug || '').includes('handyman');
  const headline = isHandyman ? 'Need a Quick Condo or Home Repair?' : 'Guest-Ready Rental & Home Turnovers';
  const bullets = isHandyman
    ? ['Balcony sliding glass doors & locks', 'Drywall patches & paint touch-ups', 'TV mounts, blinds, towel bars & caulk', 'Instant online ballpark estimate in 60 seconds']
    : ['10 AM – 4 PM vacation rental turnovers', 'Automatic Airbnb & VRBO calendar sync', 'Room-by-room photo report after every clean', 'Instant online estimate in 60 seconds'];
  const footer = isHandyman
    ? 'Operated by Example Services LLC · Minor non-permit repairs under $2,500; not a licensed contractor.'
    : 'Operated by Example Services LLC · Insured residential & vacation-rental cleaning.';
  const url = `${bizCfg.website_url || 'https://example-services.example'}/?utm_source=print&utm_medium=flyer&utm_campaign=${encodeURIComponent(utmCampaign)}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(bizCfg.display_name)} — Local Flyer</title><style>body{font-family:system-ui,sans-serif;max-width:480px;margin:1.5rem auto;padding:1.5rem;border:3px solid #0f6e66;border-radius:16px;color:#12263a}h1{color:#0f6e66;margin:0 0 .5rem}.phone{font-size:1.7rem;font-weight:800;color:#c2571a;margin:.75rem 0}ul{padding-left:1.2rem;line-height:1.6}.cta{background:#e3f2ef;padding:.85rem;border-radius:10px;font-weight:700;word-break:break-all}.fine{font-size:.75rem;color:#526577;margin-top:1rem}</style></head><body><p style="font-weight:800;margin:0">${esc(bizCfg.display_name)}</p><h1>${esc(headline)}</h1><p class="phone">Call or Text: ${esc(bizCfg.phone_display)}</p><ul>${bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul><div class="cta">Build an instant estimate &amp; request a quote:<br>${esc(url)}</div><p class="fine">${esc(footer)}</p></body></html>`;
}

module.exports = { formatUsPhone, buildTwilioProvisionSpec, buildPublishedSiteConfig, renderLocalFlyerHtml };
