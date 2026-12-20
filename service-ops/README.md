# Service Ops

Multi-business local field-service operations for Open Swarm, built to run **Handyman** and **Cleaning** businesses under one codebase and post straight into **Business Ledger** in the same SQL transaction (`extends: business-ledger`).

## Capabilities

- **Multi-business core (`OPS-1`):** One code package configured for multiple businesses (template slugs `sample-handyman`, `sample-cleaning`) with separate phone numbers, voicemail greetings, compliance packs, deposit percentages and ledger lines.
- **Unified leads inbox & voicemail-first call routing (`OPS-2`, `OPS-3`, `OPS-4`):**
  - Ready-to-paste Twilio TwiML Bin XML (`GET /api/service-ops/businesses/:id/twiml`) that rings the owner's cell for 20s, plays the business greeting and records a voicemail — surviving host reboots.
  - Voicemail ingestion (`POST /api/service-ops/voicemails/ingest` and scheduled Twilio poller) that creates a lead, logs the customer timeline and triggers an instant owner callback alert (`notify.send`).
  - Deterministic SMS `STOP`/`START` opt-out enforcement (`svc_comms_opt_outs`).
- **Good/Better/Best quotes & trade compliance (`OPS-7`, `OPS-H1`):** Integer-cent pricing with labor + materials markup, automatic handyman `<$2,500` project cap, anti-splitting check across open property quotes, prohibited permit-trade refusal, and configurable service-category sales tax (template defaults: 0% residential/STR cleaning and real-property repair, 7% commercial cleaning).
- **Scheduling, iCal turnover sync, checklists & cross-sell (`OPS-6`, `OPS-H2`, `OPS-C1`–`OPS-C3`):** 8-week recurring plan generator with skip support, RFC 5545 Airbnb/VRBO checkout iCal parser, corridor drive-buffer conflict checker, crew route ordering, room checklists, and one-click cleaning-damage-to-handyman referrals.
- **Atomic double-entry invoicing & payments (`OPS-8`, `FIN-L4`):** Issuing an invoice or recording a deposit/payment writes both `service-ops` and `business-ledger` inside one `BEGIN`/`COMMIT` transaction.
- **Jarvis tools (`OPS-11`):** Read tools (`service_ops_today`, `service_ops_leads`, `service_ops_unpaid`) and approval-gated write tools (`service_ops_create_quote`, `service_ops_issue_invoice`).
- **Operations summary, 1099 Contractors console & formula-safe exports (`GET`/`HEAD /api/service-ops/summary`, `GET`/`HEAD /api/service-ops/exports/leads`, `/exports/quotes`, `/exports/unpaid`, `/exports/contractors`):** Live owner-scoped KPIs, 1099 subcontractor compliance view (`W-9`, `COI`, `$2,000` 1099-NEC flag), instant search/status filter bars with Clear filters controls, strict allowlisted query validation rejecting array/object pollution, strict `403` caller-identity override header refusal, and filter-synced RFC-4180 CSV (leading-whitespace/NUL formula-neutralized), credential-free JSON, and escaped Markdown (`format=md`) attachments (`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, exact `Content-Length` `HEAD` parity, redacting `owner_sub`, `public_token`, and vault doc refs), verified with real-Chromium desktop (`1440×900`) and phone (`412×915`) E2E (`tests/test-lab.yaml`).

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **48 / 160 (declared)**.

No model in the loop (T0): every feature of this application is deterministic code.
<!-- oshal-rating:end -->
