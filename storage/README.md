# Storage — Open Swarm app package

1.4.8 adds read-only `GET`/`HEAD /api/storage/local/export.json` (structured Open Swarm local inventory attachment) and `GET`/`HEAD /api/storage/local/notes/export.md` (filtered Markdown notes bundle attachment) with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, and caller-override rejection, plus a keyboard skip-to-content link, clickable pure-DOM category summary pills, and **Export JSON** / **Export Notes (.md)** links on Storage Settings. Proven at `1440x900` and `412x915` by `tests/local-json-notes-export.test.cjs`.

1.4.7 adds read-only `GET /api/storage/local/summary` and formula-safe CSV export `GET /api/storage/local/export.csv` plus a DOM-only **Open Swarm local files** inspector card on Storage Settings (quota progress meter, keyword/category/sort filtering, direct CSV export link, inline `.txt`/`.md` note preview, quick note composer, and confirm-gated note removal). Proven by `tests/local-inventory-export.test.cjs` and Playwright Chromium E2E `tests/local-inventory-browser.test.cjs` (`1440x900` & `412x915`).

1.4.4 makes the Storage Assistant page (`/api/storage/assistant/ui`, and Open the assistant on the audience views) the kernel's one chat window as Storage's concierge, the same window the shell's Concierge opens, with its model menu, New conversation, Recent conversations, Files, Tap to talk and Keep trying; the page draws no chat of its own. It needs a kernel with `/shared/ui/js/jarvis-chat-frame.js` (`00c62f98` or later). Proven by `tests/storage-ux-batch7.test.cjs` and `tests/audience-view.test.cjs`.

1.4.3 names the product Open Swarm in every answer, card, picker label, surface, tool description and persona sentence a person reads or hears, while keeping technical identifiers (`oshal-local`, headers, env vars and paths) unchanged. Proven by `tests/product-name.test.cjs` (Test Lab case `product-name`).

1.4.0 adds `storage-upload-file` (`POST /api/storage/files/upload`, held for the person's approval), a schema-bounded file upload server operation backed by the kernel's `storage.save` intent so files and device captures can be uploaded to the person's configured `FILES` target or a specified connected provider (`dropbox`, `google-drive`, `onedrive`, `github`, or `oshal-local`) and folder path, returning the exact provider and destination location.

1.2.2 adds the family audience view beside the company one (ADR-164 D6): Jarvis (the Home shell) opens this package's first surface with `?audience=family`, and the shared kit paints the same account-scoped card in the family grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

Notes: the assistant's `storage-save-note` tool (held for the person's approval) saves a text note as a `.txt` or `.md` file in the Open Swarm local store through `POST /api/storage/local/save`, never replacing a file of the same name unless asked, `storage-read-file` reads it back through `GET /api/storage/local/read`, and `storage-delete-note` (also approval-held) removes one through `DELETE /api/storage/local/note`. Under the native kernel the local store is the kernel's personal file store (the `storage.*` intents), and `/local/list` lists it there. Proven by `tests/notes.test.cjs` (Test Lab case `notes-save-read`).

Your storage hub (ADR-041): choose where Open Swarm saves generated **code** vs **files**
(GitHub / Dropbox / Open Swarm local), manage targets by chat with the Storage Assistant,
and browse your files.

Carved out of OSHAL core 2026-07-19 (ADR-085 Wave 2). This is a **"skill with a
surface"** carve — only the surface layer ships here:

- **In this package:** the app manifest, the `/api/storage` route (settings page,
  prefs CRUD, Dropbox/GitHub pickers, the Storage Assistant chat endpoint, the
  OSHAL-local list/download endpoints), the two surfaces
  (`tools/storage-settings.html`, `tools/storage-assistant.html`), and a package
  copy of the storage-assistant persona for the registrar.
- **Stays in the OSHAL kernel:** the storage-target + storage-browse skill layer
  (Tier-0b — generators call `saveContent`/`listFolder` there), the
  `oshal_storage_prefs` lazy-DDL chokepoint (owner RLS applied kernel-side), the
  unified file browser at `/api/files` (framework Files tile; also serves the
  career provider), and the storage-assistant bot node (container + registry
  block + core persona, ADR-093 interim).

## Surfaces

| Tile | URL | What |
|---|---|---|
| Assistant | `/api/storage/assistant/ui` | Chat: create repos, set targets, list files |
| Storage Settings | `/api/storage` | Pick where code/files save, per bucket |
| Files | `/api/files` | Unified browser (kernel-served) |

## Install

```bash
node scripts/oshal-app.js install storage
```

No migrations — the prefs table is kernel-owned lazy DDL. Uninstall/toggle never
touches data.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **64 / 256 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| storage-assistant-command | storage command | T1 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
