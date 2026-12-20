# Capability Ideation

1.0.4 enforces `403 caller_override_refused` across all 12 caller-override headers (`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`), strict array/object query pollution rejection, hardened leading-whitespace/NUL/NBSP/ZWSP/BOM/newline CSV formula neutralization & credential scrubbing, `HEAD /api/capability-ideation/summary` and native `GET`/`HEAD /api/capability-ideation/runs/export.md` Markdown briefs, plus `.skip-link`/`<main tabindex="-1">`, clickable `>= 44px` status summary chips, filtered-empty Clear filters recovery, and `Escape` mobile row-menu focus restore in `ui/index.html`.

A person-scoped brief composer, Capability directory, and workflow (`capability-ideation`) backed by the app's own inline `ideation-brief-concierge`. Describe a business process, review recorded runs or installed app actions, and hand off briefs to Presentations or Venture Plan when available.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 64 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| capability-ideation-run | capability ideation ticket | T3 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
