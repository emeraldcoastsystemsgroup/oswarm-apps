# Service Ops Public Links

Catalog-less companion package for `service-ops` that serves customer-facing quote, invoice and cleaning visit-report pages over 256-bit unguessable `:token` links (`anonymousRoutes`). Shares the `business-ledger` namespace (`extends: business-ledger`) with `service-ops`.

## 1.0.1 Hardening

- Emits `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex, nofollow` on every response, plus strict `Content-Security-Policy` (`default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`) on rendered HTML views.
- Validates `?format=html|json` and `?download=0|1` fail-closed (`400` on invalid values or array parameters), degrades corrupt stored JSON columns cleanly to empty lists, and adds a `>= 44px` native `Download JSON` (`?format=json&download=1` `Content-Disposition: attachment`) link on customer views.
- Registered unit, live Express `GET`/`HEAD` header, and headless Chromium (`1440x900` & `412x915`) tests in `tests/test-lab.yaml`.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **24 / 64 (declared)**.

No model in the loop (T0): every feature of this application is deterministic code.
<!-- oshal-rating:end -->
