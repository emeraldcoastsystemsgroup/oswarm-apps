# AI Office (presentations) — OSHAL app package

AI Office provides direct editable **PowerPoint**, **Word** and **Excel** documents in the shared editor foundation: selectable objects/text/ranges, real properties, undo/redo, durable original-owned revisions, actual Office import/export and the shared AI partner operating on the same saved revision. See [the structured editor contract and supported fidelity](EDITOR.md).

The existing outline generator, ten themes, twenty generated layouts, brand rendering and delivery to Dropbox / Google Drive / OneDrive / GitHub / OSHAL local remain available under **Generation & delivery** (`/api/presentations/sections/ui?legacy=1`).
Carved out of OSHAL core 2026-07-19 (ADR-085 Wave 2). This is a **"skill with a
surface"** carve — only the surface layer ships here:

- **In this package:** the app manifest, the `/api/presentations/sections` route
  (studio surface, theme/layout catalog, "My decks" list, deck-builder guide chat,
  pptx/docx/xlsx generation, Office import, owner-scoped delete, approval-gated
  email-it and explicit-confirmation Slack file delivery), the studio surface (`tools/presentations.html`), and a package copy of
  the deck-builder persona for the registrar.
- **Stays in the OSHAL kernel:** the deck-generation ENGINE
  (`@/features/presentation-generation` — renderers, themes, layouts, office-import;
  a contracted Tier-0b kernel skill other packages call too), the legacy Presentron
  proxy at `/api/presentations` (framework Settings service-runtime tile), the
  storage-target save layer (ADR-041), the email senders, and the deck-builder bot
  node (container + LOCAL-registry block + core persona, ADR-093 interim).

## Roadmap specs

| Doc | What |
|---|---|
| docs/meeting-recap-spec.md | Recording → timeline of text+images → summary with highlighted screenshots → review PPTX. Pipeline proven on the recorded requirement sessions (166 min, three recordings); local-only transcription, faces cropped, one reasoning step. |

## Surfaces

| Tile | URL | What |
|---|---|---|
| AI Office | `/api/presentations/sections/ui` | Authoring workspace with slides, document sections or a sheet grid, visible file actions and an AI partner; the walkthrough is optional. Deep link: `?kind=pptx\|docx\|xlsx&starter=<id>&theme=<id>&topic=<text>` opens the studio on that purpose (a kind alone opens its editor) |
| Starters | `GET /api/presentations/sections/starters` | The purpose-first starter catalog (`src-routes/office-starters.ts`): per kind, grouped — a document is a resume, a flyer, a letter, a report; a spreadsheet is a budget, a plan, a tracker, an invoice; a deck tells a story, explains, runs a meeting or sells. Served like `/themes` so the studio and the Create front door render one catalog |

The normal route opens the authoring workspace directly. Select a format, add a slide,
section or sheet, or open a file. File actions remain above the editor. The slide rail
scrolls independently, and the phone **AI** inspector opens the shared assistant. The legacy **Walkthrough** remains in Generation & delivery; audience views retain their separate shell behavior.

The following generation, storage and brand sections describe the retained **Generation & delivery** studio. Structured editing persists its own revisions and exports the actual edited document.

## Where your file goes (ADR-043 item A)

The action bar carries a save-target chip such as **Saving to Google Drive / Decks**. It tells
the caller where the next Generate will put the artifact before spending a render. Clicking the
chip opens Options and focuses the existing **Save to** control; choosing an override refreshes
the chip immediately and labels the selection **(just this one)**.

`GET /api/presentations/sections/destination` returns
`{ provider, folder, repo, subfolder, isDefault }` for the authenticated caller. A validated
`?provider=` previews an override without persisting it, anonymous requests return `401` before
any preference read, and resolution failure returns `502` rather than a guessed destination.
Artifacts land beneath the deck-builder bot's `oshal/{bot-id}` subfolder on the resolved target.

`tests/presentations-destination.test.mjs` exercises the compiled route through its framework
seams and pins the surface-to-endpoint contract, including provider-list parity.

## Your brand (2.13.0)

When the signed-in person has a brand kit in Create, the studio reads it in their own session
(`GET /api/create/brand-kit`; without Create access or a kit nothing below happens). It badges
the built-in look nearest the kit as **Closest to your brand**, then asks
`POST /api/presentations/sections/brand-look` for the exact look. The body is
`{ base, colors, fonts }`: the nearest look's id, the kit's five role colors and its heading and
body faces. The kernel's `brandTheme` builds the look from that body: the kit's colors and faces on
the base look's layout, cover and decoration, with the id `brand:<base>`.

**Your brand** then leads both look galleries. It is picked only when nothing else chose a look (a
deep link, a starter, a click or a reopened file). Generate, Email and Slack send the kit as
`brand` in place of a theme id. The server rebuilds and validates the kit on every render, so the
.pptx, .docx and .xlsx come out in the kit's exact colors and faces. The response and the
caller's `oshal_presentations` record name the look `brand:<base>`, so a file's record says it was
drawn in a brand look and on which layout. Reopening a saved brand file picks today's brand look.

An invalid kit is a `400` with `error: invalid_brand_look` and the engine's reason. The check runs
before any outline draft, render, save, record or send. If the brand look cannot be built or
reached, the nearest built-in look stays picked. This needs a framework whose deck engine has
`brandTheme` (core ADR-103 addendum). On an older framework `POST /brand-look` fails, and the
studio keeps the nearest built-in look as in 2.12.

## Install

```bash
node scripts/oshal-app.js install presentations
```

Structured editing declares `migrations/002-office-editor.sql` and its native companion for documents, immutable revisions, sealed retries and retained originals. The legacy `oshal_presentations` generator table remains lazy DDL. Installation/toggling preserves existing data; the new catalog does not silently assign roles. See [EDITOR.md](EDITOR.md).

## Test Lab catalog (2.12.5)

[tests/test-lab.yaml](tests/test-lab.yaml) registers every shipped test and preserves the existing `package-readiness` smoke ID. Registration does not execute tests. An authorized operator can run the supported Node suites from the AI Test Lab against a sealed package snapshot; versioned results record the source revision and sandbox cleanup.

| Test entry | Level | Execution boundary |
| --- | --- | --- |
| `tests/presentations-surface-parse.test.js` | unit | Isolated Node runner; synthetic data only |
| `tests/presentations-starters.test.js` | unit | Isolated Node runner; synthetic data only |
| `tests/presentations-destination.test.mjs` | unit | Isolated Node runner; synthetic data only |
| `tests/presentations-guide.test.mjs` | unit | Isolated Node runner; bounded Guide actions only |
| `tests/presentations-guide-artifact.test.mjs` | integration | Disposable local store; real kernel PPTX renderer; no provider or recipient |
| `tests/presentations-guide-browser.test.mjs` | browser | Disposable Chromium; shipped AI Office DOM, same-origin Guide/Generate and owner-scoped local receipt; no external traffic |
| `tests/presentations-slack-delivery.test.mjs` | integration | Rendered Office artifact handed to an injected owner Slack token; confirmation refusal and no real network |
| `tests/presentations-brand.test.js` | unit | The surface's own brand code in a script context: nearest look, the exact brand look, what renders send, reopening |
| `tests/brand-look-render.core.spec.mjs` | integration | Compiled route with the framework's own deck engine (`OSHAL_CORE_ROOT`); brand colors and faces read back from each generated file; refusals before any draft, save or send |

The Guide-to-artifact acceptance tests prove the signed-in Guide response, editor bridge vocabulary, real PPTX structure, owner-scoped local receipt, and absence of email/delete side effects. The Guide requests direct, non-agentic reasoning because the bot proposes bounded JSON editor actions; the browser applies only validated actions and never gives the bot an editor tool or external send permission. A protected remote turn also requires the controller's configured provider authority stamp. The browser case walks the shipped AI Office HTML from its Guide entry path through the visible editor and Generate control over same-origin loopback HTTP, while rejecting external traffic. The Slack case proves the explicit-confirmation and owner-token handoff with an injected upload seam. These are disposable local proofs: they do not contact accounts, providers, mailboxes or live business records, so they do not claim live connector delivery or external-recipient acceptance. Teams, Twilio and expiry/recipient proof remain open. Package readiness remains a separate metadata-only probe.

## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **128 / 512 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| ai-outline-draft | deck, document or sheet outline | T2 | none | template | not yet measured | none recorded |
| deck-guide | guide chat turn | T2 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->

## Editing workspace

The presentation editor has a thumbnail rail and a single selected slide with a compact
edit toolbar. The workbook editor has sheet tabs, a cell grid and a value/formula bar.
Documents have selectable editable sections. The outline remains the authoritative
content passed to the existing import/export routes; advanced structured content stays
available in the outline inspector.

The existing deck-builder Guide stays beside the desktop workspace and opens from
**AI partner** on a phone. It receives the
selected slide/section/sheet and cell, and proposes bounded edits. Review the complete
proposal and choose **Apply changes** or **Discard**. A proposal for an older draft is
refused after a human changes the content, title, format or theme.

These are structured draft editors. Slide previews approximate the generated artifact;
the document draft is not a pagination engine. XLSX numeric rows retain exporter-generated
totals, while formulas typed into pipe-table cells are stored as text and are not evaluated.
Native PowerPoint object manipulation and a general Excel calculation engine remain open.

Open `/api/presentations/sections/ui?kind=pptx&workspace=1`, `?kind=xlsx&workspace=1` or `?kind=docx&workspace=1` in your
signed-in OSHAL host. **Generate** uses the existing owner-scoped save destination;
**My files** opens saved artifacts without hiding the AI partner.

Saved drafts now retain every section and raw body line. Only records marked as complete
source can be edited or resumed from the list. Older records contain a cropped preview;
download their original file and use **Open a file** rather than regenerating that preview.



### Document paragraphs and pending cell edits

Document sections accept ordinary blank-line paragraphs. The outline remains the
single source: unambiguous drafts use the existing plain block syntax; ambiguous
paragraphs use a local closed `oshal-office-outline/1` JSON profile with `format` and
`sections`, each section containing only `title` and `content`. Its bounds are100
sections,200-character single-line headings,256KiB per body and1MiB total serialized
source. This profile is parsed by the editor; generation still receives the existing
`sections[].title/content` payload, never a new renderer directive. Full saved source
version2 retains blank entries for reload/edit/regenerate. Legacy plain outlines and
structured slide/table/chart content remain supported. Document Undo/Redo operates
on the same draft. This is not full Word layout or DOCX import/export fidelity proof.

Pending cell values are committed before another cell/sheet/format, export or Guide
handoff. Invalid cell text stays available for correction; Escape explicitly discards
it. Pending source-inspector text blocks switching until Apply source or Escape.
Formulas remain stored text; no additional calculation engine is claimed.

Actual Chromium source tests exercise default entry,50-slide scrolling/viewport
geometry, phone chat focus, draft history, paragraph generation payload and saved
source reopen. Catalog/Guide/generation responses are named HTTP fixtures; these
cases do not prove installed providers or independently decoded DOCX files.
