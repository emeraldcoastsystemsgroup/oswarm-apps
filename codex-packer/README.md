# Bot Forge (codex-packer)

An interview that drafts a single-purpose application: one bot, one ticket queue, and the bot's
quality contract in its persona. Open Bot Forge and talk to its concierge; after eight questions it
drafts `<name>/oshal-app.yaml` and `<name>/personas/<name>.yaml`.

## On the native kernel

- The platform's Forge screen (`/api/forge`) and its one-click Inject were platform TypeScript routes
  that wrote packs into the platform workspace. Neither exists natively, so Bot Forge opens as its
  concierge and installs nothing.
- To use a draft: save the two files as a package directory in the store checkout, commit, then
  preview and install it from App Loader (which shows its permissions first).
- Drafted bots reason over what their ticket or conversation gives them; they cannot run commands
  or hold credentials.
- **1.3.3:** The native Bot Forge workspace (`/api/codex-packer/app`) uses pure DOM rendering (zero `innerHTML`, zero client blob URLs), adds a filterable **Starter Blueprints** gallery with 1-click Load into the editor and OIDC-authenticated native attachment exports (`GET`/`HEAD /api/codex-packer/blueprints/summary`, `/blueprints/export.csv`, `/blueprints/export.json` with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, and RFC 4180 formula neutralization), and adds search and `Live`/`Draft` status filtering on **Your Authored Bots**. Proven by `tests/forge-exports.test.cjs` and `tests/forge-exports-browser.test.cjs`.
- **1.3.4:** Added OIDC-authenticated Markdown brief attachment export (`GET`/`HEAD /api/codex-packer/blueprints/export.md`, `bot-forge-blueprints.md`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, exact `Content-Length`), full 7-header caller-override refusal, array query rejection, token scrubbing (`scrubForgeText`), keyboard skip-to-editor link (`#skipForge`), clickable approval summary chips (`#blueprint-approval-chips`), and native **Brief (.md)** link (`#blueprints-export-md`). Proven by `tests/forge-brief-browser.test.cjs`.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| packing-interview | packing interview | T4 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
