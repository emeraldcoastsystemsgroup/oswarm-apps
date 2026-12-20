# Social (social) — OSHAL app package

1.7.11 adds owner-scoped saved-drafts filtering/summary (`GET /api/social/content/drafts/summary`), formula-safe CSV
export (`GET /api/social/content/drafts/export.csv`), draft deletion (`DELETE /api/social/content/drafts/:draftId`),
explicit bindings in `authorization.yaml`, and DOM-only Saved drafts stats, network/keyword filters, direct CSV
export, and Delete action in `tools/social-workspace.html`. Proven by `tests/social-drafts-export.test.cjs` and
`tests/social-drafts-browser.test.cjs`.

1.7.0 makes Compose and Workspace one application: the menu has one **Workspace** tile (Feed · Engage · Saved · Compose) and no separate Composer tile. Every Composer capability lives in Workspace · Compose — AI draft, refine chips and free prompt, LinkedIn / X / Facebook publish, the prepare-post handoff (and a direct `?title=&notes=&sourceUrl=` prefill) and connected-application offers. The old `/api/social/composer` address answers a hand-off page to `/api/social/workspace?view=compose` with every query parameter kept (a page since 1.7.2: a kernel relays no redirect from a package, so the 302 answered HTTP 500 there), prepare-post and the Business screen open `social-workspace`, and `tools/social-composer.html` is gone. Proven by `tests/composer-merge.test.cjs` and `tests/workspace-browser.test.cjs`.

1.5.3 adds the family audience view beside the company one (ADR-164 D6): Jarvis (the Home shell) opens this package's first surface with `?audience=family`, and the shared kit paints the same account-scoped card in the family grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

Draft, review, and publish across your networks from one surface (ADR-036/038):
connect LinkedIn / X / Facebook Pages at `/utilities`, then the comms bot drafts a
post in your voice, you review it, and publishing goes out on your per-user
connector token. Nothing posts until you click Publish (the `no-post` 428 gate).
The Signals view reads your social-notification emails (LinkedIn / X / Facebook)
straight from your connected inbox, so nothing is missed on a busy day.

**LinkedIn publishing runs on the kernel's declared connector action** (`create-post` on
`swarm-apps/connectors/linkedin.yaml`), not on a call this package makes itself: the parameters
are checked against the declared schema before any credential work, the approval gate is the
shared risky-write one, the credential is your own brokered token, and a `connector_action_audit`
row is committed **before** the post is sent — if that audit trail is unavailable the publication is
refused (503) rather than made unrecorded. X and Facebook Pages still publish through their own
connector tokens in this package; neither connector declares a write action yet.

Carved out of OSHAL core 2026-07-19 (ADR-085 Wave 2, "skill with a surface" — only
the surface carves):

- **In this package:** the app manifest (ticketType `linkedin-content-post` + the
  LinkedIn Content Assistant workflow), the `/api/social` routes (Workspace
  draft/publish with the confirm gate, the Signals feed read + AI
  organize, Facebook Pages stream + publish, X timeline + follow), the surfaces
  (`tools/social-workspace.html`, `social-signals.html`,
  `facebook-stream.html`), and a package copy of the comms-bot persona for the
  registrar.
- **Stays in the OSHAL kernel:** the communications-bot node (comms container +
  both registry blocks + core `email-summarizer` persona) and the social-writer
  node (`a0…0040`, the ticket workerBot); the **Signals engine** — the
  inbox-ingest cron that fills `oshal_inbox_messages` (category=`social`) from the
  connected Gmail, which this app's Signals view reads; the
  `linkedin`/`twitter`/`meta-business` (+ `facebook`, `google`) platform
  connectors. The LinkedIn Assistant opens Social’s own brief queue and saved draft review.

## Surfaces

| Tile | URL | What |
|---|---|---|
| Workspace | `/api/social/workspace` | Feed · Engage · Saved · Compose: who to engage + draft/refine/publish (the old Composer address `/api/social/composer` opens Compose here) |
| LinkedIn Assistant | `/api/social/linkedin-content-queue/panel` | Queue a brief, generate a draft and approve a saved revision |
| Signals | `/api/social/signals/ui` | Inbox-fed social notifications + AI-organized briefing |
| Accounts | `/utilities` | Connect/disconnect LinkedIn / X / Facebook (kernel-served) |

## Queue-backed LinkedIn posts

Open **LinkedIn Assistant**, enter a topic, brief and up to eight source links,
then queue the request. Social saves the exact brief before it requests the
canonical ticket. Repeating the same brief returns its existing ticket. If
creation cannot be confirmed, the saved brief stays visible for reconciliation.

Choose **Generate draft** to run the existing Social writer against the saved
brief. **Refresh status** reads the ticket’s accepted result. You can edit and
save it to Social’s existing draft library. **Approve saved draft** records
approval of that exact revision. Saving a changed revision requires fresh
approval. Approved drafts can be reopened from this panel.

The queue and drafts use the signed-in owner’s scope. Publishing runs only after
approving an exact saved revision and explicitly confirming the destination
LinkedIn account and public preview; unapproved or edited drafts cannot be
published. Installed rollout requires the separately reviewed transition from
legacy assignments to Social’s named member role.

## Install

```bash
node scripts/oshal-app.js install social
```

Social’s migrations create its focus, settings, saved draft and LinkedIn
request tables. The Signals feed reads the shared inbox and connection state.

### 1.7.12 Saved Drafts JSON Export & Accessibility Hardening

- Added credential-free owner-scoped `GET`/`HEAD /api/social/content/drafts/export.json` (`social-saved-drafts.json`) explicitly bound under existing `app.open` in `authorization.yaml`, upgraded all drafts summary/export endpoints to `Cache-Control: private, no-store` + `X-Content-Type-Options: nosniff`, and rejected array query parameters fail-closed.
- Added native `Export JSON` (`#exportDraftsJson`) alongside `Export CSV` in Saved drafts plus global `[hidden]` safety, a keyboard skip-to-workspace link (`#skipWorkspace`), and `:focus-visible` outlines.

### 1.7.13 Saved Drafts Markdown Brief, Strict Query/Header Guards & Network Filter Chips

- Added owner-scoped Markdown brief attachment export (`GET`/`HEAD /api/social/content/drafts/export.md`, `social-saved-drafts.md`) explicitly bound under existing `app.open` in `authorization.yaml` (`66/256` bindings), strict query allowlist enforcement (`400 unsupported_query_param`), 7-header caller-override refusal (`400 caller_override_refused`), and OAuth/social token scrubbing across all draft summary and export responses.
- Added pure-DOM clickable network summary filter chips (`#savedDraftsNetworkChips`, `>= 44px`) synced bi-directionally with `#savedNetFilter` plus a native `Brief (.md)` (`#exportDraftsMd`) attachment link in `tools/social-workspace.html`. Proven by `tests/social-drafts-brief-browser.test.cjs`.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **128 / 512 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| post-draft | post draft | T2 | none | disable | not yet measured | none recorded |
| signals-briefing | weekly signals briefing | T2 | none | disable | not yet measured | none recorded |
| daily-social-digest | daily digest | T3 | none | disable | not yet measured | none recorded |
| linkedin-content-post | LinkedIn post ticket | T2 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
