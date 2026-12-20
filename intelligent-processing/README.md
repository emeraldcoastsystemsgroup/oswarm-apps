# Intelligent Processing

1.1.5 hardens the read-only queue endpoints (`GET/HEAD /api/intelligent-processing/queue`, `/summary`, `/export.csv`, `/export.json`, `/export.md`) with strict `403 caller_override_refused` across all caller-identity override headers, strict allowlisted query pollution rejection (`400`), leading-whitespace/NUL/NBSP/ZWSP/BOM CSV formula neutralization, credential scrubbing, exact `GET`/`HEAD` `Content-Length` parity, and pure-DOM `ui/index.html` + `ui/queue-export.js` polish (zero `innerHTML`, `.skip-link` to `<main id="processing-main" tabindex="-1">`, `:focus-visible`, `prefers-reduced-motion`, filter-synced Markdown export, Clear filters toolbar/empty-state focus recovery, and `Escape` search clear). Proven by `tests/queue-export.test.cjs` and `tests/queue-export-browser.test.cjs` (`1440×900` & `412×915` Chromium).

1.1.4 adds read-only caller-scoped **Queue Summary & Formula-Safe CSV/JSON Exports** (`GET/HEAD /api/intelligent-processing/queue/summary`, `GET/HEAD /api/intelligent-processing/queue/export.csv`, `GET/HEAD /api/intelligent-processing/queue/export.json` over the kernel ticket port with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`, plus the DOM-only alert search and export bar `ui/queue-export.js`). Proven by `tests/queue-export.test.cjs` and `tests/queue-export-browser.test.cjs` (`1440×900` & `412×915` Chromium).

A queue for self-monitoring alerts that need a root cause. A ticket of type
`intelligent-processing` runs the same three phases as Intelligent Operations (investigate, review,
revise) on Intelligent Operations' own bots, which this package imports
(`dependencies.required.bots`), so Intelligent Operations must be installed and active.

The concierge panel and Jarvis talk to `processing-concierge`, this package's own front desk (1.1.0, the
Create concierge pattern). It answers from the person's own tickets on this queue through its one tool,
`processing-queue` (`GET /api/intelligent-processing/queue`, a read of the kernel's ticket port): how many
there are, which are open, waiting on a person, failed or done, the phase each has reached and when it was
filed. It names no alert (the port carries no title; the queue screen shows them), files and approves
nothing and never writes an RCA report; the three phases still run `ops-rca-specialist` and
`ops-incident-reviewer`.

## On the native kernel

- No alert source opens these tickets here: the platform's Alertmanager intake
  (`/api/alerts/alertmanager`) has no native route. File the alert text as a ticket by hand.
- The platform screens Intelligent Processing (`/intelligent-processing`), System Health
  (`/system-health`) and Pipeline Admin (`/alert-pipeline-admin`) are platform TypeScript pages with
  no native route, so they are not offered. Opening the application shows its alert queue.
- File an alert from the queue. Leave **Start the investigation now** checked to ask for immediate
  dispatch, or clear it to hold the ticket. The imported investigator and reviewer require the
  existing Intelligent Operations Reader role or another Operations role with `app.open`.
  The alert remains filed if dispatch is refused. **Open filed alert** opens that exact ticket
  with its current status, including when the default Open alerts filter omits it.
- Executing a container remediation stays an operator act; nothing is applied automatically.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| alert-rca | promoted alert ticket | T3 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
