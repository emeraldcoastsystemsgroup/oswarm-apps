# Create image editor

The shared editor foundation places the open canvas between the Layers pane and
the Format inspector. One app row holds the image's document menu (its name ▾:
New, Open…, My projects, Save a copy, Export…, the image name, Save automatically,
PSD original and report, and Delete image last), Undo, Redo, a Saved caption and
one primary: **Add** on a phone, which opens the Insert sheet, and **Export** on a
desktop once the canvas has content. On a desktop the Insert tools (Image, Text,
Rectangle, Ellipse, Draw, Vector pen, Adjustment layer, OSHAL files, Templates)
are a 48px icon rail beside the Layers list; on a phone the panes open from the
shell's bottom bar (Layers, Properties, Concierge) as sheets. The canvas bar holds
the **Select** tool and Zoom; Select's shape, Whole image and Clear region, and
the pen's Closed path, Finish vector and Cancel vector, appear there only while
their tool is on, and the bar keeps one height so the canvas never moves.

Format is the shared inspector, the only layer form: layer name, geometry,
appearance, outline, shadow and text (with the brand, basic and Office fonts)
plus **Flip horizontal** and **Flip vertical** toggles
through Create's existing validated operations. With nothing selected it shows
the canvas: width, height, background and Transparent. Its More tools holds the
selected layer's advanced tools (image mask, filters and crop; vector path;
adjustment), the brand swatches and the region and generate panels. The concierge
starts closed; its one entry opens it. Save and the existing concierge/Jarvis
handoff settle focused property edits first. Invalid or stale fields remain
available to correct or explicitly discard. Locked layers and withdrawn
permissions retain the same refusal behavior as other edits.

The reusable UI is served by the kernel at `/shared/ui/js/editor-foundation.js`
and `/shared/ui/css/editor-foundation.css`; this package owns its adapter, model,
history, rendering, original-owner storage and AI tools. An older kernel without
these assets keeps the canvas, Layers and Insert tools but has no layer form,
because Format is the shared inspector. The source browser fixture uses
isolated synthetic projects and a named assistant-update seam; it does not prove
an installed provider's natural-language tool selection or format parity.

Create 1.5.0 adds manual layered-image editing to the Create workspace. Open
**Create → Image editor**, the **Image design** quick start, or
`/api/create/editor`. Home's saved image cards reopen their exact project.

The historical 1.5.0 installation used published source
`b92013b48d6f705138617b5816c7d49581a28257`. Final native acceptance and four installed
Lab runs totaling 45 checks pass; [installation status](README.md#image-editor-installation-status)
records the deployed core/image, final cleanup and the earlier native checkpoints.

The current **1.6.0** installation adds the image templates below at source
`54c1e7890ee8352ba85e23ff9bfacdf2bbb1d2aa`. Its
[installation record](README.md#image-template-installation-status) separates
37 new plus 93 retained local checks, 58 installed Node checks and native
standalone edit/save/reopen/export acceptance after a recovered origin stall.

This is the first commissioned editor release. Regional AI regeneration, video
timelines, shared projects and desktop-editor interchange remain in BACKLOG.md.

## Working with a design

1. Upload a PNG, JPEG or WebP, choose an image through **OSHAL files**, or begin
   with text and shapes. Clipboard image paste also adds an independent image layer.
2. Select a layer on the canvas or in the stack. Drag to move; drag its corner to
   resize. Properties provide exact position, size, rotation and opacity. Arrow
   keys nudge one pixel, or ten with Shift.
3. Arrange, duplicate, hide or lock layers. Text remains editable. Rectangle,
   ellipse and freehand drawing layers retain their own properties. Image crop
   percentages select the source region without replacing the original image;
   brightness, contrast and the image filters below remain editable adjustments.
4. Set canvas dimensions and background in **Format** with nothing selected
   (press an empty part of the canvas). Zoom affects the workspace preview only.
5. Saving is automatic: once a new image has content it is saved as a private
   project after a pause, and later edits save the same way, when the role
   permits it. The caption beside Redo says Saved, Saving… or Not saved. Turning
   **Save automatically** off in the document menu brings back a **Save** button;
   Ctrl+S saves at any time. Undo/redo is local and bounded; saved revisions
   survive reopening. **My projects → Revisions** restores an earlier snapshot as
   a new edit.
6. Export a PNG, a JPEG, or an **Editable project** JSON file. Export saves pending
   edits first and checks current server export permission. PNG retains alpha;
   JPEG composites transparent pixels onto white. Editable JSON embeds the raster
   assets so supported layers can be imported into another authorized account.

A conflicting save does not overwrite a newer revision. Autosave pauses and the
draft stays in the current canvas. Reopen the saved project or use **Save a copy**.
Network failures stop automatic retries until another edit or an explicit Save
(the Save button returns beside the caption after a failed save).

## Blend modes and layer effects (1.20.13)

Paint layers (`image`, `text`, `rect`, `ellipse`, `freehand`, `path`) and `group` layers accept optional `blendMode` (`normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `difference`, `exclusion`) plus `shadow` (`{ color, opacity, blur, offsetX, offsetY }`) and outer `glow` (`{ color, opacity, blur }`). Canonical `normal` and unset effects are omitted from normalized JSON; using non-normal blend modes or effects upgrades the document to version 4 and enforces the aggregate bounded effect pixel budget. Adjustment layers refuse blend modes, shadows and glow; groups must clear `blendMode`, `shadow` and `glow` before ungrouping.

- **On screen:** Select any unlocked paint or group layer to pick **Blend mode**, toggle **Shadow**, and toggle **Outer glow** (color, opacity, blur) in the Format inspector, all routed through validated undo/redo and autosave history.
- **By concierge tool and exports:** `create-apply-edits` accepts `blendMode`, `shadow`, and `glow` in `add` and `update` patches (`'normal'`/`null` clears them). Canvas2D preview and PNG/JPEG export composite isolated layers with the exact W3C `globalCompositeOperation` blend mode and drop-shadow/outer-glow passes; SVG export emits `style="mix-blend-mode:<mode>"` groups and `<feDropShadow>` definitions. Read-only editor context exposes active `blendMode`, `shadow`, and `glow`. No route, permission, migration, or `authorization.yaml` change is introduced.

## More color controls (1.20.14)

Both `image` layers and `adjustment` layers accept bounded `hue` (`-180..180°`), `vibrance` (`-100..100%`), `temperature` (`-100..100`, positive warm / negative cool), and `sharpen` (`0..100%`). Neutral `0` values are omitted from normalized JSON so untouched projects preserve their exact prior schema and serialization.

- **On screen:** Select any unlocked image or adjustment layer to drag **Hue**, **Vibrance**, **Temperature**, and **Sharpen** sliders (with live numeric readouts) inside the Format inspector, routed through validated undo/redo and autosave history.
- **By concierge tool and exports:** `create-apply-edits` accepts `hue`, `vibrance`, `temperature`, and `sharpen` on `add` and `update` patches for image and adjustment layers (`0` clears them). Canvas2D preview and PNG/JPEG export share deterministic pixel processing (`applyColorControls` in `tools/editor/renderer.mjs`) applied in one fixed order (temperature, HSL hue rotation, chroma-weighted vibrance, and alpha-aware unsharp sharpening). Read-only editor context exposes non-zero color controls on selected image or adjustment layers. No route, permission, migration, or `authorization.yaml` change is introduced.

## Touch pinch-to-zoom, two-finger pan & phone pass (1.20.32)

Navigate large canvases smoothly on phones and tablets without stray layer moves or page scroll:

- **Two-finger touch gestures:** Pinch two fingers apart or together anywhere inside `#canvasViewport` (`tools/editor/touch-viewport.mjs` + `editor-interactions.mjs`) to smoothly zoom (`10%..800%`) around the pinch midpoint while panning with two fingers simultaneously. When a second finger lands while a single-finger drag or edit has started, the single-finger gesture cancels and reverts immediately so layers never stray and undo history stays untouched.
- **Live zoom readout & desktop wheel:** Continuous zoom levels appear as a live custom percentage on `#zoom` (`#zoomCustomOption`) and snap cleanly back to `Fit` or any preset (`25%`, `50%`, `100%`, `200%`). On desktop, `Ctrl/Cmd + wheel` zooms around the cursor. `.canvas-viewport` enforces `touch-action: none; overscroll-behavior: contain` and `html, body` clip horizontal overflow so `412px` phone editing (pinch, pan, image placement, text editing, PNG export) stays free of horizontal page scroll. Zero route, permission, migration, or `authorization.yaml` changes.

## Generative region edit through the concierge (1.20.33)

Ask the `create-editor` concierge to regenerate a selected region ("replace this cup with a plant") with the exact same cost disclosure and before/after safety as the on-screen **Change a region** panel:

- **Explicit cost consent first:** The concierge calls read-only `create-region-edit-provider` (`GET /api/create/region-edit-provider`) before proposing anything, states the configured service and cost class (`free` or `paid`) clearly in the approval card, and passes matching `maxCostClass` into approval-held `create-propose-region-edit` (`POST /api/create/projects/:id/region-edits`). If the provider changes cost class or is unavailable, generation is refused (`region_edit_cost_cap_exceeded` / `region_edit_provider_unavailable`) with zero provider calls and zero spend.
- **Active drawn region & unchanged until accepted:** Regions drawn on screen sync automatically to `PUT /api/create/projects/:id/active-region` so `create-propose-region-edit` can target the drawn outline directly via `useActiveRegion: true` (or accept an explicit `selection` from `create-select-region`). Read-only `create-read-region-edit` inspects candidate status and before/after assets while the saved project remains untouched at its prior revision until the person explicitly approves `create-accept-region-edit` (or discards via `create-reject-region-edit` / `create-cancel-region-edit`). All six tools reuse existing `project.view`, `project.read`, `project.change`, and `project.generate` permissions in `authorization.yaml`.

## Generative expand & text-to-image cost disclosure (1.20.34)

Extend any design outward with AI fill or add a generated picture layer while seeing the provider and cost class up front, with single-step Undo:

- **Expand canvas (AI fill):** Inside Format → More tools (`#expandCanvasPanel`) or via concierge tool `create-expand-canvas` (`POST /api/create/projects/:id/expand-canvas`), enter positive pixel margins on `top`, `right`, `bottom`, and/or `left` (`0..2048` px per side, bounded by `8192 px / 32 MP`). `#expandCost` (and `create-region-edit-provider`) disclose the configured image service and cost class (`free` or `paid`) before sending; `maxCostClass` is mandatory and refuses silent cost escalation (`409 region_edit_cost_cap_exceeded`). All existing root layers shift cleanly by `(+left, +top)` over the newly generated backdrop layer so every photo, text, vector, and nested group stays editable and **Undo** (or `create-restore-revision`) restores the exact prior canvas in one step.
- **Generate an image with cost disclosure:** `#generateImagePanel` now displays `#generateCost` before clicking **Generate image**, matching concierge `create-generate-image` (`POST /api/create/generated-images`, free provider only) and landing the picture as a new undoable layer.

## Licensed stock images & attribution (1.20.35)

Search and place curated CC0 1.0 Public Domain visuals directly onto any canvas with source and licence metadata stored permanently on the owned asset:

- **On screen:** Press **Stock images** (`#browseStock` in Insert tools or **Open… → Stock images…** `#browseStockMenu`) to open `#stockDialog`, filter by keyword or category (`Landscapes`, `Backgrounds`, `Business`, `Abstract`, `Textures`, `Icons`), inspect previews and licence badges (`CC0-1.0`), and press **Place on canvas**. The server rasterizes the stock asset into your private asset library (`/api/create/project-assets/<uuid>`) and commits one undoable revision. Every placed stock layer displays a compact licence badge right on its `#layers` row and full **Source & licence** credit (`#imageAttribution`) in Format → Image properties across reloads, copy/paste, and multi-format resizes.
- **By concierge tool:** Read-only `create-search-stock` (`GET /api/create/stock`, `auto`, `[project.view]`) searches the curated stock catalog and returns each item's `id`, dimensions, and licence attribution; approval-held `create-place-stock` (`POST /api/create/projects/{input.id}/place-stock`, `ask`, reusing `[project.view, project.read, project.change]`) stores and places the stock image as an owned layer with persisted attribution in one immutable revision.

## Consent-gated visual readability & layout inspection (1.20.36)

Let Create inspect the actual rendered pixels of your current project — with your explicit consent — to check headline contrast over photos, detect clipping, and measure dominant colours:

- **On screen:** Inside Format → More tools (**Visual readability check**, `#visualInspectPanel`), tick the opt-in consent box (`#visualInspectConsent`, unchecked by default), optionally enter a question (such as `"Is the headline readable over the photo?"`), and press **Inspect picture & readability** (`#runVisualInspect`). The server renders a bounded (`<= 512 px`) owner-only composite plus each visible text layer's exact underlying backdrop via `sharp`, measures W3C WCAG 2.1 contrast (mean + worst-decile contrast), and shows a clear readable/low-contrast verdict, preview thumbnail, per-layer contrast breakdown, and dominant colour swatches without modifying your project.
- **By concierge tool:** Approval-held `create-inspect-visual` (`POST /api/create/projects/{input.id}/visual-inspect`, `ask`, reusing `[project.view, project.read]` permissions only) requires `consent: true` on every call and returns the exact pixel-measured WCAG contrast findings, grounded plain-language answer, dominant colour palette, and bounded owner-only PNG render snapshot (`<= 512 px`) so the assistant accurately distinguishes legible from illegible layouts.

## Font library & custom font upload (1.20.31)

Choose from a 24-font curated catalog across sans, serif, display, handwriting, and monospace styles, or upload your own licensed TrueType (`.ttf`), OpenType (`.otf`), WOFF (`.woff`), or WOFF2 (`.woff2`) font files up to `2 MiB` (max 64 custom fonts per person):

- **On screen:** Open **Fonts & upload…** (`#manageFonts` → `#fontsDialog`) in the Format inspector to browse the curated catalog, confirm that you have the right to use a font file, and upload it into your private owner-scoped library. Uploaded fonts immediately register via browser `FontFace`, appear at the top of the Format **Font** picker (`<name> · uploaded`), render in Canvas2D preview and PNG/JPEG/WebP exports, and can be removed at any time.
- **By concierge tool:** Read-only `create-list-fonts` (`GET /api/create/fonts`, `auto`, `[project.view, project.read]`) returns both the 24 curated built-in families and every custom font the person uploaded so the concierge can set any available font by exact name via `create-apply-edits` (`fontFamily`). Storage uses chunked immutable `create_fonts` + `create_font_parts` (`migrations/007-create-fonts.sql` with `FORCE ROW LEVEL SECURITY` and `migrations/native/004-create-fonts.sql`), bound in `authorization.yaml` reusing existing `[project.view, project.read, project.change, project.delete]` permissions only.

## Selections as a tool (1.20.30)

Read the exact region outline currently drawn in the editor, create geometric selections programmatically, or mask a drawn/computed region through the concierge with exact pixel parity with on-screen controls:

- **Active drawn region sync:** When the editor is connected to the live server (`GET /api/create/permissions` reports `activeRegion: true`), drawing or clearing a Lasso, Rectangle, Ellipse, Whole image, or Tap select outline syncs the validated source-pixel selection to owner-scoped `PUT`/`DELETE /api/create/projects/:id/active-region` (never exposing raw outline points on the passive `editor-context.mjs` surface bridge).
- **By concierge tool:** Read-only `create-read-region` (`GET /api/create/projects/{input.id}/active-region`, `auto`, `[project.view, project.read]`) inspects the active drawn region's exact validated points, bounds, and readiness; `create-select-region` (`POST /api/create/projects/{input.id}/select-region`, `auto`) now supports `box`, `ellipse` (64 vertices), `lasso`, and `whole` in source or `normalized: true` coordinates alongside `subject` and `point`; and approval-held `create-mask-region` (`POST /api/create/projects/{input.id}/mask-region`, `ask`, `[project.view, project.read, project.change]`) applies the active drawn region (`useActiveRegion: true`) or an explicit selection with `action` (`replace`, `add`, `subtract`, `intersect`), `feather` (`0..64`), and `inverted`, matching on-screen **Mask from selected region** and **Apply region to mask** pixel-for-pixel as a new immutable revision.

## Skew, perspective & warp (1.20.28)

Tilt any paint layer or group with horizontal/vertical skew, bend it into 4-corner projective perspective, or curve it with an Arc, Flag, Bulge, or Wave warp while keeping the original uploaded image and vector/text source completely intact:

- **On screen:** Select any unlocked paint or group layer and expand **Skew, perspective & warp** (`#transformControls`) in the Format inspector. Adjust **Skew X / Skew Y** (`-60..60°`), toggle **Perspective handles** (`#perspectiveMode`) to drag any of the four cyan corner handles directly on `#artboard` (or type exact `%` corner offsets), pick a **Warp style** (`arc`, `flag`, `bulge`, `wave`) with **Warp bend** (`-100..100%`), or press **Reset transform** (`#resetTransform`). Every change commits as one undoable step, survives save and reopen, and keeps original uploaded images untouched.
- **By concierge tool & exports:** Approval-held `create-transform-layer` (`POST /api/create/projects/{input.id}/transform-layer`, `ask`, reusing `[project.view, project.read, project.change]`) or `create-apply-edits` `update` applies `skewX`, `skewY`, `perspective`, `warp`, or `reset: true` as a new immutable revision. Canvas2D preview/export (`renderer.mjs`) and server `sharp` raster export (`create-raster-export.ts`) share `tools/editor/transform-warp.mjs` so browser and server PNG/JPEG/WebP/TIFF exports match identically, and SVG export emits `skewX`/`skewY` transforms.

## Spot heal and clone stamp retouch (1.20.27)

Remove small blemishes, specks, or unwanted objects — or duplicate clean texture from another part of the photo — completely locally with zero external image provider required, while keeping the original uploaded image untouched:

- **On screen:** Select any unlocked image layer and open **Retouch** inside `#imageProperties`. Choose **Spot heal** or **Clone stamp** in `#retouchTool` and adjust **Brush radius** (`#retouchRadius`, `1..128` source pixels, default `18`). With **Spot heal**, brush directly over a blemish to fill it smoothly from surrounding pixels via harmonic boundary inpainting. With **Clone stamp**, `Alt`-click the image (or enter **Source X / Y** in `#retouchSourceX`/`#retouchSourceY`) to set the sample anchor, then brush to stamp soft-feathered pixels from that offset. Every stroke commits as one undoable edit (`Undo` or **Clear retouch** `#clearRetouch` restores the untouched source immediately; `Esc` exits retouch mode).
- **By concierge tool & server export:** Approval-held `create-retouch-image` (`POST /api/create/projects/{input.id}/retouch`, `ask`, reusing `[project.view, project.read, project.change]`) applies `action: 'heal'`, `action: 'clone'` (with `source`), or `action: 'clear'` in source pixels (or `normalized: true` `0..1` fractions) as a new immutable revision. Browser Canvas2D (`renderer.mjs`) and server `sharp` export (`create-raster-export.ts`) execute the exact same shared `applyRetouchStrokes` engine (`tools/editor/retouch.mjs`) before mask, crop, and transform so on-screen PNG/JPEG/WebP exports and concierge PNG/JPEG/WebP/TIFF exports render identical retouched pixels.

## Export formats, output size, quality, PDF 1.4 & layered PSD export (1.20.26 – 1.20.29)

Export finished raster images, print-ready single-page PDF 1.4 documents, and layered Photoshop PSD v1 files at the exact size, format, and compression quality you need — both from the editor Export menu and through the concierge:

- **On screen:** Open **Export** (`#exportMenu`, or **Image menu → Export…** on a phone) to choose **PNG image** (`#exportPng`), **JPEG image** (`#exportJpeg`), **WebP image** (`#exportWebp`), **PDF document** (`#exportPdf`), or **Photoshop PSD** (`#exportPsd`) alongside **Output size** (`#exportScale`: `0.5×`, `1×`, `2×`, or `Custom width` `#exportWidth` `1..8192` px, aspect-preserving up to 32 MP; PSD capped at `2048 px` / `4 MP`) and **Quality (%)** (`#exportQuality`, `10..100`, default `92`, applied to JPEG, WebP, and PDF). PNG, WebP, and PSD preserve transparency; JPEG and PDF flatten transparent pixels onto white.
- **By concierge tool & server download:** Read-only `create-export-image` (`POST /api/create/projects/{input.id}/export-image`, `auto`, reusing `[project.view, project.read, project.export]`) renders finished `png`, `jpeg`, `webp`, `tiff`, `pdf` (PDF 1.4), or `psd` (layered 8-bit RGB PackBits PSD v1 preserving layer order, Unicode names, bounds, opacity, visibility, lock state, and blend mode keys) at the requested `scale` (`0.25..4`) or `width`/`height` (`1..8192`, max 32 MP; `2048 px` for PSD) and `quality` (`10..100`), returning exact dimensions, byte count, SHA-256 digest, and authenticated binary `downloadPath` (`GET /api/create/projects/:id/export-image`). Exported `.psd` files round-trip directly through Create's own binary `psd-reader.mjs` parser.

## Automatic selection — Tap select & Select subject (1.20.25)

Select a distinct object or foreground subject in one tap without tracing a lasso by hand:

- **On screen:** Enable **Select** (`#regionMode`), choose **Tap select** (`wand`) in `#regionShape` (optionally adjusting **Tolerance** `1..100`, default `32`), and click or tap any object on the image — or press **Select subject** (`#selectSubject`) to automatically outline the main foreground subject. Both produce a standard validated Create region (`kind: 'wand'`) displayed on the `#selection` overlay canvas, ready immediately for **Mask from selected region**, **Apply region to mask** (`add`/`subtract`/`intersect`), or **Change a region**.
- **By concierge tool:** Read-only `create-select-region` (`POST /api/create/projects/{input.id}/select-region`, `auto`, reusing `[project.view, project.read]`) runs the exact same shared `extractRegionAtPoint` (`mode: 'point'` with source pixel or `normalized: true` coordinates) and `extractSubjectMask` (`mode: 'subject'`) segmentation over the owner's uploaded asset via `sharp`, returning the validated `selection` and `summary` bounds ready to inspect or pass directly into `create-apply-edits` `mask`.

## Remove background in one action (1.20.24)

Isolate a foreground subject from a plain or lightly shaded background in one step while keeping the original uploaded image untouched via a non-destructive polygon mask:

- **On screen:** Select any unlocked image layer, optionally tune **Background tolerance** (`#bgTolerance`, `1..100`, default `32`) inside **Image mask**, and press **Remove background** (`#removeBackground`). The mask attaches as a single undoable edit compatible with feather, invert, mask brush, disable/remove mask, save/reopen, and transparent PNG export; **Undo** restores the unmasked original immediately.
- **By concierge tool:** `create-remove-background` (`POST /api/create/projects/{input.id}/remove-background`, held for approval, reusing `project.view` + `project.read` + `project.change`) runs the exact same shared `extractSubjectMask` segmentation over the owner's uploaded asset via `sharp`, attaches the polygon mask as a new immutable revision (auto-selecting the sole unlocked image layer when `layerId` is omitted), and refreshes live in the editor; `create-restore-revision` or `clearMask` restores the original.

## Concierge file tools (1.20.23)

Manage saved Create project files through the concierge with the exact same guards, immutability, and refusal rules as the editor's document menu:

- **Save a copy:** `create-save-copy` (`POST /api/create/projects/{input.id}/copy`, held for approval, reusing `project.view` + `project.read` + `project.create`) clones an owned project into an independent new project with an optional new title while preserving every layer, mask, effect, group, and canonical owned `/api/create/project-assets/<uuid>` reference.
- **Delete a project:** `create-delete-project` (`DELETE /api/create/projects/{input.id}`, held for approval, reusing `project.view` + `project.delete`) permanently removes an owned project and its revisions only when explicitly confirmed with the exact current `baseRevision` (stale revisions return `409 project_revision_conflict`).
- **Import editable project JSON:** `create-import-project` (`POST /api/create/projects/import`, held for approval, reusing `project.view` + `project.create`) validates an exported Create project JSON document and creates a new owned project, verifying any referenced assets belong to the signed-in owner and refusing external URLs or inline data URIs.
- **Export standalone SVG:** `create-export-svg` (`GET /api/create/projects/{input.id}/export-svg`, read-only, reusing `project.view` + `project.read` + `project.export`) runs the exact shared `exportVectorSvg` exporter for vector, shape, text, and group projects (refusing raster image or adjustment layers honestly with `400 svg_export_unsupported`, matching `#exportSvg`).

## Owned uploaded images for the concierge and editor (1.20.22)

Browse and place any image you have already uploaded in Create both from the editor and through the concierge:

- **By concierge tool:** `create-list-images` (`GET /api/create/project-assets`, read-only, reusing `project.view` + `project.read`) lists the signed-in person's own uploaded images newest first. `create-place-image` (`POST /api/create/projects/{input.id}/place-image`, held for approval, reusing `project.view` + `project.read` + `project.change`) places an owned uploaded image onto a project canvas (`contain`, `cover`, or `natural` fit, or explicit `x`/`y`/`w`/`h`/`opacity`), reuses existing canonical `/api/create/project-assets/<uuid>` entries without re-uploading, and saves a new immutable revision that refreshes live in the open editor.
- **On screen:** Open **Image menu → Open… → My uploaded images…** (`#myUploadedImages`) to open `#myImagesDialog` showing thumbnails and dimensions newest first, and press **Place on canvas** to insert an image as a single undoable layer.

## Templates for the concierge (1.20.20)

Start any of Create's eight built-in editable templates (`square-announcement`, `story-promo`, `presentation-title`, `video-thumbnail`, `event-flyer`, `quote-card`, `product-card`, `profile-banner`) directly through the concierge as well as the on-screen **Templates** gallery:

- **List & start:** `create-list-templates` (`GET /api/create/templates`) lists all eight templates with descriptions, categories, and dimensions. `create-from-template` (`POST /api/create/templates/{input.id}/projects`, held for approval, reusing existing `create` and optional `brand.read` permissions) creates an owned saved project using the exact same `createTemplate` / `createBrandedTemplate` builders in `tools/editor/templates.mjs` — dressing the design automatically in the person's personal brand kit when one exists (unless `applyBrand: false` is passed) and matching the on-screen template layer-for-layer.

## Resize one design to many formats (1.20.19)

Create independent resized project copies from an open design in one action, keeping typography and layout legible inside each target canvas:

- **On screen:** Open **Image menu → Resize to formats…** (`#resizeFormats`) to open `#resizeFormatsDialog`. Choose any combination of presets (**Square** `1080 × 1080`, **Story** `1080 × 1920`, **Banner** `1920 × 1080`, **Portrait** `1080 × 1350`, **Landscape** `1200 × 628`) and/or a custom size (`1..8192` px), then press **Create resized copies**. Full-bleed backgrounds and edge-to-edge bands adapt to the new frame, circles/images/groups preserve aspect ratios, owned `/api/create/project-assets/<uuid>` image references stay shared without re-uploading, and every text layer is reflowed and bounded strictly inside `[0, width] × [0, height]` — each newly created copy gets a direct **Open** button right in the dialog and appears in **My projects**.
- **By concierge tool:** `create-resize-formats` (`POST /api/create/projects/{input.id}/resize-formats`, held for approval, reusing existing `read` and `create` permissions) creates `1..8` resized project copies in one approval, and `create-apply-edits` accepts `{ type: 'resize', width, height, name? }` to reflow a single project in place using the exact same `resizeProjectDocument` engine in `tools/editor/model.mjs`.

## Copy and paste layers across projects (1.20.18)

Copy one or more selected layers — including masked images, blend modes, shadows, outer glow, vector paths, ready-made shapes, text styling, and nested groups — and paste them into the same project or another project without re-uploading owned images:

- **On screen:** Press **Cmd/Ctrl+C** (or **Arrange → Copy layer**, `#copyLayer`), then press **Cmd/Ctrl+V** (or **Arrange → Paste layer**, `#pasteLayer`) in the same project (`+16 px` offset) or after opening another project (`0 px` offset so masked layers land at their exact source coordinates). Pasting commits as **one single undo step** via `commitDocument` while reusing the exact canonical `/api/create/project-assets/<uuid>` owned image reference; pasting an external raster image from the system clipboard continues to upload it as a new image layer.
- **By concierge tool:** `create-apply-edits` accepts `{ type: 'paste', layers, images, offset? }` using the same `pasteLayerClipboard` validator in `tools/editor/model.mjs`, remapping IDs, group children and clipped adjustment targets while refusing inline or foreign image URLs. No route, permission, migration, or `authorization.yaml` change is introduced.

## Select and move several layers together (1.20.17)

Select multiple unlocked root layers at once and transform them as one single undoable step:

- **Selecting multiple layers:** **Shift-click** layers directly on the canvas or in the **Layers** list, **drag a marquee selection box** across empty canvas space, or check multiple **Arrange** checkboxes in the **Layers** list (including inside the phone **Layers** drawer).
- **Moving, resizing, nudging, grouping and deleting together:** Drag any selected layer to move every selected layer together with live user-guide and smart-guide snapping on their combined bounding box; drag the combined bounding box's bottom-right corner handle to resize all selected layers proportionally; press **Arrow** / **Shift+Arrow** to nudge all selected layers by 1 or 10 pixels; or press **Delete** / **Group** to act across the selection. Each completed action commits through `commitDocument` as **one single undo/redo step**, and marquee/selection overlays stay strictly on `#selection` outside exported PNG, JPEG, and SVG files. No route, permission, migration, or `authorization.yaml` change is introduced.

## Rulers, guides and smart guides (1.20.16)

Toggle **Rulers** (`#toggleRulers`) in the canvas bar to display zoom-calibrated horizontal and vertical pixel rulers aligned 1:1 with the artboard at any zoom level.

- **Drag from rulers & reposition:** Drag downward from the horizontal ruler (`#rulerX`) to place a horizontal guide, or right from the vertical ruler (`#rulerY`) to place a vertical guide. Drag an existing cyan guide line directly on the canvas to reposition it, or drag it past the canvas edge to remove it.
- **Arrange controls & keyboard/phone entry:** Inside **Arrange**, toggle **Smart guides** (`#smartGuides`), enter an exact pixel coordinate with **Guide axis** + **Position (px)** + **Add guide** (`#addGuide`), or clear all guides at once with **Clear guides** (`#clearGuides`).
- **Snapping & export isolation:** Moving any unlocked root layer snaps its left/center/right and top/middle/bottom edges to user guides, canvas edges/center, and visible sibling layers' edges/centers (`snapLayerToGuides` in `tools/editor/group-geometry.mjs`), flashing cyan user-guide and magenta smart-guide alignment lines strictly on the `#selection` overlay canvas. Rulers and guides live in workspace UI state only and never enter exported PNG, JPEG, SVG, or saved project files. No route, permission, migration, or `authorization.yaml` change is introduced.

## Ready-made shapes (1.20.15)

`rect` and `ellipse` shape layers accept `shape` values `rectangle`, `rounded-rectangle` (`radius` `0..4096`), `ellipse`, `triangle`, `diamond`, `line` (stroked horizontal segment across the layer centerline), `arrow`, `polygon` (`sides` `3..24`, default `6`), and `star` (`starPoints` `3..24` default `5`, `innerRadius` `0.1..0.9` default `0.45`).

- **On screen:** Insert **Rounded rect**, **Line**, **Arrow**, **Polygon**, or **Star** directly from the Insert rail (desktop) or Add sheet (phone), then adjust **Shape**, **Corner radius**, **Sides**, **Points**, **Inner radius**, fill, outline, blend mode, shadow, and outer glow in the Format inspector with single-step undo/redo and autosave.
- **By concierge tool and exports:** `create-apply-edits` accepts all nine shapes and their bounded parameters on `add` and `update` patches. Shared `shapeVertices` geometry in `tools/editor/vector-geometry.mjs` keeps Canvas2D preview, PNG/JPEG export, SVG export (`<line>`, `<polygon>`, `<rect rx>`), and exact pointer hit-testing aligned. Read-only editor context reports active shape fields. No route, permission, migration, or `authorization.yaml` change is introduced.

## Text styling and in-place canvas typing (1.20.4)

Text layers support optional bounded styling properties alongside `shadow` (from version 4 appearance):

- `italic` (boolean, default `false`), `underline` (boolean, default `false`), `lineHeight` (`0.8..3`, default `1.2`), `letterSpacing` (`-10..100` px, default `0`), and text outline `stroke` (six-digit hex or `null` to clear) with `strokeWidth` (`0..32` px, default `0`). Defaults are omitted from canonical normalized JSON so existing unstyled documents keep their exact shape.
- **On screen:** Select any unlocked text layer to set **Italic**, **Underline**, **Line height**, **Letter spacing**, **Outline width**, **Outline color**, and **Shadow** in the Format inspector, all routed through the validated undo/redo and autosave history path. Double-clicking an unlocked text layer on the canvas opens an aligned in-place text editor directly over its bounding box: `Escape` cancels without dirtying history, `Cmd/Ctrl+Enter` or clicking outside commits one undoable edit if text changed, and typing keys (`Backspace`, `Delete`, `Ctrl+Z`) stay inside the text draft instead of deleting the layer. Locked text layers and read-only roles refuse inline editing cleanly.
- **By concierge tool and exports:** `create-apply-edits` (`POST /projects/:id/operations`) accepts every text styling property in `add` and `update` patches and rejects out-of-range, wrong-type, or locked edits cleanly. Canvas preview, PNG/JPEG export, and SVG export render italic, underline, line height, letter spacing, outline (`stroke` + `stroke-width` + `paint-order="stroke fill"`), and isolated drop shadows consistently, and read-only editor context exposes active text styles. No route, permission, migration, or `authorization.yaml` change is introduced.

## Flip horizontally and vertically (1.20.3)

Every paint layer (`image`, `text`, `rect`, `ellipse`, `freehand`, `path`) and
`group` supports optional boolean `flipX` (horizontal mirror) and `flipY`
(vertical mirror) transforms around its local center. False values are omitted
from canonical normalized JSON so unflipped projects keep their exact existing
document shape. Non-boolean values, locked layers/ancestors, and adjustment
layer flips are refused cleanly.

- **On screen:** Select any unlocked paint or group layer and use **Flip
  horizontal** (`#flipHorizontal`) or **Flip vertical** (`#flipVertical`) in
  the Format inspector. Each toggle updates `aria-pressed`, records one undoable
  history step, autosaves with the project, and survives save/reopen,
  duplicate, and JSON export/import.
- **By concierge tool:** `create-apply-edits` (`POST /projects/:id/operations`)
  accepts `flipX` and `flipY` booleans in `update` patches (and `add` layers),
  for example `{ "type": "update", "id": "photo-layer", "patch": { "flipX": false, "flipY": false } }`
  to flip back to the original orientation. The read-only editor context
  reports current `flipX` and `flipY` booleans for the selected paint or group
  layer.
- **Rendering, export and coordinates:** Canvas preview, PNG/JPEG export, and
  SVG export share the same center-anchored mirror transform (`scale(flipX ? -1 : 1, flipY ? -1 : 1)`),
  preserving masks, crop, filters, opacity, rotation, drop shadows, and nested
  group transforms. Hit-testing, source-pixel region selection, and group
  ungrouping invert and compose flips accurately. No route, permission,
  migration, or `authorization.yaml` change is introduced.

## Image filters (1.8.3)

Select an image layer to see its filters under Format's **More tools**. **Filter look**
applies a named look in one step: None, Black and white, Vintage, Vivid, Muted or
Soft focus. Each look sets all four filters, so choosing another look replaces the
previous one rather than stacking on it. The sliders adjust each filter directly:

| Filter | Range | Neutral |
|---|---|---|
| Saturation | 0–300 % | 100 % |
| Grayscale | 0–100 % | 0 % |
| Sepia | 0–100 % | 0 % |
| Blur | 0–64 canvas pixels | 0 |

Filters are editable properties of the layer, not a change to the uploaded image.
Every look or slider change is one undoable edit, saves with the project and
round-trips in **Editable project** JSON. PNG and JPEG exports come from the same
renderer as the canvas preview, so the exported pixels match what you see. Blur
softens the layer's edge onto whatever lies beneath it.

A filter at its neutral value is not stored. A project that uses no filter keeps
the 1.8.2 document shape and still opens in earlier releases; a project that uses
one is refused by an earlier release's validator instead of being shown without it.
Values outside the ranges above, non-numbers, unknown filter names and filters on
text, shape or drawing layers are refused. Filters make no provider call and add no
route or permission.

## Region selection (1.8.4)

Choose part of an image to change later. Select an image layer, then **Select**
in the canvas bar (its Shape, Whole image and Clear region appear beside it):

- drag a **lasso** around the area (the outline closes itself),
- hold **Shift** and drag for a **box**, or
- click the image, or press **Whole image**, to select everything the layer shows.

The region is outlined on the canvas overlay; it is never part of the document,
never saved and never exported. **Clear region** or **Esc** removes it, and opening
another project clears it. The status line beside the canvas states its size in
source pixels and the layer it belongs to.

A region is recorded in the **source image's own pixels**, not screen positions.
Zooming the workspace, moving, resizing or turning the layer afterwards does not
move it onto different pixels; the outline follows the layer. It is clipped to the
part of the image the layer's crop shows. Up to 2000 outline points are kept (a long
lasso is thinned evenly); a region smaller than 64 source pixels is refused.

Before a region is shown, described or used it is checked again. It must be
reselected, and says why, when the layer was deleted, hidden or locked, its image
was replaced, or the crop no longer shows the whole region. A region is refused
before it exists when no image layer is selected and more than one image lies under
the pointer, when the selected layer is not an image, or when that image is locked
or hidden. Brush selection is not part of this release.

Jarvis receives the region in the same read-only editor context: its kind, target
layer, source-pixel bounds, area, point count and whether it is ready or stale (with
the reason). It receives no outline points, pixels or asset references, and still
cannot change the document. Region regeneration itself is the next milestone.

## Changing a region in the editor (1.9.1)

Select an image region (above) and the **Change a region** panel appears beside the
layers. Before anything is sent it states which region and layer will be sent and from
which saved revision (unsaved edits are saved first), and which image service would
answer and what it costs; a role without `project.generate` sees why instead, and
nothing is sent. Write what should change and choose **Regenerate region**.

While the region is regenerating you can keep editing, or **Cancel**. When a candidate
is ready, **Compare and decide** opens the image before and after side by side.
**Accept as a new revision** adds it on top of the revision you hold, as one step that
**Undo** reverses; **Reject** discards it and **Decide later** keeps it waiting. A
failure, a cancellation or a rejection says so and leaves the project unchanged. A
candidate that arrives after you saved newer work is applied on top of that work; if you
locked or replaced its image meanwhile, or another tab saved a newer revision, accepting
is refused with the reason and nothing changes.

## Cost consent for region regeneration (1.9.4)

The read-only `GET /api/create/region-edit-provider` response advertises
`costConsentVersion: 1`. A client relying on this guarantee must require the exact
numeric version before uploading images, creating projects or submitting edits.
Missing or unsupported versions mean unavailable, not permission to try the old API.

The existing region-edit POST accepts optional `maxCostClass: 'free' | 'paid'`.
A supplied value must be one of those exact strings; malformed values return
`400 invalid_region_cost_cap` before project-store work or provider resolution.
An omitted field deliberately retains legacy behavior, including paid generation;
legacy callers do not receive the new cost-cap guarantee.

The cap belongs to that one background job. After it acquires its execution slot,
the server resolves the actual provider and checks its cost class immediately before
calling that same instance. A `free` cap refuses a paid provider; either explicit cap
refuses an unknown class. There is no provider retry or fallback. Refusal after the
POST's `202` is recorded as `status: failed` with
`error: region_edit_cost_cap_exceeded`: no generation call, cost event or candidate
is produced, and the project is unchanged. The admitted failed request still counts
toward the existing daily admission ceiling. This is a cost-class ceiling, not a
dollar limit, price quote or provider/model identity pin.

The editor requires the advertised version and a known displayed class. It captures
that class on the **Regenerate region** click, before saving pending manual edits.
A provider refresh during the save cannot increase that click's cap. A refusal refreshes
the cost disclosure but never resubmits; review it and click again to authorize a new
request. A deliberate manual save made before the refusal remains saved.

No route, permission, catalog binding or migration changes. Regression recipes are
registered in `tests/test-lab.yaml`: HTTP malformed-cap/version checks, real
PostgreSQL queue/provider checks and Chromium click/save/refusal checks.
The 2026-09-29 coordinating runner reports canonical generation complete and actual
compiled-route HTTP **7/7**, real-PostgreSQL **22/22** and actual-Chromium **6/6**
passing, all exit 0 with no skips and verified database-fixture cleanup. The same
three suites passed again (7/7, 22/22, 6/6) on 2026-10-02 after the rebase onto store main.
Provider/accounting boundaries are synthetic; installation and live acceptance
remain pending.
See the [versioned receipts and compiler transport caveat](README.md#region-edit-cost-consent-194).

## Region regeneration (1.9.0)

Create 1.9.0 adds the server half of point, describe, regenerate and accept. A person
selects a region (above), writes an instruction, and receives a **candidate**: a new
copy of the layer's image in which only the region was regenerated. The candidate is
not part of the project until it is accepted; rejecting or cancelling it, or a provider
failure, leaves the project exactly as it was.

**What is sent.** The request names the exact saved revision it was made from, the
region (validated again on the server with the same module the browser runs and
re-checked against that stored revision) and the instruction (1 to 1000 characters). The
provider receives only a crop of the image: the region's bounds plus a quarter of its
size as context. It is an image-to-image edit of that crop through the media-generation
kernel skill (the storyboard image provider Portrait also uses); the provider is not
given a mask, so its answer can differ anywhere in the crop.

**What is kept.** Create resizes the answer onto the crop and blends it into the source
image **only where the region covers**, with sharp. Every pixel outside the region is
copied byte for byte from the source image; a region with a feather softens its edge
inward only. The result is stored as an ordinary owned Create image of the same size.
This is exact outside-region preservation at the compositing boundary; how well the
provider follows the instruction inside the region is the provider's.

**Accepting.** Accepting requires the revision the person currently holds and appends
exactly one new revision on top of it, in which the target layer shows the candidate
image and every other layer, and every other property of that layer, is unchanged.
Manual edits saved while the candidate was generating are therefore kept. A request
that names an older revision is refused (409), so a late candidate can never replace a
newer manual revision. If the target layer was deleted, its image replaced, or the layer
locked in the meantime, acceptance is refused. The edit records its source revision and
the revision it became; the earlier revision and image remain in history.

**Permissions and spend.** Generating is its own permission, `project.generate`
(effect `execute`), carried by the new `generator` role (view, read, generate) and by
`admin`. Existing roles keep their exact meaning. Accepting is `project.change`, like
any save. Vendor-reported spend is recorded in the canonical ledger (`chat_tasks` and
`oshal_cost_events`) against the requesting person and the concierge Create declares
(`general-bot`). Manual editing never resolves a provider or records a cost.

**Command-line image rails (1.9.5).** Under demo mode the kernel's storyboard image
rail is picked by the render bot's own harness (its own provider row, else the swarm
default), and on a render bot that runs Antigravity that is the `antigravity-cli` rail:
agy's own image tool on the render bot. Create accepts that
rail for the deployment operator only. The kernel reports it available only to an
operator caller in demo mode and checks the same thing again at the bot. The
command-line transport still does not carry Create's application permission
(`project.generate`) to the bot, so the rail is not opened to anyone else. Anyone else
sees region regeneration as not configured, and their edit fails
`region_edit_provider_unavailable`. No other provider is tried for them, nothing is
generated, and nothing is charged. Create still checks `project.generate` first, and the
provider must report itself available for the caller before any generation. The
`codex-cli` rail stays refused for everyone.

| Limit | Default | Setting |
|---|---|---|
| Requests in flight | 1 per person | fixed |
| Requests per rolling 24 hours | 25 per person | `CREATE_REGION_EDIT_DAILY_CAP` (1 to 1000) |
| Concurrent provider calls | 2 per API process | `CREATE_REGION_EDIT_MAX_CONCURRENT` (1 to 16) |
| Provider deadline | 120 seconds | `CREATE_REGION_EDIT_TIMEOUT_MS` (10000 to 600000) |
| Unanswered request | reported failed after 10 minutes | fixed |

Permission is checked when the request is admitted, again after the provider answers,
and again before the candidate is stored; revoking `project.generate` meanwhile discards
the result. Unused-upload cleanup keeps a candidate that is generating or waiting for
review and reclaims it once it is rejected.

| Route under `/api/create` | Permission |
|---|---|
| `POST /projects/:id/region-edits` `{sourceRevision, selection, instruction, maxCostClass?}`, 202 | view, read, generate |
| `GET /projects/:id/region-edits/:edit` | view, read |
| `POST /projects/:id/region-edits/:edit/accept` `{baseRevision}`, 201 new revision | view, change |
| `POST /projects/:id/region-edits/:edit/cancel` and `/reject` `{}` | view, read, generate |
| `GET /region-edit-provider` (configured provider, cost class and consent version, no generation) | view, read, generate |

Migration 005 adds the private `create_region_edits` table, forced, with the same
two-arm exact-owner policy as the project tables. The editor panel that uses these
routes is described above.

**Installing 1.9.0.** Adding a permission and a role changes the authorization
catalog in a widening way, so activation is refused until it is reviewed
(`authorization_catalog_migration_required`); the installed Create keeps serving under
its existing grants meanwhile. An application-wide administrator reviews it with
`GET /api/authorization/catalog-migrations?app=create` and approves it with
`POST /api/authorization/catalog-migrations/apply`; the next activation applies it.
Grant `generator` to whoever may spend on region edits.

## Image templates (1.6.0)

Open **Create → New → Image templates**, or choose **Browse image templates** in Image editor.
The gallery contains eight original designs: square announcement, story promo,
presentation title, video thumbnail, event flyer, quote card, product card and
profile banner. Search by name or purpose and filter by category. The preview is
drawn from the same document and renderer used by the canvas.

Choosing a design creates an unsaved project with fresh layer IDs. Text and
shapes remain independent editable objects. It does not replace a saved project;
if the current draft has edits, cancellation preserves it. **Save** creates the
new private project through the existing permission and revision checks. Opening
the gallery does not call a generation provider or save anything.

Read-only roles may browse, but starting a design requires `project.create`.
`?templates=1` opens the gallery; `?template=<exact-catalog-id>` opens one design.
A saved `project` link retains priority; combined template/artifact requests
report an error before fetching the artifact. These are image compositions,
including the video-thumbnail design, not editable video timelines.

The new model and real-browser suites are registered as `editor-templates` and
`editor-templates-browser`. Release-specific installed execution is recorded in
the README; registration itself does not run the browser suite.

## Ownership and permissions

Create owns its manual projects; Portrait and Video retain their generation
pipelines. The browser-native model, history and renderer in `tools/editor/`
have no framework or provider dependency and can be reused by another studio.
Each studio must retain its own admission and persistence boundary.

The installed [authorization catalog](authorization.yaml) exposes `viewer`,
`reader`, `creator`, `editor`, `exporter` and `admin`. Permissions are separately
named `project.view`, `project.read`, `project.create`, `project.change`,
`project.delete` and `project.export`. Roles combine additively through the
existing Access Administration screen. The app `admin` role still reads only
its holder's projects. Swarm management and a legacy `@app-admin` assignment do
not automatically grant these business permissions; upgrades must assign the
new catalog role through normal authorization administration.

For a legacy upgrade, revoke affected grants while the old catalog is still
registered, activate the new package, then preview and apply the intended named
roles. Activation refuses stale catalog assignments. Restoring the exact previous
package restores its normal management path if activation was attempted first;
do not edit authorization tables or silently translate roles.

Every project and asset uses the active framework actor's verified issuer and
subject. No body, query parameter or client identity can select another owner.
This release has no shared-tenant projects. PostgreSQL queries repeat both owner
columns, with transaction-local owner settings for the migration's RLS policy.
Permissions are checked before work and again before committing writes.

Export is a separately admitted application action, not a DRM boundary: someone
allowed to read image pixels can reproduce them outside the application. There
are no generation, sharing, email or printer actions in this manual editor.

## Persistence and limits

The installation migration creates projects, immutable revisions and asset
metadata. Saves use a current `baseRevision` under a row lock; mismatches return
409. Owner-qualified constraints prevent cross-owner asset references.
Create admits one write transaction per shared pool at a time, before checking
out a database client, so the current permission check can use the deployed
two-client pool. At most 32 writers wait for up to five seconds. Permission is
checked again after waiting and before commit; a full or expired queue returns
503 and leaves the browser draft available for an explicit retry. This bounds
Create writes; it does not guarantee capacity for every other application.
Uploaded raster files are normalized through the existing `sharp` dependency.
Files live under `CREATE_PROJECT_DATA_DIR`, or the shared workspace's
`create-projects` directory, in issuer-and-subject-hashed owner directories.
They never live in the installed application package. Back up that directory
together with the application's PostgreSQL tables.

The document is version 1 JSON with canvas dimensions/background, an ordered
layer array, and an immutable image mapping. Stored documents contain canonical
owner-gated asset references; portable exports embed supported raster data.
Unknown fields, arbitrary URLs, SVG/script data, invalid geometry and oversized
documents are refused.

| Boundary | Limit |
|---|---|
| Canvas or source image | 8192 pixels per side and 32 megapixels |
| One uploaded raster | 8 MiB |
| Stored document | 256 KiB |
| Portable JSON import/export | 32 MiB |
| One project | 200 layers, 64 image references |
| Undo snapshots | 50 snapshots within 64 MiB; older history is evicted |
| Account storage | 128 raster assets / 512 MiB; 1000 projects |
| Saved revisions | 1000 per project |
| Waiting writes per shared pool | 32 for up to 5 seconds |

Unattached raster assets can be reclaimed through the owner-scoped cleanup
endpoint after 24 hours. Assets referenced by any retained saved revision are
preserved. A failed upload/import does not create an implicitly shared project.

## Formats and boundaries

| Format | Retained behavior |
|---|---|
| PNG/JPEG/WebP input | Raster layer, normalized dimensions and orientation |
| PNG output | Flattened composition with transparency |
| JPEG output | Flattened composition on white |
| Create v1 JSON | Text, supported shapes, freehand paths, raster assets, layer order/visibility/locks, crop, image filters and transforms |
| PSD/AI/SVG or video timelines | Not supported by this release |

Font families use the browser's available fonts; portable files do not embed
fonts. A flat generated image enters as one raster layer. Automatic segmentation,
advanced masks and exact regional generation are separate capabilities.

## Image handoffs and Jarvis context (1.7.0)

Choose **Add image layer in Create** from an image's shared **Send to** menu.
Create opens the editor through the normal workspace navigation, redeems the
current user's temporary artifact handle, and imports PNG, JPEG or WebP through
the existing private upload path. The 8 MiB raster limit still applies. A flat
generated image becomes one independent raster layer; its painted objects do
not become editable text or shapes automatically.

Repeated forwarding of the same handle imports once. Different handles in the
same URL are refused. Consuming a handle preserves unrelated URL parameters and
history state. Missing permission, expired content and late read/upload responses
cannot replace another document or a later manual draft. Imported assets retain
the normal owner checks, save/reopen behavior and unattached-asset cleanup.

Jarvis receives a bounded snapshot of the current project/revision and selected
layer, including selected text where applicable. It receives no image pixels,
asset references or complete project document. Dialogs, loading, missing access
and teardown retire stale context. The editor advertises no mutation capabilities to Jarvis;
confirmed text edits and assistant-driven region regeneration remain future work.
Region regeneration itself is a person's action in the editor (1.9.1).

Both flows use existing core contracts: artifact exchange, surface bridge,
normal owner upload and the editor's shared state. `editor-artifact` and
`editor-context` in the package Test Lab catalog drive the real pages and core
contracts with synthetic local fixtures. From the core checkout, both can be
run together with the catalog-driven host command:

```sh
npm run test:package -- --package ../oswarm-apps/create --case editor-context --case editor-artifact --run --report temp/create-integration-results.json
```

## Verification

Every suite is registered in [AI Test Lab](tests/test-lab.yaml). Model/history
tests are sealed Node tests; renderer and workspace tests use real Chromium
pixels and downloads with disposable local fixtures. HTTP tests exercise the
actual package routes; authorization tests use the actual core policy and route
mounter. The PostgreSQL recipe applies the real migration only to an isolated
disposable database. Browser/host recipes are not claimed to run during a
metadata-only installation smoke.

The original 1.5.0 validation passed 163 checks. That installed checkpoint registered 14 Lab cases:
13 declared recipes plus generated readiness. Four installed Node
runs pass 45 checks with exact source attribution and verified cleanup. Other
linked browser and host-dependent runners remain unavailable in the installed
Lab; their local results are separate from these installed checks.
Final native acceptance passes import, save, reopen, JPEG/editable JSON export
and deletion, followed by strict preservation and empty project tables. The
[release record](README.md#image-editor-installation-status) retains the earlier
native checkpoints and the scope of each evidence source.

## Persistent image masks (1.10.0)

An image's optional `mask` stores a source-pixel polygon plus `enabled`, `inverted`
and `feather`. The shared browser/server validator accepts it only in document
version 2, validates every point against the referenced source dimensions and
counts mask points in the aggregate geometry budget. Adding a mask upgrades the
document; removing it retains v2. No raster source is overwritten. Cropping and
rotation apply after masking; feather is computed before transforms. Mask fill
uses the nonzero winding rule. Self-intersecting regions whose signed area is
less than one pixel are refused. The raster edges bound feather coverage.

Masked source images are limited to 4 megapixels. The renderer keeps one latest
masked buffer per decoded source and reuses it between preview/export calls; masks
with distinct settings on the same source may recompute that buffer. Disabled
masks bypass the buffer. History, source ownership and revision conflicts are
those of the existing project workflow. PNG preserves alpha; JPEG flattens on white.

## Brush masks and adjustment layers (1.11.0)

Version 3 adds ordered mask edits. Reveal/Erase paint in source pixels with a
1–512 px round brush and 0.01–1 strength; one completed pointer gesture is one
undo step. Cancelled gestures do not save. An unmasked image starts with full
coverage. Inverted masks reverse brush coverage so Reveal still reveals.
Masks retain at most 128 edits, 2000 points per edit and the shared total-point
budget. Polygon regions Add/Subtract/Intersect coverage. Ellipse selections are
64-point outlines in canvas space mapped to the same source-space region model.

Adjustment layers have editable exposure, black/white levels, gamma, a bounded
piecewise-linear curve and saturation. Processing order is exposure → levels →
gamma → curve → saturation, in 8-bit sRGB samples; opacity mixes the adjusted
color with the previous color. Alpha is unchanged. A stack adjustment changes
everything composited below its position; a clipped adjustment processes only
its named lower paint layer, in adjustment order, before that paint layer is
composited. Later layers remain unaffected. Deleting the target deletes its
clipped adjustments in the same undoable edit; moving the adjustment below the
target is refused. Missing/loading image previews omit dependent adjustments
until the image has loaded. Adjustment canvases have a 4-megapixel limit.

Native JSON preserves masks/adjustments; preview and PNG/JPEG share the renderer.
Existing v1/v2 projects retain their normalization; using these features upgrades
to v3. Older editors refuse v3. There is no new permission or database migration.
Groups are the remaining first-delivery image capability. Installed acceptance
is still pending.

## Isolated groups (1.12.0)

**Group with layer below** groups consecutive siblings, including intervening
adjustments. A group stores ordered child IDs and a fixed local frame. Children
remain independent layers in the project and layer list. Group opacity is applied
once to its isolated composition, not separately to children. Rotate/move the
group on the canvas; resizing preserves its aspect ratio. Child numeric coordinates
are local to the frame. Child source regions and brush masks follow the composed
world transform. Locked ancestors refuse child edits; hidden ancestors hide children.

Groups are clipped to their source frame; expand/reframe work is separately scoped.
A document supports 16 groups, four nesting levels, 4-megapixel group frames and a
4-megapixel canvas. Uniform scaling avoids introducing unsupported skew to the
existing image-source coordinate model. **Ungroup** bakes transforms into child
geometry and is allowed only at group opacity 1 to preserve isolated blending.
Group duplication is currently refused; ungroup, duplicate and regroup explicitly.
Deleting a group deletes its descendants and dependent adjustments in one undo step.
Earlier v3 readers refuse the unknown group layer rather than dropping its children.
No database migration or permission is added. Installed acceptance remains pending.

## Vector editing and SVG (1.13.0)

**Vector pen** places corners with clicks and tangent handles with drags. Finish
creates one editable cubic path; node controls move anchors/handles, insert a
De Casteljau midpoint, remove nodes and convert corner/smooth tangents. Paths
have bounded contours, nonzero/even-odd fill, dash/cap/join, linear gradient and
polygon clipping. Browser hit testing uses the actual path fill/stroke/clip.
Check root layers to align/distribute their bounds or snap pointer movement to a
grid. Child/group transforms and private project/history behavior remain shared.

Union/Subtract/Intersect/Exclude combine two visible, unlocked root paths. The
first operand supplies paint/stroke style; both original operands remain hidden
editable layers. One result is one undoable edit. Booleans operate on fill
geometry (not expanded strokes), tessellate curves at 0.1 canvas-pixel tolerance,
and retain source IDs. Mixed-winding nonzero multi-contours require an even-odd
conversion; clipped paths refuse boolean conversion. A local worker terminates
after five seconds; sweep/queue limits are 50,000 and geometry is bounded to
10,000 points. Stale results cannot replace later edits. The permissively licensed
local dependency is pinned/rebuildable under `vendor/`; runtime requests no CDN.

### SVG format matrix

| Feature | Export | Import |
|---|---|---|
| Cubic/straight paths | Editable M/C/Z | M/L/C/Z, absolute or relative |
| Rectangle/ellipse/polygon/polyline | Geometry retained | Editable cubic/straight paths; ellipses use four cubic arcs |
| Linear gradients | Local user-space definitions | User-space local definitions only |
| Individual polygon/rectangular clips | Local definitions | One local polygon/rectangle per clip |
| Stroke cap/join/dash and opacity | Retained | Retained; stroked transforms require uniform scale |
| Native text | Editable text with original text/layout metadata | Original text/layout properties retained; fonts referenced by name |
| External plain text | — | Plain unclipped text; font/baseline approximation reported |
| Groups | Isolated opacity and frame clip retained | Unclipped opacity-1 groups flatten into editable geometry after an explicit warning |
| Images/masks/adjustments | Refused; use native JSON or PNG | Refused |
| Scripts, event handlers, external links, stylesheets, use/foreignObject/animation | Never emitted | Whole import refused |

Import is limited to 2 MiB, 1000 XML elements, 200 layers and bounded geometry.
Unknown elements/attributes, entities, unsupported path commands and external
resources refuse the whole import before replacement. Existing projects stay
intact on failure; hierarchy/font warnings require a deliberate continuation.
SVG does not embed fonts; native JSON remains the lossless OSHAL project format.
Six-decimal SVG coordinates are the interchange precision. Curve booleans are
approximated; original cubic operands remain editable. Installed acceptance and
additional SVG dialects are separate gates.
