# Business experience

1.0.8 implements the catalog-bound fail-closed readiness root (`GET`/`HEAD /`), refuses all 12
canonical caller-identity override headers with `403 caller_override_refused` (`Cache-Control:
private, no-store`, `X-Content-Type-Options: nosniff`), enforces strict allowlisted query
validation (`400 invalid_query`), emits RFC-9110 `405 Method Not Allowed` + `Allow: GET, HEAD`
with exact UTF-8 `Content-Length` and empty-body `HEAD` parity across every declared route, and
adds pure-DOM `.skip-link`, `<main tabindex="-1">`, `:focus-visible`, full reduced-motion, and
`Escape` dialog focus restoration polish (building on 1.0.7's fail-closed
`authorizeExperienceAccess`, aligned `featured` bundle, and `>= 44px` phone touch targets).
Proven by `tests/experience-hardening.test.cjs` and `tests/experience-surface-browser.test.cjs`
(Chromium `1440x900` & `412x915`).

Your schedule, projects, documents and explicitly connected business applications.

Owns the entry, configuration, layout assets and skin. Reuses the established platform rendering and transport; member APIs, authorization, relationships, records and provider credentials remain with their owners.

One Staff, Manager or Specialist application role includes Business and every component
the manifest requires, automatically: AI Office, Email Summarizer, Calendar, World, Finance,
Switchboard, Social, Calling Assistant, Marketing Engine, Venture Plan, Payroll, Payments,
Identity and CAD Studio. All version-4 templates cover the full bundle; no component
checkboxes are needed. A missing required application or role blocks the whole reviewed
assignment.

Business requires only applications the public catalog ships. Applications that live only in
the private store are not part of this bundle: an installation that carries them grants their
roles through the private store's own experience, assigned separately.

Calling uses its exact `caller` role; Venture Plan uses `member`; AI Office uses its declared
`admin` role. Catalog-less components use their package-scoped `@app-admin` compatibility
role; none is a portal/swarm administrator. Staff/manager/specialist labels establish no
team membership. Connector consent, workspace membership and provider readiness are
separate setup facts and remain enforced by each component.

Requires core `experience`, `experience-roles`, and migration 185. Review named roles in Access, then open `/api/ui/experiences/business-experience/open`. Direct entry and assets independently require the session and own app.open permission. Composite revoke removes only that source; upgrades require a fresh review.

The registered source checks run without deployment data. Source release does not claim installed acceptance.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **16 / 64 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| assistant-handoff | assistant request | T1 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
