# Business Advocate

Reusable goal-keeping loop for Open Swarm (`DESIGN-ADVOCATE.md`). Binds an active charter and stage gates to a shared workspace, wakes on a schedule (`advocate-heartbeat`), checks progress and stuck/drift limits deterministically in code (`lib/advocate-loop.js`), and stops at every gate or cash-spend boundary so only the human owner can approve money or go-live actions.

## What ships in 1.1.2

- **Deterministic loop rules (`lib/advocate-loop.js`):** `OWNER_ONLY_ACTIONS` (`spend`, `approve_gate`, `go_live`, `change_charter`), gate progression, stuck & drift counters, and quota-aware wake cadence.
- **Custom & sample charters (`POST /api/advocate/charters`, `POST /api/advocate/charters/seed-sample`):** Create owner-scoped charters with custom stage gates and exit criteria (always enforcing `$0` autonomous spend cap) or seed the sample multi-trade launch charter (`G0`–`G4` + 5 Stage 0 briefs), with an interactive multi-charter switcher.
- **Portfolio summary & filterable CSV/JSON/Markdown exports (`GET`/`HEAD /api/advocate/summary`, `GET`/`HEAD /api/advocate/exports/charters`, `GET`/`HEAD /api/advocate/charters/:id/exports/workspace`):** Live owner-scoped KPI rollup strip, strict allowlisted query validation & `403` caller-identity override header refusal, clickable workspace kind chips with filtered-empty Clear filters recovery, skip-link & `Escape` drawer focus restore, and filter-synced formula-safe RFC-4180 CSV, credential-free JSON, and Markdown brief (`format=md`) attachments (`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`).
- **Interactive gate & workspace governance (`POST /api/advocate/gates/:gateId/decide`, `POST /api/advocate/charters/:id/workspace`, `POST /api/advocate/charters/:id/workspace/:itemId/status`, `POST /api/advocate/charters/:id/requests`):** Record exit-criterion evidence, track tasks/blockers/notes, log Swarm resource/fix requests, and let the human owner approve gates or request changes directly from the console.
- **Cockpit Approvals integration & CSV audit export (`approvals:`, `POST /api/advocate/charters/:id/briefs`, `GET`/`HEAD /api/advocate/charters/:id/export.csv`):** Queue unbiased pending spend/decision briefs with integer-cent one-time/monthly estimates, decide them in-app or in `/cockpit/?screen=approvals`, and download a formula-injection-hardened CSV brief audit log.
- **Tests (`tests/test-lab.yaml`):** `advocate-loop`, `advocate-routes`, `advocate-export`, `advocate-browser`, and `advocate-export-browser` real-Chromium E2E at `1440×900` desktop and `412×915` phone (`>= 44px` phone taps, native downloads, zero horizontal overflow).

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

No model in the loop (T0): every feature of this application is deterministic code.
<!-- oshal-rating:end -->
