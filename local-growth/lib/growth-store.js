'use strict';

const crypto = require('node:crypto');
const { SEED_GBP_LOCATIONS, DEFAULT_HOURS, buildGbpLocationPayload } = require('./growth-gbp');
const { SEED_CAMPAIGNS, SEED_CITATIONS, SEED_OUTREACH, computeChannelRoas } = require('./growth-ads');
const { buildTwilioProvisionSpec, buildPublishedSiteConfig } = require('./growth-phone-site');

const newId = () => crypto.randomUUID();

async function withTx(pool, fn) {
  if (typeof pool.connect !== 'function') return fn(pool);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw err;
  } finally {
    if (typeof client.release === 'function') client.release();
  }
}

/** Seed the complete sample Local Traction Launch Pack idempotently. */
async function seedSampleGrowth(pool, sub) {
  return withTx(pool, async (q) => {
    let gbpCreated = 0;
    for (const loc of SEED_GBP_LOCATIONS) {
      const exists = (await q.query('SELECT id FROM growth_gbp_locations WHERE owner_sub = $1 AND business_slug = $2', [sub, loc.business_slug])).rows[0];
      if (!exists) {
        gbpCreated += 1;
        const built = buildGbpLocationPayload(loc);
        await q.query(`INSERT INTO growth_gbp_locations (id, owner_sub, business_slug, title, primary_category_gcid, additional_categories_json, service_areas_json, website_url, description, hours_json, verification_status, payload_json)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'draft', $11)`,
        [newId(), sub, loc.business_slug, loc.title, loc.primary_category_gcid, JSON.stringify(loc.additional_categories),
          JSON.stringify(loc.service_areas), loc.website_url, loc.description, JSON.stringify(DEFAULT_HOURS), JSON.stringify(built.payload)]);
        for (const qa of loc.qanda) {
          await q.query('INSERT INTO growth_gbp_content (id, owner_sub, business_slug, content_kind, title, body, status) VALUES ($1, $2, $3, $4, $5, $6, $7)',
            [newId(), sub, loc.business_slug, 'qanda', qa.q, qa.a, 'queued']);
        }
        for (const post of loc.posts) {
          await q.query('INSERT INTO growth_gbp_content (id, owner_sub, business_slug, content_kind, title, body, cta_url, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
            [newId(), sub, loc.business_slug, 'post', post.title, post.body, `${loc.website_url}/?utm_source=gbp&utm_medium=post`, 'queued']);
        }
      }
      const orderExists = (await q.query('SELECT id FROM growth_phone_orders WHERE owner_sub = $1 AND business_slug = $2', [sub, loc.business_slug])).rows[0];
      if (!orderExists) {
        await q.query('INSERT INTO growth_phone_orders (id, owner_sub, business_slug, area_code, monthly_cents, status) VALUES ($1, $2, $3, $4, $5, $6)',
          [newId(), sub, loc.business_slug, '555', 115, 'pending_approval']);
      }
      for (const cit of SEED_CITATIONS) {
        await q.query(`INSERT INTO growth_citations (id, owner_sub, business_slug, directory, status, notes)
          VALUES ($1, $2, $3, $4, 'ready', $5) ON CONFLICT (owner_sub, business_slug, directory) DO NOTHING`,
        [newId(), sub, loc.business_slug, cit.directory, cit.notes]);
      }
    }

    const existingAds = (await q.query('SELECT utm_campaign FROM growth_ad_campaigns WHERE owner_sub = $1', [sub])).rows;
    const haveCampaigns = new Set(existingAds.map((r) => r.utm_campaign));
    let adsCreated = 0;
    for (const ad of SEED_CAMPAIGNS) {
      if (haveCampaigns.has(ad.utm_campaign)) continue;
      adsCreated += 1;
      const status = ad.monthly_cap_cents === 0 ? 'approved' : 'pending_approval';
      await q.query(`INSERT INTO growth_ad_campaigns (id, owner_sub, business_slug, channel, name, objective, geo_zips_json, keywords_json, negative_keywords_json, creatives_json, utm_campaign, daily_cap_cents, monthly_cap_cents, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [newId(), sub, ad.business_slug, ad.channel, ad.name, ad.objective, JSON.stringify(ad.geo_zips),
        JSON.stringify(ad.keywords), JSON.stringify(ad.negative_keywords), JSON.stringify(ad.creatives),
        ad.utm_campaign, ad.daily_cap_cents, ad.monthly_cap_cents, status]);
    }

    const existingOut = (await q.query('SELECT COUNT(*) AS n FROM growth_outreach_targets WHERE owner_sub = $1', [sub])).rows[0];
    let outreachCreated = 0;
    if (Number(existingOut?.n || 0) === 0) {
      for (const t of SEED_OUTREACH) {
        outreachCreated += 1;
        await q.query(`INSERT INTO growth_outreach_targets (id, owner_sub, business_slug, segment, org_name, estimated_units, draft_subject, draft_message, status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'draft')`,
        [newId(), sub, t.business_slug, t.segment, t.org_name, t.estimated_units, t.draft_subject, t.draft_message]);
      }
    }
    return { ok: true, gbp_created: gbpCreated, ads_created: adsCreated, outreach_created: outreachCreated };
  });
}

/** Publish an assigned local phone number simultaneously to GBP location, phone order, and Service Ops business record. */
async function publishBusinessPhone(pool, sub, businessSlug, phoneE164, websiteUrl) {
  if (!/^\+1\d{10}$/.test(String(phoneE164 || ''))) {
    return { ok: false, status: 422, error: 'phone_e164 must be US E.164 format (+1XXXXXXXXXX)' };
  }
  return withTx(pool, async (q) => {
    const loc = (await q.query('SELECT * FROM growth_gbp_locations WHERE owner_sub = $1 AND business_slug = $2', [sub, businessSlug])).rows[0];
    if (!loc) return { ok: false, status: 404, error: 'GBP location not found; seed growth pack first' };
    const nextUrl = websiteUrl || loc.website_url;
    const built = buildGbpLocationPayload({
      business_slug: loc.business_slug, title: loc.title, primary_category_gcid: loc.primary_category_gcid,
      additional_categories: JSON.parse(loc.additional_categories_json || '[]'),
      service_areas: JSON.parse(loc.service_areas_json || '[]'),
      phone_e164: phoneE164, website_url: nextUrl, description: loc.description,
    });
    if (!built.ok) return { ok: false, status: 422, errors: built.errors };
    await q.query(`UPDATE growth_gbp_locations SET phone_e164 = $1, website_url = $2, verification_status = 'ready_to_submit', payload_json = $3, updated_at = now() WHERE owner_sub = $4 AND id = $5`,
      [phoneE164, nextUrl, JSON.stringify(built.payload), sub, loc.id]);
    await q.query(`UPDATE growth_phone_orders SET assigned_phone_e164 = $1, status = 'published_to_site' WHERE owner_sub = $2 AND business_slug = $3`,
      [phoneE164, sub, businessSlug]);
    try {
      await q.query('UPDATE svc_businesses SET phone_number = $1 WHERE owner_sub = $2 AND slug = $3', [phoneE164, sub, businessSlug]);
    } catch { /* svc_businesses may not be seeded yet */ }
    return { ok: true, business_slug: businessSlug, phone_e164: phoneE164, gbp_status: 'ready_to_submit', gbp_payload: built.payload };
  });
}

/** Advance GBP verification state machine (e.g. submitted -> verification_requested -> verified -> live). */
async function updateGbpStatus(pool, sub, businessSlug, status, extra = {}) {
  const allowed = ['draft', 'ready_to_submit', 'submitted', 'verification_requested', 'verified', 'live'];
  if (!allowed.includes(status)) return { ok: false, status: 422, error: 'invalid verification_status' };
  const loc = (await pool.query('SELECT * FROM growth_gbp_locations WHERE owner_sub = $1 AND business_slug = $2', [sub, businessSlug])).rows[0];
  if (!loc) return { ok: false, status: 404, error: 'GBP location not found' };
  if (status !== 'draft' && !loc.phone_e164) return { ok: false, status: 422, error: 'publish a real local phone number before submitting GBP location' };
  await pool.query(`UPDATE growth_gbp_locations SET verification_status = $1, verification_method = COALESCE($2, verification_method), gbp_location_name = COALESCE($3, gbp_location_name), review_url = COALESCE($4, review_url), updated_at = now() WHERE owner_sub = $5 AND id = $6`,
    [status, extra.verification_method || null, extra.gbp_location_name || null, extra.review_url || null, sub, loc.id]);
  return { ok: true, business_slug: businessSlug, verification_status: status };
}

/** List pending spend items (phone purchases + paid ad campaigns) for Cockpit Approvals. */
async function listPendingApprovals(pool, sub) {
  const ads = (await pool.query(`SELECT * FROM growth_ad_campaigns WHERE owner_sub = $1 AND status = 'pending_approval' ORDER BY created_at ASC`, [sub])).rows;
  const phones = (await pool.query(`SELECT * FROM growth_phone_orders WHERE owner_sub = $1 AND status = 'pending_approval' ORDER BY created_at ASC`, [sub])).rows;
  const items = [];
  for (const p of phones) {
    items.push({
      id: `phone:${p.id}`, kind: 'phone_provision', title: `Buy Twilio ${p.area_code} number for ${p.business_slug}`,
      summary: `Provision a real local ${p.area_code} phone number (~$${(Number(p.monthly_cents) / 100).toFixed(2)}/mo), bind voicemail-first TwiML, and publish it to the website & Google Business Profile.`,
      monthly_cents: Number(p.monthly_cents), spec: buildTwilioProvisionSpec(p), status: p.status,
    });
  }
  for (const a of ads) {
    items.push({
      id: `ad:${a.id}`, kind: 'ad_campaign', title: a.name,
      summary: `${a.objective} (Daily cap: $${(Number(a.daily_cap_cents) / 100).toFixed(2)}/day, Monthly cap: $${(Number(a.monthly_cap_cents) / 100).toFixed(2)}/mo).`,
      daily_cap_cents: Number(a.daily_cap_cents), monthly_cap_cents: Number(a.monthly_cap_cents), channel: a.channel, status: a.status,
    });
  }
  return items;
}

/** Owner decision on a pending phone purchase or ad campaign budget (Cockpit Approvals compatible). */
async function decideApproval(pool, sub, compositeId, decision, note) {
  const approve = decision === 'approve' || decision === 'approved';
  const [kind, rawId] = String(compositeId || '').includes(':') ? String(compositeId).split(':') : ['ad', String(compositeId)];
  if (kind === 'phone') {
    const next = approve ? 'approved' : 'declined';
    const found = (await pool.query('SELECT id FROM growth_phone_orders WHERE owner_sub = $1 AND id = $2', [sub, rawId])).rows[0];
    if (!found) return { ok: false, status: 404, error: 'phone order not found' };
    await pool.query('UPDATE growth_phone_orders SET status = $1 WHERE owner_sub = $2 AND id = $3', [next, sub, rawId]);
    return { ok: true, id: compositeId, status: next };
  }
  const next = approve ? 'approved' : 'declined';
  const found = (await pool.query('SELECT id FROM growth_ad_campaigns WHERE owner_sub = $1 AND id = $2', [sub, rawId])).rows[0];
  if (!found) return { ok: false, status: 404, error: 'campaign not found' };
  await pool.query('UPDATE growth_ad_campaigns SET status = $1, approval_note = $2 WHERE owner_sub = $3 AND id = $4', [next, String(note || '').slice(0, 400), sub, rawId]);
  return { ok: true, id: compositeId, status: next };
}

/** Generate live site-config.json combining Service Ops businesses + GBP profiles. */
async function getSiteConfig(pool, sub, mode) {
  let businesses = [];
  try { businesses = (await pool.query('SELECT slug, display_name, phone_number FROM svc_businesses WHERE owner_sub = $1', [sub])).rows; } catch { /* optional */ }
  const gbp = (await pool.query('SELECT business_slug, title, phone_e164, website_url, review_url FROM growth_gbp_locations WHERE owner_sub = $1', [sub])).rows;
  return buildPublishedSiteConfig(businesses, gbp, mode || (gbp.some((g) => g.phone_e164) ? 'live' : 'preview'));
}

async function getRoasReport(pool, sub) {
  const campaigns = (await pool.query('SELECT * FROM growth_ad_campaigns WHERE owner_sub = $1 ORDER BY created_at ASC', [sub])).rows;
  return computeChannelRoas(campaigns);
}

module.exports = {
  seedSampleGrowth,
  publishBusinessPhone,
  updateGbpStatus,
  listPendingApprovals,
  decideApproval,
  getSiteConfig,
  getRoasReport,
};
