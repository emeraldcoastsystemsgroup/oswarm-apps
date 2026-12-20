# Capability Ideator

1.1.14 enforces `403 caller_override_refused` across all 12 caller-override headers (`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`), rejects array/object query pollution, hardens leading-whitespace/NUL/NBSP/ZWSP/BOM/newline CSV formula neutralization & credential scrubbing, adds operator/`@app-admin` `GET`/`HEAD /api/capability-ideator/review/summary` and native `GET`/`HEAD /api/capability-ideator/review/export.md` Markdown briefs, fixes the `412x915` phone Directory horizontal overflow on `.dir-toggle`, and adds `.skip-link`/`<main tabindex="-1">`, clickable `>= 44px` status summary chips, and filtered-empty Clear filters controls in `tools/review.html`.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| capability-discovery | capability discovery report | T3 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
