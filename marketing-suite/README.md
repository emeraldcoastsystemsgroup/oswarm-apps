# Marketing (marketing-suite) — OSHAL application GROUP

One front door for taking a product to market. This package carries **no code**: it binds
installed applications into one toolbar and one setup page, and every tile is borrowed from a
member by name, so a member that renames a surface fails this group instead of leaving a dead tile.

Design and phases: `docs/apps/marketing-suite-spec.md` in the core repo. Open work with done-when
criteria: `marketing-engine/BACKLOG.md`.

## Members

| Member | What it brings |
|---|---|
| marketing-engine | the campaign board, per-channel consent, the weekly scorecard, budget decisions |
| switchboard | the compose desk and the scheduled calendar |
| social | LinkedIn and Facebook presence, the signals you follow, connected accounts |
| brand-graphics | campaign graphics |
| presentations | decks and documents |
| video | video clips |

Installing the group resolves every member fail-closed, and a member cannot be uninstalled while
the group is active.

In Native, a Marketing group grant opens the campaign board, Switchboard Compose and Calendar,
and Social Workspace and Accounts. Ask your administrator for Brand Graphics Reader, AI Office
Viewer, and Video Studio Reader access if you need their screens. Your administrator can assign
additional roles for editing and production. Feeds appears when the optional Feeds app is installed
and you have access to it.

**Finance is deliberately not a member yet.** Holding a campaign budget as a finance project is
phase P2 in the spec; until that link exists, making finance a member would force a personal
finance app on anyone who installs this group.

## The setup page

The group declares five steps in `setup:`. Each readiness check uses the signed-in person's own
member data. If Setup is unavailable in your Cockpit, open the relevant member from the toolbar.

1. **Create your first campaign** — until one exists the daily ingest has no owner and no Monday
   review ticket is produced.
2. **Turn on a channel and set its daily cap** — a channel counts as armed only when it is enabled
   *and* its cap is at least one. A cap of zero means never.
3. **Set up email sending** — needs both the deployment's sender address and your own Resend
   connection.
4. **Connect Facebook** — from the social app.
5. **Pick the signals you follow** — from the social app.

## What this group does not do

It arms nothing. Every outward action still belongs to its member app and its gates: per-channel
consent that defaults OFF, a daily cap, an explicit confirm, and a run ledger that records refusals
as well as sends.

## Verification (`tests/test-lab.yaml`)

- **`toolbar-contract` (`tests/toolbar.test.cjs`):** Verifies the group carries zero executable code or executable directories on disk, matches `audits/marketing-suite.json` and `marketplace.json` versions, pins `ribbon.defaultView: marketing-engine`, keeps Monday review `tickets` visible, borrows unique non-deprecated same-origin surfaces from all six required members, enforces member `authorization.yaml` `<= 256` HTTP bindings with zero collisions, wires every Setup step to a declared readiness probe and borrowed fix surface, and keeps `optional.connectors` equal to the exact member union.
- **`marketing-ribbon-browser` (`tests/marketing-ribbon-browser.test.cjs`):** Real-Chromium Playwright E2E at `1440×900` desktop and `412×915` phone verifying `.skip-link` -> `<main tabindex="-1">`, default Marketing Engine launch, clickable `>= 44px` band summary chips, filtered-empty Clear filters recovery, `Escape` mobile drawer focus restore, XSS-inert destination search, `private, no-store`/`nosniff` member headers, navigation across Create/Publish/Listen/bottom tray surfaces, Setup readiness jumps, `>= 44px` controls, and zero horizontal overflow.
- **`native-member-views-browser` (`tests/native-member-views-browser.mjs`):** Signed-in Native multi-actor access proof across member grants and outside-actor refusal.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

No model in the loop (T0): every feature of this application is deterministic code.
<!-- oshal-rating:end -->
