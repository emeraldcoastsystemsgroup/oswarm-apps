# Application product guide

This maintained source copy preserves the public product documentation for catalog snapshot 850810a6ea346e57fad8e6b53be8de9c164b53fe. Review date: November 30, 2026. It covers 90 public packages; it does not list private commercial packages.

Browse the [public application index](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/README.md). Every page distinguishes its snapshot from the default installer catalog and includes a concrete first workflow, prerequisites, access, data/lifecycle and verification scope. Updating a manifest is not enough: reconcile this guide and the linked public product page when the user-facing behavior changes. Preserve earlier release evidence; attach new results to their own exact image/catalog/companion identity.

<a id="aero-lab"></a>

## Aero Lab

Persistent-flight design lab — shape a solar-endurance aircraft with real sliders (span, area, aspect ratio, battery, cells, buoyancy fraction, site, season), run it through the validated aerosim engine (wing polar, 24 h energy limit cycle, admissibility screen), read the verdict with real plots (SOC trace, polar, drag buildup, margins), and download the build package (STL / DXF / BOM). A design concierge turns plain language into a design vector; the deterministic engine is the only source of numbers.

Package `aero-lab`, version **1.4.7**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/aero-lab/oshal-app.yaml).

### First workflow

1. Set a site, season and aircraft dimensions in Aero Lab.
2. Run the endurance model, inspect the wing polar and daily energy balance, then compare a changed design with the first run.

Open **Aero Lab** (`/api/aero-lab/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/aero-lab/README.md) for feature-specific requirements.

The manifest declares **544–2176 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/aero-lab/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `aero_lab_vehicle`, `aero_lab_vehicle_evaluation`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.4.3** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/aero-lab/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/aero-lab/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/aero-lab.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/aero-lab/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/aero-lab/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="bake-off"></a>

## AI Bake-Off

Race one job across every AI lane you already have — each bot x harness x provider pairing — grade every output on the shared quality judge against your own rubric, and get one recommendation: the cheapest lane that still clears your quality bar, and what switching saves per month. Refuses to recommend anything it cannot honestly measure.

Package `bake-off`, version **1.1.9**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/bake-off/oshal-app.yaml).

### First workflow

1. Choose a small job, available AI lanes and a rubric that defines a useful output.
2. Run the comparison and inspect the individual outputs, quality grades and measured costs before adopting the recommendation.

Open **AI Bake-Off** (`/api/bake-off/`), **AI Bake-Off Review** (`/api/bake-off/review`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/bake-off/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `tool-registry`, `notifications`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. The package declares 2 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/bake-off/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `bake_off_jobs`, `bake_off_runs`, `bake_off_results`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.7** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/bake-off/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/bake-off/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/bake-off.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/bake-off/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/bake-off/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="presentations"></a>

## AI Office

Edit PowerPoint slides, Word documents and Excel workbooks in place, with selectable content, typed properties, revision history, real Office exports and a pinned Concierge.

Package `presentations`, version **2.20.16**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/presentations/oshal-app.yaml).

### First workflow

1. Open AI Office and create or import a slide deck, document or workbook.
2. Select actual content, change a property and save; reopen it and export the corresponding Office format to inspect the result.

Open **AI Office** (`/api/presentations/editor/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Create](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/create.md) |
| Optional connectors | `dropbox`, `github`, `google-drive`, `google`, `microsoft`, `slack` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/presentations/README.md) for feature-specific requirements.

The manifest declares **128–512 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `deck-generation`, `storage`, `application-authorization`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `gmail.googleapis.com`, `graph.microsoft.com`, `slack.com`, `files.slack.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/presentations/authorization.yaml): `viewer`, `editor`, `admin`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `documents` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

The package declares 7 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/presentations/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `oshal_presentations`, `office_editor_originals`, `office_editor_original_parts`, `office_editor_documents`, `office_editor_revisions`, `office_editor_requests`, `office_editor_exports`, `office_editor_shares` (see migrations for the rest). It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **2.18.8** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/presentations/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/presentations/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/presentations.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/presentations/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/presentations/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="person-model"></a>

## Ambient Recall

Ask what someone said across your own ambient transcripts, maintain your continuously learned personal profile (identity, address, contact details, preferences, and household facts), and build Eavesdrop Business Cards for people in your conversations — exact counts, verbatim quoted receipts with assistant-voice playback, open asks and commitments beside their source quotes, per-person consent controls, and weekly topic trends. Opt-in, owner-private, no audio stored.

Package `person-model`, version **1.2.5**, suite `ai-knowledge`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/person-model/oshal-app.yaml).

### First workflow

1. Inspect the ambient records your own account has admitted, or review your saved personal profile.
2. Ask a narrow recall question and verify its transcript source; inspect any proposed profile or business-card update before keeping it.

Open **Ambient Recall** (`/api/person-model/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/person-model/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data. It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

This package is **absent from the default installer catalog**. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/person-model/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/person-model/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/person-model.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/person-model/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/person-model/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="animatronics"></a>

## Animatronics

The motion layer for a Halloween prop or any servo animatronic. Describe the rig — servos with calibration and software limits, grouped into an eye gimbal, eyelids, a neck, a jaw or an arm — build a pose library (LOOK_LEFT, BLINK, JAW_OPEN) and timed scenarios, and the server compiles them to a 50 Hz frame stream, rehearses them on rate-limited servos with a supply budget, and streams the exact controller lines from the page over Web Serial to an ESP32 or Arduino driving a PCA9685. Look-at splits a bearing between eyes and neck. Arm with a confirm, e-stop always. The director in the chat rail edits and rehearses the same libraries; it cannot arm or play.

Package `animatronics`, version **0.2.8**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/animatronics/oshal-app.yaml).

### First workflow

1. Describe the rig's servos, calibration and software limits.
2. Create and preview a pose sequence within those limits before separately enabling physical hardware.

Open **Animatronics** (`/api/animatronics/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Embodied Swarm](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/embodied.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/animatronics/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/animatronics/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `animatronic_rig`, `animatronic_run`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.2.3** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/animatronics/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/animatronics/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/animatronics.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/animatronics/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/animatronics/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="audio"></a>

## Audio Studio

Multitrack audio workstation, stem isolation, DSP effects, dynamic mixing, and mastering with Jarvis and concierge voice assistant.

Package `audio`, version **1.2.4**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audio/oshal-app.yaml).

### First workflow

1. Create a short multitrack project and import owned audio.
2. Adjust an effect or mix setting, save and reopen the project, then listen to the exported result.

Open **Audio Studio** (`/api/audio/ui`), **Audio Editor** (`/api/audio/editor/ui`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audio/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `storage`, `app-dependencies`, `test-catalog`, `application-authorization`, `experience-roles`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audio/authorization.yaml): `viewer`, `reader`, `producer`, `creator`, `editor`, `exporter`, `admin`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `studio` (own), `editor` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `person`. The package declares 2 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audio/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `audio_blobs`, `audio_projects`, `audio_revisions`, `audio_stems`, `audio_mixdowns`, `audio_audit_log`. It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

This package is **absent from the default installer catalog**. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audio/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/audio/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/audio.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audio/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audio/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="codex-packer"></a>

## Bot Forge

Describe a task you want automated and the Forge interviews you (the task, its input, what it produces, how you know it worked, the trigger, what it may change and what it must not keep), then drafts a single-purpose application and lets you Inject it live into your personal scope after reviewing a clear Permission Preview — with zero git commit or manual App Loader step required.

Package `codex-packer`, version **1.3.1**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/codex-packer/oshal-app.yaml).

### First workflow

1. Describe a task to Bot Forge and answer its questions about inputs, output, trigger and allowed changes.
2. Review the drafted single-purpose application's permissions and retention before installing it through the normal application workflow.

Open **Bot Forge** (`/api/codex-packer/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/codex-packer/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.2.0** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/codex-packer/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/codex-packer/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/codex-packer.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/codex-packer/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/codex-packer/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="brand-graphics"></a>

## Brand Graphics

Edit and save brand briefs with an AI partner, render motion clips in your brand kit or the Open Swarm look, preview and download MP4s, and hand source into document and video editing.

Package `brand-graphics`, version **1.4.4**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/brand-graphics/oshal-app.yaml).

### First workflow

1. Write and save a brand brief, then select the brand kit or Open Swarm look.
2. Render a short motion clip, inspect the preview and download the MP4 or hand its source to an editor.

Open **Brand Graphics** (`/api/brand-graphics/review`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Vids Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/vids.md), [Create](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/create.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/brand-graphics/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `application-authorization`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/brand-graphics/authorization.yaml): `reader`, `source-editor`, `admin`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `sources` (own), `legacy` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

The package declares 2 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/brand-graphics/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `brand_source_projects`, `brand_source_revisions`, `brand_source_assets`, `brand_source_chunks`, `brand_source_references`, `brand_source_requests`. It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.2.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/brand-graphics/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/brand-graphics/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/brand-graphics.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/brand-graphics/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/brand-graphics/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="business-experience"></a>

## Business

Your schedule, projects, documents and explicitly connected business applications.

Package `business-experience`, version **1.0.5**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/business-experience/oshal-app.yaml).

### First workflow

1. Open Business under the assigned staff, manager or specialist role.
2. Select a project, document or schedule item and verify access and saved changes in its owning application.

Open **Business** (`/api/business-experience/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [AI Office](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/presentations.md), [Intelligent Communication](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/email-summarizer.md), [Calendar Preparation](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/calendar.md), [World Intelligence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/world.md), [Finance](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/finance.md), [Switchboard](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/switchboard.md), [Social](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/social.md), [Calling Assistant](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/calling-assistant.md), [Marketing Engine](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/marketing-engine.md), [Venture Plan](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/venture-plan.md), [Payroll](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/payroll.md), [Payments](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/payments.md), [Identity Hub](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/identity.md), [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/business-experience/README.md) for feature-specific requirements.

The manifest declares **16–64 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `application-authorization`, `experience`, `experience-roles`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/business-experience/authorization.yaml): `staff`, `manager`, `specialist`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `application` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.0.3** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/business-experience/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/business-experience/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/business-experience.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/business-experience/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/business-experience/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="cad-studio"></a>

## CAD Studio

Build parametric CAD parts with selectable base and feature properties, native geometry rebuilds and STEP exports.

Package `cad-studio`, version **0.5.7**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/cad-studio/oshal-app.yaml).

### First workflow

1. Create a parametric part and select its base or a feature.
2. Change a dimension, rebuild the native geometry and inspect the saved model and STEP export.

Open **CAD Studio** (`/api/cad-studio/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Scan to Print](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scan-to-print.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/cad-studio/README.md) for feature-specific requirements.

The manifest declares **800–3200 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/cad-studio/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `cad_model`, `cad_revision`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.3.2** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/cad-studio/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/cad-studio/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/cad-studio.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/cad-studio/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/cad-studio/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="calendar"></a>

## Calendar Preparation

Add, change and cancel meetings on your Google Calendar or in this app once you approve each one, single or repeating; see your upcoming Google Calendar events live, prepare reviewed gift, meal, travel and meeting plans, and receive an opt-in cited brief before a meeting.

Package `calendar`, version **1.5.0**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calendar/oshal-app.yaml).

### First workflow

1. Open Calendar and inspect upcoming events and their Google or Open Swarm source labels.
2. Draft a small event or meeting change, approve its exact card and inspect the resulting event in its owning calendar.

Open **Calendar** (`/api/calendar/review`), **Meeting briefs** (`/api/calendar/review?view=briefs`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `google-calendar` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calendar/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `google-calendar`, `jarvis-briefings`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `www.googleapis.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. The package declares 7 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calendar/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `calendar_preparation_snapshots`, `calendar_meeting_briefs`, `calendar_own_events`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.7** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calendar/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/calendar/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/calendar.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calendar/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calendar/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="calling-assistant"></a>

## Calling Assistant

Configurable phone tasks with a reusable tool, operator bot, workflow, audio tests and call reports.

Package `calling-assistant`, version **0.1.14**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calling-assistant/oshal-app.yaml).

### First workflow

1. Create a small phone task with its intended recipient and outcome.
2. Review the call setup and connection before starting; inspect the resulting call report.

Open **Calling** (`/api/calling-assistant/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `twilio` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calling-assistant/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `voice`, `application-authorization`, `package-tools`, `signed-package-callbacks`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calling-assistant/authorization.yaml): `caller`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `calling` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `person`. The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calling-assistant/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `calling_settings`, `calling_runs`, `calling_turns`, `calling_events`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.1.11** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calling-assistant/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/calling-assistant/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/calling-assistant.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calling-assistant/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/calling-assistant/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="camera"></a>

## Camera Ops

Remote camera control — connect to a GoPro (and other Wi-Fi/USB cameras) and drive it: start/stop recording, take photos, switch modes, change settings, and run a low-latency preview. A control concierge turns natural language into one validated command; a human confirms anything destructive. Sim engine built in, real GoPro (Open GoPro HTTP) at the camera node. Does not read SmartThings devices, smart-home cameras, or refrigerator/appliance interior cameras (Smart Home handles those).

Package `camera`, version **1.2.4**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/camera/oshal-app.yaml).

### First workflow

1. Connect a supported camera and inspect its preview and current mode.
2. Choose a supported capture or setting change and verify the camera's response and resulting media.

Open **Camera Ops** (`/api/camera/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/camera/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.2** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/camera/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/camera/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/camera.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/camera/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/camera/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="capability-ideation"></a>

## Capability Ideation

Describe a business process as a ticket and Capability Ideator proposes up to three tools or integrations for it, each with the inputs, steps, what it needs to verify and how to measure it. Opens Capability Ideator's review screen, where recorded work continues in Presentations or Venture Plan.

Package `capability-ideation`, version **1.0.1**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideation/oshal-app.yaml).

### First workflow

1. Create a process ticket with a concrete input and desired outcome.
2. Open Capability Ideator's review and inspect each proposal's prerequisites, verification plan and measurement.

Open **Capability Ideation** (`/apps/capability-ideation/ui/index.html`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Capability Ideator](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/capability-ideator.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideation/README.md) for feature-specific requirements.

The manifest declares **32–64 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.0.0** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideation/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideation/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/capability-ideation.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideation/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideation/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="capability-ideator"></a>

## Capability Ideator

Discover sourced tools and integration opportunities for business processes, grounded in installed applications and explicit connection requirements.

Package `capability-ideator`, version **1.1.9**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideator/oshal-app.yaml).

### First workflow

1. Describe one business process with its inputs and desired output.
2. Review the proposed sourced tools, connection requirements and verification steps against the applications actually installed.

Open **Capability Ideator** (`/api/capability-ideator/review`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideator/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `operator`. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.7** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideator/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideator/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/capability-ideator.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideator/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/capability-ideator/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="career-coaching"></a>

## Career Coaching

Share a summary of your job search with your career coach for a few days, and stop sharing whenever you like. Your coach sees counts by stage and, if you choose, your applications and next steps; never your résumé, documents, mail or saved searches. Coaches see what their clients shared with them.

Package `career-coaching`, version **0.1.2**, suite `ai-knowledge`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-coaching/oshal-app.yaml).

### First workflow

1. Open Share with a coach and choose which job-search summary to share and for how long.
2. Check the shared view, then stop sharing and verify the coach's access closes.

Open **Share with a coach** (`/api/career-coaching/?view=share`), **Shared with me** (`/api/career-coaching/?view=coach`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Intelligent Career](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/career-hunter.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-coaching/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `app-dependencies`, `test-catalog`, `application-authorization`, `experience-roles`, `person-status.read`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-coaching/authorization.yaml): `seeker`, `coach`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `coaching-share` (own), `coaching-card` (own), `coaching-summary` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `person`. The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-coaching/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `cc_people`, `cc_coach_codes`, `cc_previews`, `cc_links`, `cc_snapshots`, `cc_link_drops`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

This package is **absent from the default installer catalog**. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-coaching/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-coaching/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/career-coaching.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-coaching/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-coaching/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="circuit-lab"></a>

## Circuit Lab

A local circuit and mechanism lab the swarm can drive. Place batteries, resistors, LEDs, capacitors, switches, transistors, op-amps, relays, regulators, a 555, a sequenced pin, an H-bridge, signal sources, an Arduino Uno running your sketch, DC motors, hobby servos, steppers with a step/dir driver, gears, loads, torsion springs, belted pulleys and a crank-slider on a schematic, wire them, and a real SPICE solver (ngspice, in the package's engine container) runs the transient: waveforms, per-part readings, warnings, and gears that turn on the canvas at their solved speed. Ask the concierge for a change in plain words and it edits the same circuit through the package's tools, so the person, the bot and any MCP client iterate on one design.

Package `circuit-lab`, version **0.9.6**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/circuit-lab/oshal-app.yaml).

### First workflow

1. Place a small circuit's components and wire their connections in the lab.
2. Run the model and inspect the measured circuit response before changing a component value or exporting the design.

Open **Circuit Lab** (`/api/circuit-lab/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Animatronics](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/animatronics.md), [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md), [Embodied Swarm](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/embodied.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/circuit-lab/README.md) for feature-specific requirements.

The manifest declares **288–1152 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. The package declares 2 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/circuit-lab/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `circuit_design`, `circuit_run`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.9.1** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/circuit-lab/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/circuit-lab/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/circuit-lab.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/circuit-lab/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/circuit-lab/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="classroom-experience"></a>

## Classroom

Classwork, class schedules and personal learning through existing school roles and roster rules.

Package `classroom-experience`, version **1.0.6**, suite `ai-knowledge`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/classroom-experience/oshal-app.yaml).

### First workflow

1. Open Classroom with the assigned learner, teacher or administrator role.
2. Select classwork or a schedule and inspect it under the existing roster rules.

Open **Classroom** (`/api/classroom-experience/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Little Monsters](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/little-monsters.md), [AI Office](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/presentations.md), [Circuit Lab](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/circuit-lab.md), [Intelligent Communication](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/email-summarizer.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/classroom-experience/README.md) for feature-specific requirements.

The manifest declares **16–64 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `application-authorization`, `experience`, `experience-roles`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/classroom-experience/authorization.yaml): `learner`, `teacher`, `administrator`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `application` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.0.5** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/classroom-experience/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/classroom-experience/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/classroom-experience.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/classroom-experience/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/classroom-experience/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="cloud"></a>

## Cloud

Inspect and operate your Google Cloud by chat. Connect GCP at /utilities; the cloud-ops-bot reads your projects/services/instances via your connector token and acts on your behalf (read-only by default). The API-based replacement for gcloud.

Package `cloud`, version **1.3.1**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/cloud/oshal-app.yaml).

### First workflow

1. Connect your Google Cloud account and inspect the projects, services or instances it exposes.
2. Begin with a read-only inventory; review the exact resource and authority before an operational action.

Open **Cloud Accounts** (`/apps/cloud/ui/index.html`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | `gcp` |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/cloud/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `cloudresourcemanager.googleapis.com`, `cloudbilling.googleapis.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.2** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/cloud/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/cloud/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/cloud.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/cloud/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/cloud/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="commons-experience"></a>

## Commons

Your applications, shared rooms and conversations, with existing household and team boundaries.

Package `commons-experience`, version **1.1.8**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/commons-experience/oshal-app.yaml).

### First workflow

1. Open Commons and inspect the rooms and applications your account may access.
2. Enter the intended room or conversation and check the existing household/team sharing boundary before adding content.

Open **Commons** (`/api/commons-experience/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Smart Home](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/home.md), [Shopping](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/purchasing.md), [Finance](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/finance.md), [Little Monsters](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/little-monsters.md), [Movies & TV](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/movies.md), [Spotify](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/spotify.md), [Travel](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/travel.md), [AI Office](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/presentations.md), [Calendar Preparation](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/calendar.md), [Intelligent Communication](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/email-summarizer.md), [World Intelligence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/world.md), [Switchboard](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/switchboard.md), [Social](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/social.md), [Calling Assistant](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/calling-assistant.md), [Marketing Engine](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/marketing-engine.md), [Venture Plan](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/venture-plan.md), [Payroll](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/payroll.md), [Payments](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/payments.md), [Identity Hub](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/identity.md), [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md), [Circuit Lab](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/circuit-lab.md), [Create](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/create.md), [Portrait Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/portrait-studio.md), [Video Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/video.md), [LoRA Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/lora.md), [Vids Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/vids.md), [Creative Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/creative-studio.md), [Scan to Print](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scan-to-print.md), [Brand Graphics](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/brand-graphics.md), [Motion Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/motion-studio.md), [Publishing Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/publishing-studio.md), [PDF Workbench](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/pdf-workbench.md), [Scene Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scene-studio.md), [Storage](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/storage.md), [Intelligent Career](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/career-hunter.md), [Dungeon Master](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/dnd.md), [Game Show](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/game-show.md), [Games](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/games.md), `jarvis`, `workflow-studio` |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/commons-experience/README.md) for feature-specific requirements.

The manifest declares **16–64 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `application-authorization`, `experience`, `experience-roles`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/commons-experience/authorization.yaml): `member`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `application` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.6** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/commons-experience/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/commons-experience/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/commons-experience.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/commons-experience/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/commons-experience/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="create"></a>

## Create

Generate a picture from a sentence, or draw one in editable layers. Create is also the front door to the studios you already have: a single home page that shows what you were working on and one tap to pick up where you left off in each. The studios do their own work, not Create: AI Office makes decks, documents and workbooks, Portrait Studio portraits from your photos, Video Studio short videos, Creative Studio story episodes, LoRA Studio LoRA characters, Scan to Print 3D scans and Brand Graphics brand intro clips.

Package `create`, version **1.20.5**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/create/oshal-app.yaml).

### First workflow

1. Open Home, choose Image editor and create an image from a prompt or editable layers.
2. Select and change a layer, save the project and reopen it; inspect an export or return to another installed studio from Home.

Open **Home** (`/api/create/home`), **Brand Kit** (`/api/create/brand`), **Image editor** (`/api/create/editor`), **AI Office** (`/api/presentations/editor/app`), **Portrait** (`/api/portrait-studio/app`), **Video** (`/api/video/editor`); see the manifest for all 17 declared destinations. Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [AI Office](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/presentations.md), [Portrait Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/portrait-studio.md), [Video Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/video.md), [LoRA Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/lora.md), [Vids Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/vids.md), [Creative Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/creative-studio.md), [Scan to Print](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scan-to-print.md), [Brand Graphics](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/brand-graphics.md), [Motion Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/motion-studio.md), [Publishing Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/publishing-studio.md), [PDF Workbench](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/pdf-workbench.md), [Scene Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scene-studio.md), [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/create/README.md) for feature-specific requirements.

The manifest declares **32–512 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `application-authorization`, `authenticated-artifacts`, `app-dependencies`, `media-generation`, `experience-roles`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/create/authorization.yaml): `viewer`, `reader`, `creator`, `editor`, `exporter`, `generator`, `admin`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `projects` (own), `brand` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `public`. The package declares 9 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/create/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `create_projects`, `create_project_revisions`, `create_project_assets`, `create_project_revision_assets`, `create_brand_kits`, `create_region_edits`, `create_native_images`, `create_native_image_parts` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.18.8** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/create/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/create/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/create.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/create/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/create/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="creative-studio"></a>

## Creative Studio

Edit and save story briefs and selectable storyboard scenes, with revision history, an AI partner and real editing handoffs.

Package `creative-studio`, version **1.5.3**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/creative-studio/oshal-app.yaml).

### First workflow

1. Save a story brief and create selectable storyboard scenes.
2. Revise a scene, inspect its history and hand the selected source to the appropriate editing application.

Open **Creative Studio** (`/api/creative-studio/review`), **Video Studio** (`/api/video/ui`), **Portrait Studio** (`/api/portrait-studio/app`), **LoRA Studio** (`/api/lora/ui`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Video Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/video.md), [Portrait Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/portrait-studio.md), [LoRA Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/lora.md), [Vids Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/vids.md), [Create](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/create.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/creative-studio/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`, `application-authorization`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/creative-studio/authorization.yaml): `reader`, `source-editor`, `admin`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `sources` (own), `legacy` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `public`. The package declares 6 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/creative-studio/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `story_source_projects`, `story_source_revisions`, `story_source_assets`, `story_source_chunks`, `story_source_references`, `story_source_requests`, `story_source_comments`, `story_source_builds` (see migrations for the rest). It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.3.5** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/creative-studio/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/creative-studio/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/creative-studio.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/creative-studio/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/creative-studio/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="daily-trade-recap"></a>

## Daily Trade Recap

Review saved trade-recap work and receive owner-qualified recorded-report updates in Jarvis. The existing approval-gated media workflow renders and emails the after-close recap; briefing collection reads its report journal and does not generate reports or trade.

Package `daily-trade-recap`, version **1.3.10**, suite `ai-finance`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/daily-trade-recap/oshal-app.yaml).

### First workflow

1. Open Recap Review and inspect a recorded report and its owned trade inputs.
2. Review the proposed render and email workflow before approval; inspect the resulting journal record and delivery result.

Open **Recap Review** (`/api/daily-trade-recap/review`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Vids Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/vids.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/daily-trade-recap/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `jarvis-briefings`, `test-catalog`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.3.6** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/daily-trade-recap/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/daily-trade-recap/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/daily-trade-recap.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/daily-trade-recap/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/daily-trade-recap/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="design-studio"></a>

## Design Studio

The design-to-build process as one application, for anything. A product is a brief plus a chain of phases (brief, design, mechanical, electrical, sensors, controller, simulate, fabricate, build), each bound to the engine that produces its artifact (CAD Studio, Circuit Lab, embodied's plant and gate, the print service) or marked reasoned when no engine here solves it. Every phase is a poster whose stage is read from the engine when the page opens and never stored, with one button; a phase closes on a measured verdict recorded with the engine's evidence line and the artifact revision. The design partner on the right rail works through the chain with you. The spider is the first product; a lifting machine is the first whose plant is generated from its own design.

Package `design-studio`, version **0.4.14**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/design-studio/oshal-app.yaml).

### First workflow

1. Create a product brief and inspect its design-to-build phase chain.
2. Choose a phase, inspect its owning engine and inputs, and review the produced artifact before advancing.

Open **Design Studio** (`/api/design-studio/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md), [Circuit Lab](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/circuit-lab.md), [Embodied Swarm](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/embodied.md), [Scan to Print](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scan-to-print.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/design-studio/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. The package declares 3 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/design-studio/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `design_project`, `design_binding`, `design_closure`, `design_mechanism`, `design_order`. It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.4.7** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/design-studio/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/design-studio/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/design-studio.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/design-studio/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/design-studio/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="dev-workspace-index"></a>

## Developer Workspace Index

Build a bounded, dev-console-only index of the local OSHAL documentation and ask Jarvis for cited developer references.

Package `dev-workspace-index`, version **0.2.5**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dev-workspace-index/oshal-app.yaml).

### First workflow

1. As an admitted developer, build the bounded documentation index in the developer console.
2. Ask for a developer reference and open the returned citation to verify the answer.

Open **Developer Workspace** (`/api/dev-workspace-index/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dev-workspace-index/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `rag`, `app-dependencies`, `test-catalog`, `package-tools`, `application-authorization`, `experience-roles`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dev-workspace-index/authorization.yaml): `developer`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `workspace` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `operator`. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data. Declared knowledge collections: `dev-workspace-*`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.2.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dev-workspace-index/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/dev-workspace-index/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/dev-workspace-index.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dev-workspace-index/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dev-workspace-index/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="drone"></a>

## Drone Ops

Drone fleet automation control — arm, take off, fly waypoint missions, and coordinate multi-drone fleet plans inside a hard geofence with deterministic separation checks. A flight-planning concierge drafts single or fleet missions from natural language; a human approves every flight. Sim engine built in, MAVLink (ArduPilot/PX4) at the drone node.

Package `drone`, version **1.4.3**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone/oshal-app.yaml).

### First workflow

1. Open the fleet console and inspect telemetry and the configured geofence.
2. Review a draft mission and its deterministic separation checks in simulation before considering a separately authorized device command.

Open **Drone Ops** (`/api/drone/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`, `location`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.3.1** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/drone.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="drone-relay"></a>

## Drone Relay

Design a chain of mini drones that relays commands and telemetry drone to drone so one can work beyond the base link: size the hop from a link budget on ESP-NOW, Wi-Fi Direct, Wi-Fi mesh, BLE, LoRa or Wi-Fi HaLow, place the relay slots and spares, fail a relay in a simulated scenario and read how long the tip was out of reach and when the chain closed the gap and was restored — with the on-board and controller rules a companion firmware carries, and the signed, source-routed envelope shown hop by hop. Relays hover or perch, and a relay that never flew — a ground node on a short mast — holds an inner slot for days at no cost to the fleet; an out-of-band control channel (which, when it reaches, tells the far segment where to meet instead of leaving it to walk in blind) and a courier for bulk data are sized beside the chain, and every run states the buffer an outage costs. A chain may branch into a tree with a tip on each branch, or tile a survey area as a lattice the tip sweeps, and a saved formation drafts as a Drone Ops fleet mission that Drone Ops re-validates and a human approves there. A designer concierge sizes and explains through the same tools. Simulated; nothing here flies.

Package `drone-relay`, version **0.5.2**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone-relay/oshal-app.yaml).

### First workflow

1. Choose a radio technology and enter a link budget and proposed relay positions.
2. Inspect the calculated hops and telemetry path in the design model; a feasible model alone does not authorize a flight.

Open **Drone Relay** (`/api/drone-relay/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone-relay/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone-relay/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `drone_relay_plan`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.4.3** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone-relay/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone-relay/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/drone-relay.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone-relay/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/drone-relay/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="dnd"></a>

## Dungeon Master

Play D&D with an AI Dungeon Master on a cinematic shared board: claimed heroes and visible AI companions follow an explicit move, action, target, dice, result, and advance loop with natural narration, saved characters, multiplayer join codes, playback, and rewind. Open SRD 5.1 (CC-BY).

Package `dnd`, version **0.22.10**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dnd/oshal-app.yaml).

### First workflow

1. Start or join a table, claim a hero and inspect the shared board.
2. Make a move, choose an action and target, roll and inspect the result before advancing the turn.

Open **The Table** (`/api/dnd/table`), **TV Mode** (`/api/dnd/table?mode=tv`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dnd/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `tool-registry`, `voice`, `media-generation`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. The package declares 6 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dnd/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `dnd_campaigns`, `dnd_encounters`, `dnd_characters`, `dnd_archive`, `dnd_players`, `dnd_snapshots`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.21.10** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dnd/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/dnd/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/dnd.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dnd/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/dnd/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="eats"></a>

## Eats

AI food-delivery concierge: the real restaurants near your delivery address from Google Places, your tastes and allergies remembered, and a one-tap hand-off into Uber Eats at your address with the restaurant you chose. Other swarm bots can ask it to find food.

Package `eats`, version **1.5.8**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/eats/oshal-app.yaml).

### First workflow

1. Set your delivery address and inspect the nearby restaurants.
2. Choose a restaurant and review the handoff into Uber Eats; finish the order in that service.

Open **Order Food** (`/api/eats/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/eats/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `places.googleapis.com`, `maps.googleapis.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 2 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/eats/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `eats_profile`, `eats_carts`, `eats_cart_items`, `eats_orders`, `eats_conversations`, `eats_messages`, `eats_feedback`, `eats_place_lookups` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.5.0** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/eats/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/eats/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/eats.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/eats/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/eats/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="embodied"></a>

## Embodied Swarm

Drones are the eyes, a detached rolling six-axis arm is the hands, the swarm plans and you hold command — and the machine knows only what its sensors have seen. This is the simulation environment for that machine: the room starts entirely unknown; a base LiDAR and a mini drone's LiDAR map it into a 3-D occupancy grid (the drone exploring frontier to frontier), surfaces and objects are discovered from the map alone, plans are drafted against those discovered ids and rehearsed on a clone, you execute behind a confirm, every kinetic step is re-validated live against the map (unknown space blocks everything), the wrist camera looks before and after each grasp, the drone re-scans to verify, and a 3-D view shows the mapped voxels, the arm model and the simulated pictures. The drone can go first and blind: its upward ranger clears the climb, its pose is an estimate that drifts by a deterministic odometry model, and every sweep is registered scan-to-map (point-to-plane against the exact hit points the map kept) before it is integrated — a 10 cm error comes back under a millimetre, a registration that will not converge grounds the drone, the pad re-anchors it, and a true strike on something unmapped puts it down. The drone carries a chosen SENSOR SET: the 3-D LiDAR we would buy, or the 2-D ring plus downward depth camera of the drone we print — which flies in its own scan plane, holds altitude on a nadir ranger, registers in the plane against walls at any height, and explores by where its camera will learn the most. The drone we print is also a PARTS MODEL: sizing by momentum theory at the summed mass budget, every printed part a CAD Studio program (open it there for STEP, STL and drawings), the bought parts with approximate prices — the hardware design's tables are generated from it. A taught fridge door the arm pulls open against a 60 N seal is kept. The drone's TRUE pose can run on a physics plant: a package-owned MuJoCo engine container flies the printed drone's parts model (MJCF generated from it) under gusts with real contacts, and every guard, the map and the registration are unchanged; the first training task (hover and one leg) ships with its PID baseline, and a trained policy may fly the plant only after its recorded flight has passed this world's guards — the certification gate. The engine container is also a node on the swarm rail: it heartbeats in the way a drone node does and a world can run on it, so a real drone node slots in behind the same primitives. Named hidden scenes (the kitchen, a studio) are plain data the discovery never reads; a drone that reports itself lost recovers by a global search and its registered trail back to the pad. Deterministic, no hardware — every view says simulated.

Package `embodied`, version **0.20.6**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/embodied/oshal-app.yaml).

### First workflow

1. Open the simulation and inspect what the robot's sensors currently observe.
2. Draft a bounded simulated task and inspect the resulting trajectory and sensor evidence before considering hardware work.

Open **Embodied Swarm** (`/api/embodied/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md), [Circuit Lab](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/circuit-lab.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/embodied/README.md) for feature-specific requirements.

The manifest declares **544–2176 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/embodied/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `embodied_task`, `embodied_command_log`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.20.1** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/embodied/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/embodied/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/embodied.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/embodied/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/embodied/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="engineering-shelf"></a>

## Engineering shelf

One role for the engineering applications. Assigning its Engineer role at Access gives a person Design Studio, CAD Studio, Circuit Lab, Embodied Swarm and Scan to Print together, each on the person's own work. It has no screen of its own.

Package `engineering-shelf`, version **1.0.0**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/engineering-shelf/oshal-app.yaml).

### First workflow

1. Have an administrator assign the declared Engineer composite role.
2. Open an admitted engineering application and work on your own design; this package supplies access rather than a separate editor.

Use the application entry supplied by your installed workspace; this snapshot declares no direct static page in `ui.static`.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Design Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/design-studio.md), [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md), [Circuit Lab](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/circuit-lab.md), [Embodied Swarm](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/embodied.md), [Scan to Print](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scan-to-print.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/engineering-shelf/README.md) for feature-specific requirements.

The manifest declares **16–64 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `application-authorization`, `experience-roles`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/engineering-shelf/authorization.yaml): `engineer`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `shelf` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

This package is **absent from the default installer catalog**. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/engineering-shelf/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/engineering-shelf/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/engineering-shelf.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/engineering-shelf/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/engineering-shelf/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="fantasy-football"></a>

## Fantasy Football

Manage the fantasy football team you actually have. It reads your own ESPN league with your own connection, scores ESPN's raw projections with your league's own scoring rules (ESPN publishes stats, not points, and this package holds no stat table), and sets the lineup with the best chance of beating the team you play this week - which starts the volatile player when you are an underdog and the steady one when you are favoured, always beside what the safest lineup would have won. It prices every roster move over the rest of the season: a waiver board with a bid and a drop on every row, trades both managers gain from, and a one-week streaming lane. A league typed in by hand works with no ESPN connection at all. Your team, your leagues and your ledger are yours alone: no other user, operator included, can see them. Every lineup is recorded before kickoff and graded against what was actually started. It advises; you act.

Package `fantasy-football`, version **0.4.3**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/fantasy-football/oshal-app.yaml).

### First workflow

1. Connect your own ESPN league and select your team.
2. Inspect projections under that league's scoring rules and review a lineup or roster recommendation against the source data.

Open **Fantasy Football** (`/api/fantasy-football/`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `espn-fantasy` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/fantasy-football/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`, `fantasy-leagues`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `lm-api-reads.fantasy.espn.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 3 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/fantasy-football/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `ff_leagues`, `ff_projections`, `ff_player_weeks`, `ff_calls`, `ff_manual_leagues`, `ff_weeks`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.2.3** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/fantasy-football/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/fantasy-football/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/fantasy-football.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/fantasy-football/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/fantasy-football/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="feeds"></a>

## Feeds

Your connected message feeds in one place — live stream, activity trends, hot channels, and trending topics over your own Slack messages. Other swarm bots can ask the curator "what did I miss" and get a signal-first summary.

Package `feeds`, version **1.2.7**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/feeds/oshal-app.yaml).

### First workflow

1. Connect your message source and open Feeds.
2. Inspect the live stream and activity trends, then ask the curator what changed and compare its answer with the source messages.

Open **Feeds** (`/api/feeds/dashboard`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | `slack` |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/feeds/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/feeds/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `feed_messages`, `feed_settings`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.2.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/feeds/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/feeds/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/feeds.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/feeds/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/feeds/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="finance"></a>

## Finance

Your household money in one place. Bring in the statement files your bank lets you download (CSV, OFX or QFX), or link your banks and brokerages (via Plaid — OSHAL never sees your bank password), to see balances, net worth, the bills coming due (found in your repeating payments or, when you turn it on, in your own Gmail, kept once you confirm them), every payment that repeats with what it costs a year (keep it, track it as a bill or mark it to cancel), spending by category and month against your own plan, and what you are saving for, with a plain-English brief; brokerage holdings count toward net worth as they stood at the last sync, and how investments performed over time is not tracked here. Finance pays no bill; nothing is traded or moved. No crypto.

Package `finance`, version **1.8.5**, suite `ai-finance`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance/oshal-app.yaml).

### First workflow

1. Import a small bank statement in CSV, OFX or QFX format, or connect an account through the supported bank-linking flow.
2. Inspect Accounts and Transactions, then review Spending or Bills against the source statement.

Open **Finance** (`/api/finance/app`), **Accounts** (`/api/finance/p/accounts`), **Transactions** (`/api/finance/p/transactions`), **Bills** (`/api/finance/p/bills`), **Recurring** (`/api/finance/p/recurring`), **Spending** (`/api/finance/p/spending`); see the manifest for all 13 declared destinations. Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Intelligent Trades](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/trading.md), [World Intelligence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/world.md), [Kalshi Prediction Markets](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/kalshi.md), [Daily Trade Recap](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/daily-trade-recap.md) |
| Optional connectors | `google` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `payments`, `app-dependencies`, `specialist-context`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `gmail.googleapis.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 7 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `oshal_finance_items`, `oshal_finance_data`, `oshal_finance_payments`, `oshal_finance_analysis`, `finance_books`, `finance_accounts`, `finance_transactions`, `finance_imports` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.3.0** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/finance.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="finance-experience"></a>

## Finance

Opens Finance as one application, with your money, trades, markets and world events and the work running on them.

Package `finance-experience`, version **1.0.1**, suite `ai-finance`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance-experience/oshal-app.yaml).

### First workflow

1. Open Finance and select the money or markets view you need.
2. Review the record in its owning application; connections and trading authority remain specific to that application.

Use the application entry supplied by your installed workspace; this snapshot declares no direct static page in `ui.static`.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Finance](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/finance.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Intelligent Trades](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/trading.md), [World Intelligence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/world.md), [Kalshi Prediction Markets](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/kalshi.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance-experience/README.md) for feature-specific requirements.

The manifest declares **16–64 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `application-authorization`, `experience`, `experience-roles`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance-experience/authorization.yaml): `member`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `application` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

This package is **absent from the default installer catalog**. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance-experience/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance-experience/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/finance-experience.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance-experience/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/finance-experience/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="futures-research"></a>

## Futures Research

Walk-forward CME and Micro futures study reviews, proposal review queue, and forward-call grading with explicit adoption in Intelligent Trades and zero order execution.

Package `futures-research`, version **1.2.0**, suite `ai-finance`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/futures-research/oshal-app.yaml).

### First workflow

1. Open a walk-forward study and inspect its period, inputs and grading.
2. Review a proposal and forward calls; explicit adoption belongs in Intelligent Trades and this research surface executes no orders.

Open **Futures Research** (`/api/futures-research/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Intelligent Trades](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/trading.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/futures-research/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `bound-workflow-results`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.1** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/futures-research/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/futures-research/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/futures-research.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/futures-research/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/futures-research/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="game-show"></a>

## Game Show

AI game night that plays like the real TV show. Press a show to play against computer players right away, or host for friends: everyone joins from their phone and takes a podium — shown as their own camera, an avatar, or just a name, their call — and the AI host runs the whole broadcast: a survey generated on the fly, a buzzer race to answer, strikes and steals, a contestant interview you actually answer, and cutaway shots (team huddle, audience pan, celebration) on the big screen. Watch on a TV and buzz on your phone — say your answer out loud on the clicker — or play the whole studio in ONE browser window with the rehearsal view. Four shows ship on the one modular engine: Family Feud (with Fast Money), Jeopardy (with Double Jeopardy), Wheel of Fortune, and Whammy; the host can also play their OWN questions, no AI required.

Package `game-show`, version **0.13.3**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/game-show/oshal-app.yaml).

### First workflow

1. Choose a show and start against computer players, or create a hosted game.
2. For a hosted game, join from a phone and take a podium; inspect the host desk and big screen before starting a round.

Open **Play** (`/api/game-show/stage`), **Big Screen** (`/api/game-show/stage?view=tv`), **Clicker** (`/api/game-show/stage?view=clicker`), **Host Desk** (`/api/game-show/stage?view=host`), **How to Play** (`/api/game-show/stage?view=help`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/game-show/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `tool-registry`, `voice`, `media-generation`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. The package declares 3 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/game-show/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `gameshow_rooms`, `gameshow_state`, `gameshow_seats`, `gameshow_events`, `gameshow_presence`, `gameshow_podiums`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.12.8** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/game-show/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/game-show/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/game-show.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/game-show/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/game-show/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="games"></a>

## Games

A focused cockpit toolbar with direct launchers for the AI Dungeon Master and Game Show.

Package `games`, version **1.1.1**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/games/oshal-app.yaml).

### First workflow

1. Open Games and choose D&D or Game Show.
2. Start the game in its owning application; saved sessions and multiplayer rules belong to that game.

Open **D&D** (`/api/dnd/table`), **Game Show** (`/api/game-show/stage`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Dungeon Master](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/dnd.md), [Game Show](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/game-show.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/games/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. This collection delegates work and records to its member applications; removing the collection does not by itself establish removal of member data. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.1** of this package. Its version matches this page, but matching version strings alone are not an acceptance result. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

No Test Lab catalog is declared in this snapshot. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/games.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/games/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/games/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="rides"></a>

## Get a Ride

AI Uber Rides concierge on a real map — set pickup and destination by pin or address, see the measured distance, compare ride types with labelled fare estimates, and hand off a ready deep link you confirm and pay in your own Uber app.

Package `rides`, version **1.5.9**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/rides/oshal-app.yaml).

### First workflow

1. Place pickup and destination pins or enter addresses on the map.
2. Compare the labelled estimates and inspect the route, then follow the Uber handoff to confirm and pay there.

Open **Get a Ride** (`/api/rides/app`), **Trips** (`/api/rides/app?view=history`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `uber-rides` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/rides/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `nominatim.openstreetmap.org`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/rides/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `rides_profile`, `rides_requests`, `rides_conversations`, `rides_messages`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.5.5** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/rides/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/rides/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/rides.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/rides/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/rides/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="hello-oshal"></a>

## Hello OSHAL

The minimal working example — two route modules (one application route plus the /_smoke readiness route) and one ribbon tile. Copy it to start a new extension.

Package `hello-oshal`, version **1.2.5**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/hello-oshal/oshal-app.yaml).

### First workflow

1. Open Hello OSHAL and read its example page.
2. Request /api/hello-oshal/ping on your server and inspect the package identity; use this as the starting point for your own package.

Open **Hello OSHAL** (`/api/hello-oshal/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/hello-oshal/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `test-catalog`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data. Declared knowledge collections: `hello-oshal-*`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.2.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/hello-oshal/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/hello-oshal/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/hello-oshal.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/hello-oshal/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/hello-oshal/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="home-experience"></a>

## Home

Your schedule, shopping list, household updates and explicitly connected applications in the established Home layout.

Package `home-experience`, version **1.0.7**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/home-experience/oshal-app.yaml).

### First workflow

1. Open Home under the intended adult, child or guest role.
2. Inspect the schedule and household cards, then open the owning application for a change.

Open **Home** (`/api/home-experience/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Shopping](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/purchasing.md), [Smart Home](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/home.md), [Finance](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/finance.md), [Little Monsters](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/little-monsters.md), [Movies & TV](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/movies.md), [Spotify](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/spotify.md), [Travel](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/travel.md), [AI Office](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/presentations.md), [Calendar Preparation](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/calendar.md), [Circuit Lab](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/circuit-lab.md), [Intelligent Communication](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/email-summarizer.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/home-experience/README.md) for feature-specific requirements.

The manifest declares **16–64 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `application-authorization`, `experience`, `experience-roles`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/home-experience/authorization.yaml): `adult`, `child`, `guest`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `application` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.0.6** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/home-experience/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/home-experience/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/home-experience.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/home-experience/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/home-experience/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="workspace"></a>

## Home Workspace

One home ribbon for Smart Home, Switchboard, Social, Intelligent Career, Storage and Video Studio. Each destination remains owned by its member app.

Package `workspace`, version **1.0.1**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/workspace/oshal-app.yaml).

### First workflow

1. Open Home Workspace and choose one of its admitted application destinations.
2. Resume the work in that member's screen; it keeps its own data and role checks.

This package opens member applications through its declared toolbar. It does not supply another copy of their editors.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Smart Home](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/home.md), [Social](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/social.md), [Intelligent Career](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/career-hunter.md), [Storage](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/storage.md), [Switchboard](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/switchboard.md), [Video Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/video.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `smartthings`, `google-home`, `linkedin`, `twitter`, `meta-business`, `facebook`, `google`, `anthropic`, `firecrawl`, `twilio`, `dropbox`, `github`, `google-drive`, `outlook`, `slack` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/workspace/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. This collection delegates work and records to its member applications; removing the collection does not by itself establish removal of member data. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.0.0** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

No Test Lab catalog is declared in this snapshot. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/workspace.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/workspace/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/workspace/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="identity"></a>

## Identity Hub

Every account you've connected, in one place — click to jump straight into Gmail, LinkedIn, your smart-home app, and more, reconnect a login that's expired, or connect a new one. Plus an optional access review that flags what needs attention. OSHAL never shows or hands back a password — this launches accounts you've already authorized.

Package `identity`, version **1.2.8**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/identity/oshal-app.yaml).

### First workflow

1. Open Identity Hub and inspect your connected accounts.
2. Reconnect an expired account or follow its destination link; review an optional access finding before changing a connection.

Open **Identity Hub** (`/api/identity/`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/identity/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`, `jarvis-briefings`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.2.5** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/identity/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/identity/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/identity.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/identity/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/identity/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="career-hunter"></a>

## Intelligent Career

Search employers' public job feeds, score selected recent openings against your private career profile, and save jobs to your board. Move a selected job to your submission queue, choose any other experience to include, generate and review its résumé and cover letter, then approve submission. Prepare for interviews after submitting. Track recorded applications and matching email updates in your private workspace. Your main résumé is one record: edit it as a Word document on the My résumé page or job by job on Work history, and each shows what the other saved. Work history also holds your expanded experience: the client engagements you did under each job, and your client accounts. One concierge on every page, and through Jarvis, reads and changes anything in Career for you: your saved jobs and applications, your résumé and work history, your settings, the companies you want and your recruiters. A change to your résumé, and anything that spends or sends, waits for your approval, with Undo. The Download my data page lists every role, bullet, skill and history record Career keeps for you, with Download and Print.

Package `career-hunter`, version **1.80.15**, suite `ai-knowledge`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-hunter/oshal-app.yaml).

### First workflow

1. Complete your career record and job preferences, then search and save a relevant opening to My jobs.
2. Review the job's prepared documents and submission activity; approve the specific application before a connected device acts.

Open **Home** (`/api/career-hunter/home`), **Career Review** (`/api/career-hunter/review`), **Find jobs** (`/api/career-hunter/search-ui`), **My jobs** (`/api/career-hunter/board-native`), **Submission activity** (`/api/career-hunter/submissions`), **Recruiters** (`/api/career-hunter/recruiters-ui`); see the manifest for all 16 declared destinations. Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Portrait Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/portrait-studio.md), [AI Office](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/presentations.md), [Social](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/social.md) |
| Optional connectors | `anthropic`, `firecrawl`, `google`, `twilio` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-hunter/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `package-tools`, `specialist-context`, `test-catalog`, `graph`, `notifications`, `app-dependencies`, `application-authorization`, `signed-package-callbacks`, `experience-roles`, `experience`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `*.myworkdayjobs.com`, `*.fa.oraclecloud.com`, `*.fa.us2.oraclecloud.com`, `*.fa.us6.oraclecloud.com`, `*.fa.ocs.oraclecloud.com`, `api.smartrecruiters.com`, `gmail.googleapis.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-hunter/authorization.yaml): `member`, `admin`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `career` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

The package declares 22 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-hunter/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `career_hunter_tenants`, `career_hunter_applications`, `career_digest_settings`, `career_score_settings`, `career_automation_settings`, `career_user_targets`, `career_companies`, `career_postings` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.47.11** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-hunter/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-hunter/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/career-hunter.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-hunter/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/career-hunter/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="intelligent-career"></a>

## Intelligent Career

One front door for your job search: the board, search, resume and strengthen tools and your profile picture, with account setup inside Career Settings and optional Social workspace access when your role allows it.

Package `intelligent-career`, version **1.1.14**, suite `ai-knowledge`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-career/oshal-app.yaml).

### First workflow

1. Open Intelligent Career and complete account setup in Career Settings.
2. Move between search, your board, resume and profile picture; the owning applications retain their records and approvals.

This package opens member applications through its declared toolbar. It does not supply another copy of their editors.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Intelligent Career](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/career-hunter.md), [Portrait Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/portrait-studio.md), [Social](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/social.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `anthropic`, `firecrawl`, `google`, `twilio`, `microsoft`, `linkedin`, `twitter`, `meta-business`, `facebook` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-career/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. This collection delegates work and records to its member applications; removing the collection does not by itself establish removal of member data. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.6** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

No Test Lab catalog is declared in this snapshot. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/intelligent-career.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-career/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-career/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="email-summarizer"></a>

## Intelligent Communication

Your inbox, calendar, social channels and day in one surface. Reads the signed-in user's own connected Gmail + Google Calendar or Outlook / Microsoft 365 mail + calendar, builds a prioritized "My Day" digest, drafts replies with the communications bot, and publishes to the person's own X, LinkedIn, Facebook Page, Slack and Mastodon accounts from a Buffer-style desk: write once, customize per channel, add to the queue, schedule or post now, answer Slack and X mentions in place, and announce a live stream on every channel. Sending mail is a single explicit-confirm gated action; every social publish goes out on the person's own connection through the kernel. The bot does the reasoning on its own harness/model with cost captured per user.

Package `email-summarizer`, version **1.8.2**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/email-summarizer/oshal-app.yaml).

### First workflow

1. Connect your own Google or Microsoft mail and calendar and open My Day.
2. Compare a prioritized item with its source message, then review a drafted reply before sending.

Open **My Day** (`/api/email/my-day`), **Inbox** (`/api/email/inbox`), **Social** (`/api/email-social/`), **Engage** (`/api/email-social/?view=engage`), **Go Live** (`/api/email-social/?view=live`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `google`, `outlook`, `yahoo`, `twilio`, `facebook`, `meta-business`, `twitter`, `linkedin`, `slack`, `mastodon` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/email-summarizer/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `jarvis-briefings`, `test-catalog`, `app-dependencies`, `memory`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `gmail.googleapis.com`, `www.googleapis.com`, `graph.microsoft.com`, `graph.facebook.com`, `api.twitter.com`, `api.linkedin.com`, `slack.com`, `mastodon.social`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 5 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/email-summarizer/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `oshal_email_messages`, `oshal_email_sync`, `oshal_email_social_posts`, `oshal_email_social_settings`, `oshal_email_social_events`, `oshal_email_digests`, `oshal_email_watches`, `oshal_email_watch_hits`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.6.7** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/email-summarizer/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/email-summarizer/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/email-summarizer.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/email-summarizer/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/email-summarizer/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="intelligent-operations"></a>

## Intelligent Operations

Watch monitored installations and recorded server health: last-heard times, firing alerts, and healthy, degraded or unknown assets. Inspect source-owned telemetry, recorded topology and incident work in an operator workspace. Stored-query filtering, noise reduction and bounded evidence packets support accountable RCA investigation and review. A separately configured personal Kubernetes connection enables current pod inspection, logs and reviewed commands; the evidence-only analysis bot receives selected results and no cluster credential. Report acceptance does not establish verified recovery. A generated response (remediate.sh, verify.sh, rollback.md, verify.md) can be approved as exact artifacts for one exec on one observed pod through that same personal connection, then verified against a resolved signal before the canonical ticket is updated. Four monitoring desks over the same pipeline, App Ops, Sec Ops, Platform Ops and Dev Ops, each with its own alert rules, alert topic and role: what is firing in security, in the platform, in the applications or in releases.

Package `intelligent-operations`, version **1.9.8**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-operations/oshal-app.yaml).

### First workflow

1. Open Overview and inspect the source and last-heard time of a monitored installation.
2. Follow a firing alert into recorded telemetry, topology or incident work; distinguish missing/stale data from healthy assets and review operator actions separately.

Open **Overview** (`/api/intelligent-operations/app#overview`), **App Ops** (`/api/intelligent-operations/app#app-ops`), **Sec Ops** (`/api/intelligent-operations/app#sec-ops`), **Platform Ops** (`/api/intelligent-operations/app#platform-ops`), **Dev Ops** (`/api/intelligent-operations/app#dev-ops`), **Systems** (`/api/intelligent-operations/app#systems`); see the manifest for all 18 declared destinations. Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-operations/README.md) for feature-specific requirements.

The manifest declares **192–768 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `application-authorization`, `experience`, `app-dependencies`, `test-catalog`, `notify.send`, `connector.read.kubernetes`, `connector.read.splunk`, `connector.read.jira`, `connector.read.gitlab`, `connector.read.servicenow`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-operations/authorization.yaml): `reader`, `operator`, `ops-app`, `ops-security`, `ops-platform`, `ops-release`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `application` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `public`. The package declares 31 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-operations/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `operations_deliveries`, `operations_delivery_attempts`, `operations_processing`, `operations_topology_scans`, `operations_topology_decisions`, `operations_policies`, `operations_policy_bindings`, `operations_filter_decisions` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.2.2** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-operations/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-operations/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/intelligent-operations.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

For Operations, distinguish observed monitoring health from automatic root-cause/fix execution. Missing or stale telemetry must not be presented as healthy.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-operations/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-operations/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="intelligent-processing"></a>

## Intelligent Processing

A queue for self-monitoring alerts that need a root cause: file the alert as a ticket and it runs Intelligent Operations' RCA pipeline (investigate, review, revise), proposing a fix for an operator to run. On this installation no alert source opens these tickets and the platform's System Health and Pipeline Admin screens are not available, so tickets are filed by hand with the alert text.

Package `intelligent-processing`, version **1.1.0**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-processing/oshal-app.yaml).

### First workflow

1. Open the queue and inspect a self-monitoring alert's ticket and source evidence.
2. Inspect investigation/review results and any proposed fix; the installed RCA pipeline must report readiness and an operator separately decides whether to run the fix.

Open **Intelligent Processing** (`/apps/intelligent-processing/ui/index.html`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Intelligent Operations](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/intelligent-operations.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-processing/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.0.1** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-processing/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-processing/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/intelligent-processing.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

The presence of an RCA queue does not establish that the deployed investigation/review/fix pipeline is ready. Read its installed refusal or readiness result before relying on automation.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-processing/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-processing/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="intelligent-sports"></a>

## Intelligent Sports

One front door for sport. Intelligent Sports is a group with no work of its own: one toolbar that opens its two member applications' screens. Fantasy Football manages your own fantasy football team, and Sports Edge follows a team's next game with an odds maker that is graded on closing-line value before it may stake anything. Each does its own work and keeps its own data.

Package `intelligent-sports`, version **1.0.4**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-sports/oshal-app.yaml).

### First workflow

1. Open Intelligent Sports and choose Fantasy Football or Sports Edge.
2. Inspect the team or matchup in its owning application, with its own source connection and rules.

This package opens member applications through its declared toolbar. It does not supply another copy of their editors.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Fantasy Football](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/fantasy-football.md), [Sports Edge](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/sports-edge.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `espn-fantasy` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-sports/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. This collection delegates work and records to its member applications; removing the collection does not by itself establish removal of member data. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.0.1** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

No Test Lab catalog is declared in this snapshot. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/intelligent-sports.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-sports/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/intelligent-sports/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="trading"></a>

## Intelligent Trades

Your stock portfolio and trading desk. Connect your brokerage account (Charles Schwab) to see its positions, day change and how it performed over a week, a month or a year against the S&P 500; research stocks; and test strategies in a separate paper book, with a decision trail from signals to orders. Trading actions follow the connected account's supported controls. Cash equities. No crypto.

Package `intelligent-trades`, version **1.62.5**, suite `ai-finance`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/trading/oshal-app.yaml).

### First workflow

1. Connect a supported brokerage account and inspect positions and the displayed performance period.
2. Research a stock or run a paper strategy test; inspect the paper/live posture before any separately authorized order workflow.

Open **Intelligent Trades** (`/api/trading/`), **World Intelligence** (`/api/world/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [World Intelligence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/world.md), [Futures Research](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/futures-research.md), [Print Ingest](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/print-ingest.md) |
| Optional connectors | `finnhub` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/trading/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `bound-workflow-results`, `futures-forward-receipts`, `futures-archive-import`, `world-data`, `rag`, `specialist-context`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `www.sec.gov`, `data.sec.gov`, `finnhub.io`, `mba.tuck.dartmouth.edu`, `home.treasury.gov`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 14 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/trading/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `oshal_trading_watchlist`, `trading_paper_config`, `trading_paper_account`, `trading_paper_positions`, `trading_paper_orders`, `trading_paper_decisions`, `trading_paper_ticks`, `trading_paper_equity_daily` (see migrations for the rest). It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.53.5** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/trading/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/trading/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/intelligent-trades.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/trading/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/trading/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="jarvis-experience"></a>

## Jarvis

Your assistant briefing, conversations, agenda and admitted applications.

Package `jarvis-experience`, version **1.1.7**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/jarvis-experience/oshal-app.yaml).

### First workflow

1. Open Jarvis and inspect the briefing and agenda available to your account.
2. Choose an admitted application or continue a conversation; inspect any requested change in the owning application.

Open **Jarvis** (`/api/jarvis-experience/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Smart Home](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/home.md), [Shopping](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/purchasing.md), [Finance](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/finance.md), [Little Monsters](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/little-monsters.md), [Movies & TV](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/movies.md), [Spotify](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/spotify.md), [Travel](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/travel.md), [AI Office](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/presentations.md), [Calendar Preparation](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/calendar.md), [Intelligent Communication](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/email-summarizer.md), [World Intelligence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/world.md), [Switchboard](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/switchboard.md), [Social](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/social.md), [Calling Assistant](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/calling-assistant.md), [Marketing Engine](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/marketing-engine.md), [Venture Plan](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/venture-plan.md), [Payroll](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/payroll.md), [Payments](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/payments.md), [Identity Hub](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/identity.md), [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md), [Circuit Lab](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/circuit-lab.md), [Create](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/create.md), [Portrait Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/portrait-studio.md), [Video Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/video.md), [LoRA Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/lora.md), [Vids Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/vids.md), [Creative Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/creative-studio.md), [Scan to Print](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scan-to-print.md), [Brand Graphics](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/brand-graphics.md), [Motion Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/motion-studio.md), [Publishing Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/publishing-studio.md), [PDF Workbench](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/pdf-workbench.md), [Scene Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scene-studio.md), [Storage](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/storage.md), [Intelligent Career](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/career-hunter.md), [Dungeon Master](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/dnd.md), [Game Show](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/game-show.md), [Games](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/games.md), `jarvis`, `workflow-studio` |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/jarvis-experience/README.md) for feature-specific requirements.

The manifest declares **16–64 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `application-authorization`, `experience`, `experience-roles`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/jarvis-experience/authorization.yaml): `member`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `application` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.6** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/jarvis-experience/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/jarvis-experience/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/jarvis-experience.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/jarvis-experience/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/jarvis-experience/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="job-apply"></a>

## Job Apply

Choose which connected device Career and Jarvis use when applying to jobs. Lists your connected Open Swarm Orbit computers and browser workers, explains how to connect one when none are connected, and runs the job-apply submission workflow.

Package `job-apply`, version **1.2.0**, suite `ai-knowledge`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/job-apply/oshal-app.yaml).

### First workflow

1. Open Job Apply and inspect the list of connected Orbit computers and browser workers.
2. Select the intended device and run the named readiness check before using it from Career.

Open **Job Apply** (`/api/job-apply/settings`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Intelligent Career](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/career-hunter.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/job-apply/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.6** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/job-apply/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/job-apply/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/job-apply.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/job-apply/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/job-apply/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="kalshi"></a>

## Kalshi Prediction Markets

Browse Kalshi's open event contracts with a verdict on every one, and ask the quant why a bet is bad or good. Every open market is weighed the same way — its calibrated true probability (from settled-market history) versus price plus fees — and the markets with an edge are ranked with Kelly-sized stakes and explicit risk flags. Portfolio view and order placement ride the per-user connector, confirm-gated and demo-exchange-first (KALSHI_LIVE_ENABLED gates live money; every order and refusal is audited).

Package `kalshi`, version **1.10.3**, suite `ai-finance`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/kalshi/oshal-app.yaml).

### First workflow

1. Browse an open event contract and inspect its probability, price and verdict.
2. Ask the quant to explain the evidence and calibration; a displayed verdict is not an executed order or a guarantee.

Open **Kalshi** (`/api/kalshi/`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | `kalshi` |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/kalshi/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `jarvis-briefings`, `test-catalog`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `api.elections.kalshi.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 4 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/kalshi/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `kalshi_orders`, `kalshi_predictions`, `kalshi_forecast_log`, `kalshi_scan_snapshots`, `kalshi_scan_settings`, `kalshi_scan_alerts`, `kalshi_calibration_walks`, `kalshi_calibration_samples` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.7.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/kalshi/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/kalshi/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/kalshi.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/kalshi/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/kalshi/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="youtube-kids"></a>

## Kid Lens

Upload your YouTube Takeout watch history for each child in your household (up to 8 profiles) and get a parent-friendly brief on what each kid is into — top interests, what the unfamiliar channels actually are, gift ideas, and conversation openers. Read-only; nothing is posted or sent.

Package `youtube-kids`, version **1.4.0**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/youtube-kids/oshal-app.yaml).

### First workflow

1. Create a child profile and upload that child's YouTube Takeout watch history.
2. Read the interests and channel explanations in the parent brief; keep different children's imports in their own profiles.

Open **Kid Lens** (`/api/youtube-kids/`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/youtube-kids/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `memory`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 3 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/youtube-kids/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `is`, `oshal_youtube_activity`, `oshal_youtube_children`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.2.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/youtube-kids/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/youtube-kids/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/youtube-kids.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/youtube-kids/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/youtube-kids/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="life"></a>

## Life

One desk for everything lifestyle: movies & TV, music, food delivery, rides, shopping, travel, payments, and the weekly AI Bake-Off — each already its own app, gathered here so you don't have to hunt the full catalog for them.

Package `life`, version **1.0.2**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/life/oshal-app.yaml).

### First workflow

1. Open Life and choose the relevant movie, music, shopping, food, ride or travel destination.
2. Complete the workflow in that member application and inspect its own connection and purchase handoff.

Open **Movies & TV** (`/api/movies/app`), **Music** (`/api/spotify/app`), **Order Food** (`/api/eats/app`), **Get a Ride** (`/api/rides/app`), **Shopping** (`/api/purchasing/chat`), **Travel** (`/api/travel/app`); see the manifest for all 8 declared destinations. Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Movies & TV](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/movies.md), [Spotify](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/spotify.md), [Eats](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/eats.md), [Get a Ride](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/rides.md), [Shopping](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/purchasing.md), [Travel](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/travel.md), [Payments](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/payments.md), [AI Bake-Off](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/bake-off.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/life/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. This collection delegates work and records to its member applications; removing the collection does not by itself establish removal of member data. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.0.1** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/life/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/life/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/life.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/life/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/life/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="little-monsters"></a>

## Little Monsters

SAT and ACT Study Lab with a shared question bank, private answer and timing history, progress dashboard, saved topic training, monster-taught lesson videos and a Jarvis study coach, plus class lectures, flashcards and tutoring.

Package `little-monsters`, version **1.9.5**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/little-monsters/oshal-app.yaml).

### First workflow

1. Open SAT & ACT, choose a topic and complete a short practice set.
2. Review the answer and timing history on the progress dashboard; use Tutor or Flashcards for the topic that needs practice.

Open **SAT & ACT** (`/api/education/test-prep`), **Class dashboard** (`/api/education/dashboard`), **My Day** (`/api/education/my-day`), **Tutor** (`/api/education/tutor`), **Flashcards** (`/api/education/flashcards-hub`), **Games** (`/api/education/arcade`); see the manifest for all 17 declared destinations. Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [AI Office](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/presentations.md), [Circuit Lab](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/circuit-lab.md), [Intelligent Communication](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/email-summarizer.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/little-monsters/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `bound-workflow-results`, `application-authorization`, `experience-roles`, `test-catalog`, `deck-generation`, `voice`, `rag`, `tool-registry`, `storage`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `openlibrary.org`, `covers.openlibrary.org`, `api.crossref.org`, `doi.org`, `dx.doi.org`, `en.wikipedia.org`, `*.wikipedia.org`, `www.britannica.com`, `www.nationalgeographic.com`, `kids.nationalgeographic.com`, `science.nasa.gov`, `www.nasa.gov`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/little-monsters/authorization.yaml): `student`, `teacher`, `admin`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `learner` (own), `teaching` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `public`. The package declares 23 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/little-monsters/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `lm_classes`, `lm_students`, `lm_enrollments`, `lm_flashcard_sets`, `lm_flashcards`, `lm_flashcard_progress`, `lm_assignments`, `lm_xp_events` (see migrations for the rest). Declared knowledge collections: `lm-class-*`, `lm-cls-*`, `lm-prv-*`, `lm-shr-*`, `lm-material-*`, `lm-global-*`. It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.7.2** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/little-monsters/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/little-monsters/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/little-monsters.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/little-monsters/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/little-monsters/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="lora"></a>

## LoRA Studio

Owned character identity and dataset captions with in-place editing, worker-confirmed synchronization and guarded training.

Package `lora`, version **1.10.7**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/lora/oshal-app.yaml).

### First workflow

1. Create a character identity and review the images and captions in its dataset.
2. Confirm worker synchronization before requesting training; inspect the recorded training result.

Open **LoRA Studio** (`/api/lora/ui`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/lora/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`, `authenticated-artifacts`, `application-authorization`, `signed-package-callbacks`, `experience-roles`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/lora/authorization.yaml): `viewer`, `trainer`, `source-editor`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `lora` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

The package declares 12 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/lora/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `oshal_lora_characters`, `oshal_lora_models`, `oshal_lora_scores`, `oshal_lora_cell_images`, `oshal_lora_dataset_images`, `oshal_lora_dataset_staging`, `oshal_lora_callback_grants`, `oshal_lora_callback_nonces` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.8.3** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/lora/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/lora/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/lora.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/lora/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/lora/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="marketing-suite"></a>

## Marketing

One front door for taking a product to market. Marketing is a group with no work of its own: one toolbar that opens its member applications' screens, and a setup page that shows what is armed and what still needs you. Each member does its own work: Marketing Engine the campaign board with its consent gates and weekly scorecard, Switchboard the compose desk and scheduled calendar, Social your social presence and the signals you follow, and Brand Graphics, AI Office and Video Studio the graphics, decks and clips a launch needs.

Package `marketing-suite`, version **1.1.4**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/marketing-suite/oshal-app.yaml).

### First workflow

1. Open Marketing and read the setup page's armed and missing requirements.
2. Choose the campaign or content screen and perform the work in its owning member application.

This package opens member applications through its declared toolbar. It does not supply another copy of their editors.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Marketing Engine](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/marketing-engine.md), [Switchboard](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/switchboard.md), [Social](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/social.md), [Brand Graphics](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/brand-graphics.md), [AI Office](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/presentations.md), [Video Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/video.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `linkedin`, `mastodon`, `bluesky`, `resend`, `google`, `google-search-console`, `posthog`, `twitter`, `meta-business`, `outlook`, `twilio`, `facebook`, `slack`, `dropbox`, `github`, `google-drive`, `microsoft` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/marketing-suite/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. This collection delegates work and records to its member applications; removing the collection does not by itself establish removal of member data. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.2** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

No Test Lab catalog is declared in this snapshot. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/marketing-suite.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/marketing-suite/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/marketing-suite/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="marketing-engine"></a>

## Marketing Engine

Takes a built Open Swarm product to traffic, users, and revenue: campaign board with stage-gated intake, per-channel consent (explicit opt-in, default OFF), UTM-tagged links, a deterministic metrics scorecard, experiment registry, budget proposals a human approves, and weekly review tickets worked by inline concierge bots only after human approval.

Package `marketing-engine`, version **0.6.10**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/marketing-engine/oshal-app.yaml).

### First workflow

1. Create a campaign intake with a measurable goal and inspect its stage requirements.
2. Review drafted content and metrics with each channel initially unarmed; opt in to a specific channel only for the intended publication.

Open **Marketing** (`/api/marketing`), **Content Studio** (`/api/marketing?view=content`), **LinkedIn Assistant** (`/api/linkedin-assistant/panel`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Finance](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/finance.md) |
| Optional connectors | `linkedin`, `mastodon`, `bluesky`, `resend`, `google`, `google-search-console`, `posthog`, `twitter`, `meta-business` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/marketing-engine/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `notifications`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. The package declares 11 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/marketing-engine/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `oshal_marketing_campaigns`, `oshal_marketing_channel_authorizations`, `oshal_marketing_content`, `oshal_marketing_experiments`, `oshal_marketing_budget_ledger`, `oshal_marketing_events`, `oshal_marketing_scorecard_weeks`, `oshal_marketing_run_ledger` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.5.6** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/marketing-engine/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/marketing-engine/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/marketing-engine.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/marketing-engine/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/marketing-engine/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="motion-studio"></a>

## Motion Studio

Edit saved motion compositions with selectable layers, video and audio clips, motion blur, native properties, inline captions, keyframes, masks and photos.

Package `motion-studio`, version **0.4.6**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/motion-studio/oshal-app.yaml).

### First workflow

1. Create a motion composition and add a layer, caption or owned media clip.
2. Change a native property or keyframe, save and reopen the composition, then inspect a rendered result.

Open **Motion editor** (`/api/motion-studio/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/motion-studio/README.md) for feature-specific requirements.

The manifest declares **32–1024 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `application-authorization`, `test-catalog`, `app-dependencies`, `experience-roles`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/motion-studio/authorization.yaml): `viewer`, `reader`, `creator`, `editor`, `exporter`, `administrator`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `projects` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `public`. The package declares 4 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/motion-studio/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `motion_blob_epochs`, `motion_projects`, `motion_assets`, `motion_revisions`, `motion_revision_assets`, `motion_requests`, `motion_media_assets`, `motion_revision_media_assets`. It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.2.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/motion-studio/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/motion-studio/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/motion-studio.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/motion-studio/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/motion-studio/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="movies"></a>

## Movies & TV

AI movies & TV concierge — search films and shows, see where they're streaming, watch trailers, get recommendations, build a watchlist, and find showtimes.

Package `movies`, version **1.1.8**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/movies/oshal-app.yaml).

### First workflow

1. Search for a film or show and inspect its availability and trailer.
2. Add a choice to your watchlist or follow the streaming/showtime handoff.

Open **Movies & TV** (`/api/movies/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | `tmdb` |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/movies/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `api.themoviedb.org`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/movies/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `movies_profile`, `movies_watchlist`, `movies_conversations`, `movies_messages`, `movies_feedback`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/movies/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/movies/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/movies.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/movies/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/movies/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="ocean-lab"></a>

## Ocean Lab

Ambient-energy design lab — model a machine that moves on tidal and current flow or on the soil thermal gradient, size its rotor with real blade-element momentum theory, and export printable geometry. Three surfaces: a harvest siting console (energy budgets, seasonal gap analysis, storage sizing), a blade studio (NACA sections, panel-method polars, Cp sweeps, STL/OBJ/SCAD/DXF export), and the Explorer — the design study's 300 mm wave explorer as a saved vehicle whose sea-state table, year and stage recompute from its design vector, with its eleven parts as CAD Studio programs and a displacement budget that gates the stage. Every model runs in-process and deterministically; every site parameter is illustrative, not surveyed, and no hardware was built.

Package `ocean-lab`, version **1.3.6**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/ocean-lab/oshal-app.yaml).

### First workflow

1. Choose a tidal/current or thermal design and enter its site and machine parameters.
2. Inspect the modeled rotor or energy results and geometry in the lab, then review an exported printable model.

Open **Harvest Console** (`/api/ocean-lab/harvest-console`), **Blade Studio** (`/api/ocean-lab/blade-studio`), **Explorer** (`/api/ocean-lab/explorer`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md), [Embodied Swarm](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/embodied.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/ocean-lab/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `person`. The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/ocean-lab/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `ocean_lab_vehicle`, `ocean_lab_vehicle_limit`, `ocean_lab_vehicle_run`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.3.2** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/ocean-lab/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/ocean-lab/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/ocean-lab.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/ocean-lab/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/ocean-lab/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="orbit-experience"></a>

## Orbit

Explore your admitted applications, relationships and recent work in the Orbit map.

Package `orbit-experience`, version **1.1.8**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/orbit-experience/oshal-app.yaml).

### First workflow

1. Open the Orbit workspace view and inspect your admitted applications and relationships.
2. Open an application or recent item from the map; this workspace view is distinct from installing the Orbit computer companion.

Open **Orbit** (`/api/orbit-experience/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Smart Home](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/home.md), [Shopping](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/purchasing.md), [Finance](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/finance.md), [Little Monsters](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/little-monsters.md), [Movies & TV](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/movies.md), [Spotify](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/spotify.md), [Travel](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/travel.md), [AI Office](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/presentations.md), [Calendar Preparation](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/calendar.md), [Intelligent Communication](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/email-summarizer.md), [World Intelligence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/world.md), [Switchboard](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/switchboard.md), [Social](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/social.md), [Calling Assistant](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/calling-assistant.md), [Marketing Engine](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/marketing-engine.md), [Venture Plan](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/venture-plan.md), [Payroll](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/payroll.md), [Payments](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/payments.md), [Identity Hub](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/identity.md), [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md), [Circuit Lab](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/circuit-lab.md), [Create](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/create.md), [Portrait Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/portrait-studio.md), [Video Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/video.md), [LoRA Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/lora.md), [Vids Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/vids.md), [Creative Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/creative-studio.md), [Scan to Print](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scan-to-print.md), [Brand Graphics](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/brand-graphics.md), [Motion Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/motion-studio.md), [Publishing Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/publishing-studio.md), [PDF Workbench](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/pdf-workbench.md), [Scene Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scene-studio.md), [Storage](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/storage.md), [Intelligent Career](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/career-hunter.md), [Dungeon Master](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/dnd.md), [Game Show](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/game-show.md), [Games](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/games.md), `jarvis`, `workflow-studio` |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/orbit-experience/README.md) for feature-specific requirements.

The manifest declares **16–64 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `application-authorization`, `experience`, `experience-roles`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/orbit-experience/authorization.yaml): `member`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `application` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.6** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/orbit-experience/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/orbit-experience/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/orbit-experience.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/orbit-experience/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/orbit-experience/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="payments"></a>

## Payments

Take payments through your own Stripe, Square or PayPal account. Stripe: paste your own Stripe key on the Connections page, then create a Stripe payment page for an amount and a description, see recent payments and refund one; a test key runs in Stripe test mode, a live key is shown as LIVE and every money action asks you to confirm. Square runs a card payment, PayPal sends the customer an invoice.

Package `payments`, version **1.1.5**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payments/oshal-app.yaml).

### First workflow

1. Connect your own supported payment account in Connections.
2. Create a payment page for a small amount and description, then inspect its link and recent-payment record before sharing it.

Open **Payments** (`/api/payments/`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `stripe`, `square`, `paypal` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payments/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `payments`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `api.stripe.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payments/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `oshal_merchant_payments`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payments/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/payments/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/payments.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payments/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payments/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="payroll"></a>

## Payroll

Run payroll for your team, ADP-style, then pay, file and RECONCILE from the same place. Earnings codes with FLSA overtime computed per workweek; typed deductions with garnishment priority; encrypted SSN/EIN; gross-up; void corrections. Produces the NACHA ACH file your own bank executes, printable checks, Form 941/940 and Florida RT-6 worksheets, issuable W-2s and the SSA EFW2 submission, then reads your bank's returns and notifications of change back in so a failed deposit is visible instead of silent. Deterministic: no LLM computes a dollar, and every tax constant cites the primary IRS/SSA document it was verified against. Open Swarm computes and produces; your bank and the agencies execute. It transmits nothing.

Package `payroll`, version **2.4.0**, suite `ai-finance`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payroll/oshal-app.yaml).

### First workflow

1. Enter a small test team's earnings and deductions and calculate a payroll run.
2. Review overtime, gross-to-net totals and reconciliation before a separately approved pay or filing operation.

Open **Payroll** (`/api/payroll/`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payroll/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `test-catalog`, `memory`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 3 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payroll/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `payroll_company`, `payroll_employees`, `payroll_bank_accounts`, `payroll_deduction_elections`, `payroll_runs`, `payroll_run_lines`, `payroll_line_earnings`, `payroll_line_deductions` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **2.3.6** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payroll/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/payroll/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/payroll.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payroll/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/payroll/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="pdf-workbench"></a>

## PDF Workbench

Select and edit actual PDF text, images and shapes in a shared document workspace. Owned source assets, page organization, forms, annotations, history and native PDF exports.

Package `pdf-workbench`, version **0.4.4**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pdf-workbench/oshal-app.yaml).

### First workflow

1. Open a PDF and select an actual text, image or shape object.
2. Edit a property or organize a page, save and inspect the native PDF export and revision history.

Open **PDF workbench** (`/api/pdf-workbench/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pdf-workbench/README.md) for feature-specific requirements.

The manifest declares **32–768 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `application-authorization`, `test-catalog`, `app-dependencies`, `experience-roles`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pdf-workbench/authorization.yaml): `viewer`, `reader`, `creator`, `editor`, `exporter`, `ocr`, `administrator`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `documents` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `public`. The package declares 6 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pdf-workbench/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `pdf_blobs`, `pdf_chunks`, `pdf_sources`, `pdf_documents`, `pdf_revisions`, `pdf_revision_sources`, `pdf_requests`, `pdf_jobs` (see migrations for the rest). It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.2.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pdf-workbench/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/pdf-workbench/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/pdf-workbench.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pdf-workbench/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pdf-workbench/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="phone-control"></a>

## Phone & Device Control

Unified live-image console for computers (pointer in touch or mouse mode, keyboard, special keys, monitors, file transfer, clipboard, lock on end), RDP host setup with a port check, Android phones and Fire TV / Android TV over Wi-Fi, and iPhone AirPlay screen mirroring (UxPlay) with calibrated Bluetooth pointer & keyboard (OSHAL-KB), dedicated Phone/TV and Connection Concierge, screenshots, session recordings, quality presets, chat and whiteboard overlays. On a saved Android or Fire TV it plays a show or film by its name in Prime Video, resuming where the person left off, opens a title's link in its streaming app, and says what the TV is playing. It also says which streaming apps a saved Android or Fire TV has, among Netflix, Prime Video, Disney+, Max, Hulu, YouTube and the oshal TV app, and keeps them in the person's device inventory.

Package `phone-control`, version **1.20.4**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/phone-control/oshal-app.yaml).

### First workflow

1. Select the intended connected computer, Android phone or TV and inspect its live image and connection state.
2. Use a supported control, then verify its visible effect and end the session with the intended lock setting.

Open **Phone & Device Control** (`/api/phone-control/ui`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/phone-control/README.md) for feature-specific requirements.

The manifest declares **48–192 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `storage`, `app-dependencies`, `test-catalog`, `application-authorization`, `experience-roles`, `intent.run`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/phone-control/authorization.yaml): `viewer`, `reader`, `operator`, `editor`, `admin`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `execution` (own), `configuration` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `person`. The package declares 2 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/phone-control/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `phone_control_blobs`, `phone_control_devices`, `phone_control_revisions`, `phone_control_frames`, `phone_control_commands`, `phone_control_audit_log`. It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.2** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/phone-control/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/phone-control/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/phone-control.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/phone-control/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/phone-control/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="portrait-studio"></a>

## Portrait Studio

Turn your own photo of a person or a pet into a portrait worth framing: a professional headshot, a character portrait with the face in a themed costume and scene, or one group scene with every face from a single photo. It keeps your original photos and saved projects, where you can edit each face crop and the generation settings, and hands finished portraits to the image editor.

Package `portrait-studio`, version **1.17.10**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/portrait-studio/oshal-app.yaml).

### First workflow

1. Choose a portrait style and upload a photo you are entitled to use.
2. Review the generated portrait and its face preservation before exporting; group portraits begin with the single group photo.

Open **Portrait Studio** (`/api/portrait-studio/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Create](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/create.md) |
| Optional connectors | `google`, `microsoft` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/portrait-studio/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `media-generation`, `tool-registry`, `test-catalog`, `application-authorization`, `authenticated-artifacts`, `app-dependencies`, `experience-roles`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/portrait-studio/authorization.yaml): `viewer`, `reader`, `creator`, `editor`, `deleter`, `exporter`, `mailer`, `artist`, `manager`, `source-editor`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `portraits` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `public`. The package declares 5 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/portrait-studio/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `ps_portraits`, `portrait_source_projects`, `portrait_source_revisions`, `portrait_source_assets`, `portrait_source_chunks`, `portrait_source_references`, `portrait_source_requests`. It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.16.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/portrait-studio/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/portrait-studio/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/portrait-studio.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/portrait-studio/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/portrait-studio/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="print-ingest"></a>

## Print Ingest

An inbound virtual printer for the swarm: a document printed to the oshal virtual printer, or sent to its inbox, is filed into the swarm's knowledge, never printed on paper. Everything lands in one inbox with a recommended filing — a bot's corpus, the swarm's shared knowledge, or private to you — and nothing is written until you approve it. It cannot print to a home or office printer.

Package `print-ingest`, version **0.5.0**, suite `ai-knowledge`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/print-ingest/oshal-app.yaml).

### First workflow

1. Send a small test document to the virtual printer or its supported inbox.
2. Inspect its Print Inbox entry and proposed filing destination, then review and file it into the intended knowledge collection.

Open **Print Inbox** (`/api/print-ingest/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | `jarvis`, [Intelligent Trades](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/trading.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/print-ingest/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `rag`, `application-authorization`, `experience-roles`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/print-ingest/authorization.yaml): `reader`, `printer`, `publisher`, `administrator`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `app` (own), `intake` (own), `rag.private` (own), `rag.shared` (tenant), `rag.bot` (tenant). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `public`. The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/print-ingest/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `print_intake`, `print_intake_rule`. Declared knowledge collections: `print-drop-*`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.3.8** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/print-ingest/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/print-ingest/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/print-ingest.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/print-ingest/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/print-ingest/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="program-instructions"></a>

## Program Instructions

Writes the instruction text Jarvis reads before it works inside a program on a person's computer, one program version at a time. A background job that an administrator turns on from Jobs; it has no screen and takes no requests from people.

Package `program-instructions`, version **0.1.8**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/program-instructions/oshal-app.yaml).

### First workflow

1. As administrator, inspect the package and whether the server provides application-profiles.write.
2. Enable the named background job in Jobs only when ready, then inspect its recorded claim and write result; it has no application screen or direct user route.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/program-instructions/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`, `intent.run`, `application-profiles.write`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `operator`. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

This package is **absent from the default installer catalog**. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/program-instructions/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/program-instructions/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/program-instructions.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/program-instructions/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/program-instructions/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="publishing-studio"></a>

## Publishing Studio

Original-owned bounded English print and animated layouts, starter templates, linked stories, styles, masters, subject cutouts, comments, social scheduling and native Typst PDF/PNG/MP4 output.

Package `publishing-studio`, version **0.5.7**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/publishing-studio/oshal-app.yaml).

### First workflow

1. Choose a layout template and add a linked story or owned image.
2. Edit styles or masters, inspect the layout and export PDF, PNG or a supported animated result.

Open **Publishing Studio** (`/api/publishing-studio/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Create](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/create.md) |
| Optional connectors | `twitter`, `linkedin` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/publishing-studio/README.md) for feature-specific requirements.

The manifest declares **384–1536 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `application-authorization`, `test-catalog`, `app-dependencies`, `experience-roles`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `api.twitter.com`, `api.linkedin.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/publishing-studio/authorization.yaml): `viewer`, `reader`, `creator`, `editor`, `exporter`, `administrator`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `documents` (own), `assets` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `public`. The package declares 4 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/publishing-studio/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `publishing_documents`, `publishing_revisions`, `publishing_blobs`, `publishing_chunks`, `publishing_assets`, `publishing_references`, `publishing_requests`, `publishing_jobs` (see migrations for the rest). It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.3.7** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/publishing-studio/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/publishing-studio/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/publishing-studio.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/publishing-studio/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/publishing-studio/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="pumpkin"></a>

## Pumpkin

Animated talking jack-o'-lantern Halloween prop - project a glowing procedural pumpkin face into an inflatable, with a lip-syncing mouth. The public browser demo has locally interactive control, projector, voice, saved looks, and same-device remote tabs without server writes or AI spend; signed-in mode adds owner-scoped cross-device pairing and autonomous pumpkin-bot replies.

Package `pumpkin`, version **1.4.3**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pumpkin/oshal-app.yaml).

### First workflow

1. Open the local interactive pumpkin demo and choose a saved look.
2. Try the local voice or projector controls and inspect the visible face and mouth response before configuring external equipment.

Open **Pumpkin** (`/api/pumpkin/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pumpkin/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 3 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pumpkin/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `pumpkin_presets`, `pumpkin_settings`, `pumpkin_responses`, `is`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.3.5** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pumpkin/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/pumpkin/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/pumpkin.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pumpkin/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/pumpkin/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="sat-ops"></a>

## Sat Ops

Satellite fleet plane — a 3D orbit console with fleet attitude telemetry (MEKF health, wheel momentum, ADCS mode), ground tracks and pass windows from SGP4, pairwise conjunction screening, and an approval-gated command console (point / detumble / desat / safe). Sim engines only: the in-process RK4 gyrostat or the NASA 42 referee. Commands cannot leave simulation.

Package `sat-ops`, version **1.2.7**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/sat-ops/oshal-app.yaml).

### First workflow

1. Load the fleet console and inspect orbit tracks, pass windows and attitude telemetry.
2. Review conjunction results or an approval-held command proposal; inspect its recorded disposition rather than assuming execution.

Open **Sat Ops** (`/api/sat/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/sat-ops/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.2.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/sat-ops/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/sat-ops/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/sat-ops.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/sat-ops/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/sat-ops/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="scan-to-print"></a>

## Scan to Print

Scans and 3D-prints objects. 3D printers only; it cannot print paper documents. Photograph an object from its six sides (or film it, or import a LiDAR point cloud), enter one ruler measurement, and get a third-angle engineering drawing with overall dimensions, a watertight STL/OBJ you can rotate in the browser, and a one-click job on your own OctoPrint, Klipper/Moonraker, PrusaLink or Bambu Lab printer (sliced for that printer by a bundled OrcaSlicer engine and sent over your home network). The same printers are a swarm print service any agent or app can call, starting a print on its own only on printers where you turned auto-start on. The geometry is deterministic — silhouettes carve a voxel grid, the grid becomes the mesh and the drawing — and the same occupancy grid accepts depth and LiDAR input, so it is the building block a scanner plugs into.

Package `scan-to-print`, version **0.10.6**, suite `ai-engineering`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scan-to-print/oshal-app.yaml).

### First workflow

1. Capture the object's sides or import a supported scan and enter one ruler measurement.
2. Inspect the engineering drawing and model scale before preparing a 3D-print job; this application does not print paper documents.

Open **Scan to Print** (`/api/scan-to-print/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scan-to-print/README.md) for feature-specific requirements.

The manifest declares **64–3200 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `memory`, `test-catalog`, `app-dependencies`, `application-authorization`, `package-tools`, `experience-roles`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scan-to-print/authorization.yaml): `maker`, `source-editor`, `scanner`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `scan` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `person`. The package declares 6 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scan-to-print/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `scan_print_job`, `scan_print_image`, `scan_print_printer`, `scan_print_submission`, `scan_print_job_editor`, `scan_print_share_link`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.8.7** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scan-to-print/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/scan-to-print/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/scan-to-print.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scan-to-print/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scan-to-print/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="scene-studio"></a>

## Scene Studio

Edit Blender objects, materials and keyframes, and Godot scene-node transforms, within saved native projects.

Package `scene-studio`, version **0.4.5**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scene-studio/oshal-app.yaml).

### First workflow

1. Create or open a saved Blender or Godot project in Scene Studio.
2. Edit an object's material/keyframe or a node transform, then inspect the rebuilt saved project; Orbit control of a separate desktop Blender is a different workflow.

Open **Scene Studio** (`/api/scene-studio/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scene-studio/README.md) for feature-specific requirements.

The manifest declares **600–6400 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`, `application-authorization`, `package-tools`, `experience-roles`, `intent.run`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scene-studio/authorization.yaml): `creator`, `editor`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `scene` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `person`. The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scene-studio/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `scene_project`, `scene_revision`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.3.3** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scene-studio/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/scene-studio/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/scene-studio.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

The saved native project editor and Orbit control of an already-open desktop application have separate capabilities and release evidence. This page does not certify desktop Blender hotkeys or sidecar control.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scene-studio/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/scene-studio/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="purchasing"></a>

## Shopping

Keeps your grocery and shopping list and makes the grocery order from it. Add items by name ("add eggs, bread and bananas to my grocery list"), see what is on the list, tick items off, and say "order the groceries": the order is made from every item still to buy, each with its place at Walmart, where you add it to your Walmart cart and pay there. Nothing is bought or charged here. It also keeps your household's shopping notes and monthly budget, and where the installation runs Walmart's catalog it searches products, compares prices, finds deals and remembers the products you usually buy.

Package `purchasing`, version **1.5.1**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/purchasing/oshal-app.yaml).

### First workflow

1. Add several named items to your shopping list and inspect the saved list.
2. Tick off an item or request a grocery order, reviewing the proposed order and destination before proceeding.

Open **List** (`/api/purchasing/dashboard?view=lists`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | `walmart` |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/purchasing/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 3 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/purchasing/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `shop_tenants`, `shop_lists`, `shop_list_items`, `shop_preferences`, `shop_purchase_history`, `shop_feedback`, `shop_conversations`, `shop_messages` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.3.7** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/purchasing/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/purchasing/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/purchasing.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/purchasing/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/purchasing/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="home"></a>

## Smart Home

Control your smart home by chat. Connect a hub at /utilities (SmartThings or Google Nest); the home-bot reads your real devices + scenes via your connector token, inspects SmartThings appliances and Samsung Family Hub refrigerators (interior camera ViewInside / samsungce.viewInside snapshots, cooler/freezer temperatures, door sensors and live component capabilities), keeps the meals you plan and the items you say you bought beside the refrigerator's weekly check (what is inside the refrigerator is not read yet; your grocery list is kept by Shopping, not here), keeps a persistent Smart Home Operations Guide & Runbook, and turns "turn off the living room lights" into the right commands. Destructive actions (locks, garage, thermostat) are confirmed first. It also gives the weather forecast for any US city, address or ZIP code from the National Weather Service (weather.gov): today, tonight and the coming days. It finds the TVs and streaming sticks on your home network through your own computer (Samsung, Roku, Android, Google and Fire TV) and presses their buttons: wake, turn off, volume, mute, arrows, OK, Home, Back, and opening Open Swarm on the TV. On a Roku or a Samsung TV it also opens an application, lists the applications and says which one is in front (on a Roku a title too, by the application's own id for it). It cannot see a Roku's or a Samsung TV's screen: no screenshot and no on-screen text.

Package `home`, version **1.9.4**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/home/oshal-app.yaml).

### First workflow

1. Connect a supported home hub in Connections and read its actual device list.
2. Inspect a device or scene before requesting a supported change, then verify the device's returned state.

Open **Smart Home** (`/api/home/ui`), **Automations** (`/api/home/ui?view=automations`), **Drone Ops** (`/api/drone/app`), **Sat Ops** (`/api/sat/app`), **Pumpkin** (`/api/pumpkin/app`), **Spaces** (`/api/spaces/app`); see the manifest for all 8 declared destinations. Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Drone Ops](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/drone.md), [Sat Ops](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/sat-ops.md), [Pumpkin](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/pumpkin.md), [Spaces](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/spaces.md), [Camera Ops](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/camera.md), [Phone & Device Control](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/phone-control.md), [Shopping](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/purchasing.md) |
| Optional connectors | `smartthings`, `google-home` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/home/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `nominatim.openstreetmap.org`, `api.weather.gov`, `api.smartthings.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data. It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.2.9** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/home). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/home) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/home.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/home/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/home/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="social"></a>

## Social

Listens to your feeds, surfaces trends, and drafts posts and replies from your input — then publishes to multiple platforms at once (LinkedIn + Facebook + X). AI drafting runs on the comms bot; publishing uses your per-user connector tokens. Human-approved — nothing posts until you click Publish.

Package `social`, version **1.7.4**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/social/oshal-app.yaml).

### First workflow

1. Connect the account on which you intend to work and inspect the Social workspace.
2. Draft a post or reply, review its text and destinations, and inspect the publication result after approving it.

Open **Workspace** (`/api/social/workspace`), **LinkedIn Assistant** (`/api/linkedin-assistant/panel`), **Accounts** (`/utilities`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Intelligent Communication](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/email-summarizer.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `linkedin`, `twitter`, `meta-business`, `facebook`, `google` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/social/README.md) for feature-specific requirements.

The manifest declares **128–512 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `api.twitter.com`, `api.linkedin.com`, `graph.facebook.com`, `hn.algolia.com`, `techcrunch.com`, `feeds.arstechnica.com`, `www.theverge.com`, `simonwillison.net`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/social/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `social_content_focus`, `social_content_settings`, `social_content_articles`, `social_content_drafts`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.5.5** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/social/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/social/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/social.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/social/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/social/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="spaces"></a>

## Spaces

Turn a real space into an explorable 3D scene. Film a walkthrough (or import an iPhone/LiDAR/drone capture), walk the Gaussian splat in a WebGL viewer, get live "walk/pan" guidance while you film, and paint Wi-Fi coverage onto the map. Handheld, imported, or sim-drone capture — one 3D space.

Package `spaces`, version **0.10.1**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/spaces/oshal-app.yaml).

### First workflow

1. Import a supported capture or film a walkthrough with the capture guidance.
2. Inspect the resulting scene in the WebGL viewer and compare its coverage with the original space.

Open **Spaces** (`/api/spaces/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/spaces/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `spatial-mapping`, `app-dependencies`, `test-catalog`, `location`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.10.1** of this package. Its version matches this page, but matching version strings alone are not an acceptance result. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/spaces/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/spaces/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/spaces.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/spaces/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/spaces/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="sports-edge"></a>

## Sports Edge

Follow a team and really know its next game. The odds maker builds a line from the ground up - Elo and schedule-adjusted power ratings from the season tape, a two-sided offence-versus-defence unit matchup, both injury reports weighted by each player's real share of team production, plus rest and travel - and measures it against the book's moneyline and spread. Every call is registered before kickoff and graded on closing-line value, so the model has to beat the market before it is allowed to stake anything. No order path. Fantasy leagues moved to their own app, Fantasy Football, grouped with this one as Intelligent Sports.

Package `sports-edge`, version **0.12.4**, suite `ai-finance`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/sports-edge/oshal-app.yaml).

### First workflow

1. Select a team and inspect its next game's inputs, injuries and matchup.
2. Compare the built line with the displayed market and read its explanation; the analysis is not a placed wager.

Open **Sports Edge** (`/api/sports-edge/`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Fantasy Football](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/fantasy-football.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/sports-edge/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `site.api.espn.com`, `sports.core.api.espn.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 6 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/sports-edge/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `sports_followed_teams`, `sports_ratings_cache`, `sports_previews`, `sports_settings`, `sports_predictions`, `sports_fantasy_leagues`, `sports_fantasy_projections`, `sports_fantasy_calls` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.11.5** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/sports-edge/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/sports-edge/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/sports-edge.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/sports-edge/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/sports-edge/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="spotify"></a>

## Spotify

AI music concierge — search your Spotify, see what's playing and your playlists, get recommendations from your taste, and build playlists on your account. Playback opens in your own Spotify app.

Package `spotify`, version **1.1.9**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/spotify/oshal-app.yaml).

### First workflow

1. Connect your own Spotify account and open Music.
2. Inspect your playlists or ask for a recommendation, then open playback in your Spotify application.

Open **Music** (`/api/spotify/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | `spotify` |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/spotify/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `api.spotify.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/spotify/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `spotify_profile`, `spotify_conversations`, `spotify_messages`, `spotify_feedback`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.5** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/spotify/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/spotify/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/spotify.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/spotify/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/spotify/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="storage"></a>

## Storage

Your storage hub: choose where Open Swarm saves generated code vs files (GitHub / Dropbox / Open Swarm local), upload files to your connected cloud storage (Dropbox, Google Drive, OneDrive, GitHub, or Open Swarm local), and browse your files. Generators (e.g. Presentations) save to the target you set here.

Package `storage`, version **1.4.4**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/storage/oshal-app.yaml).

### First workflow

1. Open Storage Settings and choose the destination for generated files and code.
2. Upload a small file in Files, then verify it at the selected local or connected cloud destination.

Open **Storage Settings** (`/api/storage`), **Files** (`/api/files`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | `dropbox`, `github`, `google-drive`, `microsoft` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/storage/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `storage`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `api.github.com`, `api.dropboxapi.com`, `*.dropboxusercontent.com`, `www.googleapis.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.3.0** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/storage/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/storage/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/storage.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/storage/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/storage/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="studio-experience"></a>

## Studio

Applications, recent work and conversations in your established Studio workspace.

Package `studio-experience`, version **1.1.8**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/studio-experience/oshal-app.yaml).

### First workflow

1. Open Studio and inspect your admitted applications and recent work.
2. Resume one item in its owning application and verify its saved revision.

Open **Studio** (`/api/studio-experience/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Smart Home](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/home.md), [Shopping](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/purchasing.md), [Finance](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/finance.md), [Little Monsters](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/little-monsters.md), [Movies & TV](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/movies.md), [Spotify](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/spotify.md), [Travel](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/travel.md), [AI Office](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/presentations.md), [Calendar Preparation](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/calendar.md), [Intelligent Communication](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/email-summarizer.md), [World Intelligence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/world.md), [Switchboard](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/switchboard.md), [Social](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/social.md), [Calling Assistant](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/calling-assistant.md), [Marketing Engine](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/marketing-engine.md), [Venture Plan](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/venture-plan.md), [Payroll](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/payroll.md), [Payments](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/payments.md), [Identity Hub](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/identity.md), [CAD Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cad-studio.md), [Circuit Lab](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/circuit-lab.md), [Create](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/create.md), [Portrait Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/portrait-studio.md), [Video Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/video.md), [LoRA Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/lora.md), [Vids Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/vids.md), [Creative Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/creative-studio.md), [Scan to Print](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scan-to-print.md), [Brand Graphics](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/brand-graphics.md), [Motion Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/motion-studio.md), [Publishing Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/publishing-studio.md), [PDF Workbench](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/pdf-workbench.md), [Scene Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/scene-studio.md), [Storage](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/storage.md), [Intelligent Career](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/career-hunter.md), [Dungeon Master](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/dnd.md), [Game Show](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/game-show.md), [Games](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/games.md), `jarvis`, `workflow-studio` |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/studio-experience/README.md) for feature-specific requirements.

The manifest declares **16–64 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `application-authorization`, `experience`, `experience-roles`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/studio-experience/authorization.yaml): `member`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `application` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.1.6** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/studio-experience/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/studio-experience/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/studio-experience.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/studio-experience/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/studio-experience/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="switchboard"></a>

## Switchboard

Every line, one board. Switchboard pulls your mail, DMs, texts, calls, and social mentions into a single prioritized stream — the Today board — so you triage your whole day in one place instead of app-hopping. The Streams desk manages your outbound posts CMS-style: drafts move through review, approval, scheduling, and publish with per-channel variants and revision history. Reads run on your own connector tokens; ranking and drafting run on the communications bot with cost captured per user. Nothing is sent or posted without your say-so.

Package `switchboard`, version **0.7.2**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/switchboard/oshal-app.yaml).

### First workflow

1. Connect an intended communication source and open Today.
2. Open a prioritized item in Inbox or Threads, review a reply in Compose and inspect its result before moving on.

Open **Today** (`/api/switchboard/today`), **Inbox** (`/api/switchboard/inbox`), **Threads** (`/api/switchboard/inbox?group=person`), **Calendar** (`/api/switchboard/calendar`), **Compose** (`/api/switchboard/compose`), **Stage** (`/api/switchboard/compose`); see the manifest for all 9 declared destinations. Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | [Intelligent Communication](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/email-summarizer.md) |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Feeds](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/feeds.md) |
| Optional connectors | `google`, `outlook`, `twilio`, `linkedin`, `twitter`, `meta-business`, `facebook`, `slack` |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/switchboard/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `media-generation`, `memory`, `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `gmail.googleapis.com`, `www.googleapis.com`, `graph.microsoft.com`, `slack.com`, `api.twitter.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 3 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/switchboard/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `oshal_switchboard_reply_outbox`, `oshal_switchboard_stream_posts`, `oshal_switchboard_stream_variants`, `oshal_switchboard_stream_revisions`, `plus`, `oshal_switchboard_scheduled_posts`, `oshal_switchboard_workspaces`, `oshal_switchboard_workspace_accounts`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **0.6.5** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/switchboard/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/switchboard/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/switchboard.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/switchboard/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/switchboard/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="system"></a>

## System

One desk for account infrastructure: Identity Hub, Storage, and Cloud accounts — each already its own app, gathered here so you don't have to hunt the full catalog.

Package `system`, version **1.0.2**, suite `ai-productivity`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/system/oshal-app.yaml).

### First workflow

1. Open System and select Identity Hub, Storage or Cloud Accounts.
2. Inspect and configure the chosen service in its own screen rather than treating the collection as a second account store.

Open **Identity Hub** (`/api/identity/`), **Storage** (`/api/storage/assistant/ui`), **Cloud Accounts** (`/utilities`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Identity Hub](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/identity.md), [Storage](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/storage.md), [Cloud](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/cloud.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/system/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

Declared server capabilities: `app-dependencies`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

Manifest scope: `public`. This collection delegates work and records to its member applications; removing the collection does not by itself establish removal of member data. No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.0.1** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

No Test Lab catalog is declared in this snapshot. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/system.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/system/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/system/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="travel"></a>

## Travel

AI travel concierge (ADR-059) — search flights through Duffel, see an honest price read from the swarm's shared price history, watch routes for a fare drop, and book via a deep-link handoff. Hotels and cars are deep-link handoffs (Google Flights, Booking.com, Kayak). Other swarm bots can ask it to plan a trip or check a fare on a traveller's behalf.

Package `travel`, version **1.3.6**, suite `ai-home`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/travel/oshal-app.yaml).

### First workflow

1. Search a specific flight route and dates and inspect the returned fare source.
2. Save a fare watch or follow the booking handoff; complete any booking with the named provider.

Open **Travel** (`/api/travel/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | `duffel` |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/travel/README.md) for feature-specific requirements.

The manifest declares **64–256 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`. A newer capability declaration does not add that capability to an older server image.

Declared network destinations: `api.duffel.com`. Read the manifest and setup notes for the connection attached to each destination.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

The package declares 1 migration file; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/travel/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `travel_observations`, `travel_profile`, `travel_searches`, `travel_watches`, `travel_conversations`, `travel_messages`, `travel_feedback`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.3.0** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/travel/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/travel/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/travel.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/travel/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/travel/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="venture-plan"></a>

## Venture Plan

Turn an idea into the venture document set a real decision needs — bill of materials, landed cost, channel margin, profit, cash and working capital, schedule, org, funding ask. Bots supply assumptions with a source, a band and a confidence; a deterministic engine does every calculation. Every number is either computed and traceable, or visibly a labelled guess you should go replace with a quote.

Package `venture-plan`, version **1.5.7**, suite `ai-finance`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/venture-plan/oshal-app.yaml).

### First workflow

1. Create an idea and inspect the assumptions, sources and base case proposed for it.
2. Review the bill of materials, cost, margin, cash and funding documents together; change an assumption and inspect the resulting document set.

Open **Venture Plan** (`/api/venture/`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/venture-plan/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `deck-generation`, `notifications`, `app-dependencies`, `application-authorization`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/venture-plan/authorization.yaml): `member`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `venture` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

Manifest scope: `person`. The package declares 8 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/venture-plan/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `venture_ventures`, `venture_assumptions`, `venture_scenarios`, `venture_runs`, `venture_vendors`, `venture_bom_lines`, `venture_quotes`, `venture_schedule_tasks` (see migrations for the rest).

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.5.1** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/venture-plan/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/venture-plan/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/venture-plan.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/venture-plan/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/venture-plan/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="video"></a>

## Video Studio

Edit video clips, captions, audio and transforms on a saved timeline; export real video and bring generated clips into the editor.

Package `video`, version **1.14.10**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/video/oshal-app.yaml).

### First workflow

1. Create a timeline with a short owned video clip and audio track.
2. Adjust a clip or caption, save and reopen the timeline, then inspect a rendered export.

Open **Video editor** (`/api/video/editor`), **Video Studio** (`/api/video/ui`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | [Create](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/create.md), [Motion Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/motion-studio.md), [Vids Studio](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/vids.md) |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/video/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `media-generation`, `storage`, `app-dependencies`, `test-catalog`, `authenticated-artifacts`, `application-authorization`, `experience-roles`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/video/authorization.yaml): `viewer`, `reader`, `producer`, `showrunner`, `creator`, `editor`, `exporter`, `admin`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `studio` (own), `editor` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

The package declares 8 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/video/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `video_series`, `video_episodes`, `video_pump_shows`, `video_pump_runs`, `video_edit_projects`, `video_edit_revisions`, `video_edit_assets`, `video_edit_revision_assets` (see migrations for the rest). It also declares lasting file storage.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.12.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/video/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/video/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/video.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/video/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/video/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="vids"></a>

## Vids Studio

Saved editable video briefs with native AI source operations, recorded clip preview and handoff to the Video editor.

Package `vids`, version **1.6.8**, suite `ai-creative`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/vids/oshal-app.yaml).

### First workflow

1. Create and save a video brief, then request a supported source operation.
2. Inspect the recorded clip preview and hand it to the Video editor for timeline work.

Open **Vids Studio** (`/api/vids/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/vids/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `app-dependencies`, `test-catalog`, `package-anonymous-routes`, `package-anonymous-catalog-reads`, `application-authorization`. A newer capability declaration does not add that capability to an older server image.

### Access and data

[Named roles](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/vids/authorization.yaml): `reader`, `source-editor`, `admin`. These roles have different grants; choose the role that permits the intended operation rather than inferring write access from a visible page.

The authorization catalog declares `sources` (own), `legacy` (own). Inspect its permission and binding tables for the exact scope of a read, change, export or execution.

The package declares 6 migration files; review [its manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/vids/oshal-app.yaml) and migration files for saved records. Declared SQL tables include `vids_source_projects`, `vids_source_revisions`, `vids_source_assets`, `vids_source_chunks`, `vids_source_references`, `vids_source_requests`, `vids_jobs`, `vids_artifacts`.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.6.4** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/vids/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/vids/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/vids.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/vids/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/vids/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)

---

<a id="world"></a>

## World Intelligence

Shared world intelligence — multi-source news feeds classified into a bias-aware sentiment graph read through oshal's own observed outlet ratings (each source's lean and reliability against the other sources, with the counts and dates behind it), entity co-mention graph, and historical series. Ask the analyst "what's the press saying about X" and get a structured, bias-contextualized read, not a misleading average.

Package `world`, version **1.4.9**, suite `ai-knowledge`. This page describes the [November 30 catalog snapshot](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/world/oshal-app.yaml).

### First workflow

1. Open World Intelligence and inspect a current event's source coverage.
2. Compare source lean, reliability and linked reports before using the graph's summary in a decision.

Open **World Intelligence** (`/api/world/app`). Paths are relative to your own server and still require its normal access checks.

### Setup and prerequisites

Install through App Loader, review the source and readiness result, and assign access before opening the app.

| Requirement | Declaration at this snapshot |
| --- | --- |
| Required applications | None declared |
| Required connectors | None declared |
| Required tools | None declared |
| Optional applications | None declared |
| Optional connectors | None declared |

An optional connection can be essential to a particular feature even when the package itself installs without it. Configure the connection for the person doing the work; check the [package setup notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/world/README.md) for feature-specific requirements.

The manifest declares **32–128 MiB** of package memory (declared). This is a package estimate, not measured whole-server capacity or engine qualification.

AI use is itemized in the manifest's `rating.features`; connect the provider required by the operation before requesting it.

Declared server capabilities: `test-catalog`, `app-dependencies`, `world-data`. A newer capability declaration does not add that capability to an older server image.

### Access and data

This snapshot has no separate `authorization.yaml` role catalog. Use the roles and admission controls reported by the installed server; this does not imply anonymous access. Member or platform permissions can still apply.

No migrations are declared at this snapshot; that alone does not establish that the app, a member app or its external provider retains no data.

Use the app's supported export/delete controls for your records. Before uninstalling, read App Loader's dependency and data impact. Deactivation, uninstall with retained data, destructive data removal and deleting a connected provider's copy are separate operations. Back up work that matters; do not assume uninstall erases remote records.

### Version and verification boundary

The default installer catalog contains **1.4.6** of this package. This page can therefore describe features unavailable in a default installation. See the [release evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/release-validation-2026-11-30.md) for the exact tested server/catalog combination.

The package declares [tests/test-lab.yaml](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/world/tests/test-lab.yaml). Its scenarios and the [tests directory](https://github.com/emeraldcoastsystemsgroup/oshal-apps/tree/850810a6ea346e57fad8e6b53be8de9c164b53fe/world/tests/) describe test scope; their presence is not a passed run. The [public audit record](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/audits/world.json) must be read for its actual status; publication is not workflow certification. This documentation review did not execute this application's provider, engine or full user workflow.

[Full package notes](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/world/README.md) · [Manifest](https://github.com/emeraldcoastsystemsgroup/oshal-apps/blob/850810a6ea346e57fad8e6b53be8de9c164b53fe/world/oshal-app.yaml) · [Choose and use applications](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md) · [Report a problem](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md)
