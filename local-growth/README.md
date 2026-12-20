# Local Growth Engine

Hands-free local customer acquisition and presence engine for Open Swarm (`extends: business-ledger`, requiring `business-ledger` and `service-ops`).

## Modules

1. **Google Business Profile Location Creator (`lib/growth-gbp.js`):** Builds compliant Service-Area Business (`CUSTOMER_LOCATION_ONLY`) v1 payloads for Google's `mybusinessbusinessinformation` connector, tracks verification states through `mybusinessverifications`, and queues local Q&A pairs and weekly Local Posts.
2. **Phone Number Provisioner & Website Publisher (`lib/growth-phone-site.js`):** Queues local Twilio number purchase specs behind Cockpit Approvals, updates `svc_businesses` + GBP + live `site-config.json` in one call so both websites publish the active number automatically, and renders printable QR/UTM local flyers.
3. **Targeted Local Advertising & ROAS (`lib/growth-ads.js`):** Pre-built geo-fenced local blueprints for Google Local Services Ads, Google Search (with negative-keyword protection), Meta Local Ads, and local 1099 crew recruiting ads — every paid dollar gated by Cockpit Approvals and measured by CPL and ROAS.
4. **Zero-Dollar Local Traction:** 8-directory NAP citation blitz (Google, Apple Business Connect, Bing Places, Nextdoor, Facebook, Yelp, Thumbtack, Local Chamber of Commerce) and local STR property-manager / condo HOA B2B outreach sequences.
5. **Traction Summary & Formula-Safe Exports (`GET`/`HEAD /api/local-growth/summary`, `GET`/`HEAD /api/local-growth/exports/campaigns`, `/exports/citations`, `/exports/outreach`):** Live owner-scoped KPI strip, `403` caller-identity override header refusal, strict allowlisted query validation, clickable channel & business summary chips with filtered-empty Clear filters controls, skip-link & accessible landmark navigation, and filter-synced RFC-4180 CSV, credential-free JSON, and Markdown brief (`format=md`) attachments (`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`), backed by real-Chromium desktop (`1440×900`) and phone (`412×915`) E2E tests (`tests/test-lab.yaml`).

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **48 / 160 (declared)**.

No model in the loop (T0): every feature of this application is deterministic code.
<!-- oshal-rating:end -->
