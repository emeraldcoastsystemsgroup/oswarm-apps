# Smart Home (home) — Open Swarm app package

1.9.8: **Inventory summary, runbook Markdown export, and personal note management.** Adds per-person `GET /api/home/export/summary` (honest switch-state, room, and category counts without fabricating unreported states), native `GET`/`HEAD /api/home/export/runbook.md` attachment download (with optional `q` filter, `Cache-Control: private, no-store`, and `X-Content-Type-Options: nosniff`), and `DELETE /api/home/operations-guide/:id` with caller-override rejection and per-person isolation. The Smart Home overview adds a live honest summary strip (`#homeSummaryStrip`) and **Export runbook (.md)** link; **Help and notes** (`#page-help`) renders saved notes without `innerHTML`, adds live search filtering (`#runbookSearch`), and offers in-page two-step note removal (zero `window.confirm`). Guards: `tests/home-summary-runbook-export.test.cjs` and `tests/browser/home-summary-runbook-browser.test.cjs`.

1.9.7: **Category & room filtering and read-only inventory exports.** The Smart Home overview adds category filter chips (`All`, `Kitchen`, `TVs`, `Lights & switches`, `Phones`, `Computers`), a room filter selector when rooms are reported, and native attachment downloads for **Export inventory (.csv)** (`GET /api/home/export/inventory.csv`, formula-safe with optional `room`, `category`, and `q` filters) and **Export diagnostics (.json)** (`GET /api/home/export/diagnostics.json`, strictly per-person and credential-free). Regression coverage at `1440x900` and `412x915`: `tests/home-inventory-filter-export-browser.test.cjs`.

1.9.4: **Roku and Samsung TV card application controls.** A Roku or Samsung TV card on the TVs and streaming page now displays the last-reported application in front (`In front: …`), offers **What's in front** (with a listed-application picker on Samsung TVs, which check one application at a time) and **List apps**, and renders bounded touch-friendly launch buttons for the TV's listed applications (`launch_app`, without sending any `contentId`). Android/Fire TV and Google Cast cards omit these controls. Browser regression coverage at `412 x 915` and `1440 x 900`: `tests/browser/tv-apps-card.test.cjs`. Real Roku and Samsung TV hardware verification and Samsung `metaTag` title-launch templates remain open in `BACKLOG.md`.

1.9.3: **A roomier Smart Home overview.** Device groups use the available workspace width, with readable cards on desktop and phone. Device details open after you select a device, so the initial overview keeps its space for your devices. Existing device controls, reported state and permissions are unchanged. Layout regression coverage: `tests/browser/home-layout.test.cjs`.

1.9.0: **Smart Home keeps no grocery list.** It kept one of its own beside Shopping's and could not order from it, so "add eggs to my grocery list" and "order the groceries" went to two places and nothing was ordered. Shopping keeps a person's one grocery list and makes the order from it. The refrigerator page's **Grocery list** card shows that list, adds to it and ticks an item off through Shopping's own routes in the person's session, and has **Open Shopping**; items a person had put on the refrigerator's own list are moved to Shopping when the page opens (and stay, shown, when Shopping does not answer for that account). `home-fridge-meal-cart` takes no grocery action: it adds a meal, notes an item the person says they already bought, or sets the weekly check; a grocery action from an older caller answers 409 `kept_by_shopping`. The description says the grocery list is kept by Shopping, which is what Jarvis reads to choose an application.

1.6.0 makes the Smart Home screen a home of tiles in groups: **Kitchen and appliances** (the refrigerator), **TVs and streaming**, **Lights, plugs and more** (the switch cards), **Phones and tablets** and **Computers**. The phones, TVs and computers are the person's connected devices, read from the kernel's device list and, when the person can open it, from Phone & Device Control. A tile opens the page for that thing: the refrigerator page (**Look inside**, **Take new photos**, **Check what is inside now**, **Start a grocery list**, this week's shelves, the grocery list and meal ideas) and the TVs page (**Scan for TVs** and each TV's remote); a phone or computer tile opens Phone & Device Control. **‹ Smart Home** or the phone's Back returns to Home. **Connections** and **Help and notes** (what the devices report and notes for Jarvis) are at the foot of Home. No route, tool or schedule changed.

1.5.0 adds the schema-bounded read-only SmartThings `samsungce.viewInside` server operation (`GET /api/home/view-inside`, `GET /api/home/view-inside/image/:fileId`, and the `home-view-inside` tool) so the Smart Home dashboard and Jarvis can read Samsung Family Hub interior refrigerator camera bays (`contents` dictionary or list, `supportedFocusAreas`, and `lastUpdatedTime`) and render per-bay optical previews alongside the composite interior view. It also places `home-device-inspect` and `home-view-inside` within the first 8 declared catalog tools so Jarvis routes SmartThings appliance and refrigerator interior camera requests to Smart Home rather than Camera Ops.

1.2.4 adds the company audience view beside the family one (ADR-164 D6): Studio, Orbit and Commons (the Business shells) open this package's first surface with `?audience=company`, and the shared kit paints the same account-scoped card in the company grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

Control your smart home by chat (ADR-036/038): connect a hub at `/utilities`
(SmartThings = token paste; Google Nest = OAuth), then the home-bot reads your real
devices + scenes via your connector token and turns "turn off the living room
lights" into the right commands. Destructive actions (locks, garage, thermostat)
are confirmed first (the `no-device-write` 428 gate). Timers (clock or
sunrise/sunset) fire through the kernel scheduler's home branch and log
`home-control` tickets as your activity history.

Carved out of OSHAL core 2026-07-19 (ADR-085 Wave 2):

- **In this package:** the app manifest (ticketType `home-control` + the Home
  Control workflow), the `/api/home` routes (dashboard surface, device/scene
  reads over the bot's store, assistant fast loop, deterministic /control +
  /scene/run with the confirm gate, schedule CRUD), the dashboard
  (`tools/home.html`), and a package copy of the home-bot persona for the
  registrar.
- **Stays in the OSHAL kernel:** the home-bot node (container + both registry
  blocks + core persona + `scripts/oshal-smartthings.js` + the smart-home
  toolkit), the shared `home-data` volume (bot :rw / api :ro), the
  `smartthings` + `google-home` platform connectors, and the scheduler's
  `home-control` dispatch branch (`home-schedule-dispatch` — fires with no user
  session, so it lives with the scheduler runtime; the packaged route reaches it
  via `@/app/home-schedule-dispatch`).

## Surfaces

| Tile | URL | What |
|---|---|---|
| Home | `/api/home/ui` | Devices + scenes dashboard with a chat bar |
| Hubs | `/utilities` | Connect/disconnect SmartThings / Nest (kernel-served) |

## Install

```bash
node scripts/oshal-app.js install home
```

No migrations — the per-user store is files on the `home-data` volume; nothing
in Postgres. Uninstall/toggle never touches device data.

## Direct Local Swarm (`swarm-local`) & Operations Runbook (1.3.4)

- **`$0`-API-Cost Local Swarm Discovery & Registration (`swarm-local`):**
  - `GET /api/home/local-discover` and `POST /api/home/local-discover`: lists the local Bluetooth and LAN appliances that this installation's own discovery file (`host-local-discovery.json` in the person's folder) names, ready to register. It scans nothing, and since 1.4.0 it lists no made-up device and never a TV: TVs come from the scan below.
  - `POST /api/home/devices/register`: Registers locally discovered or manually entered LAN/Bluetooth/ADB devices directly into the household device inventory under provider `"swarm-local"`.
- **Direct SmartThings Token Input (`POST /api/home/connect-token`):**
  - Allows operators to paste or rotate a SmartThings Personal Access Token directly from `/api/home/ui`, immediately syncing SmartThings devices, scenes, and Family Hub refrigerator camera/temperature capabilities.
- **Persistent `OSHAL_PACKAGE_DATA_DIR` Device Cache:**
  - Inside the read-only Bubblewrap package mount (`ctx.appPackageDir`), persistent local swarm device registrations and cached hub states are written exclusively under `process.env.OSHAL_PACKAGE_DATA_DIR`.
- **Operations Runbook (`GET/POST /api/home/operations-guide`):**
  - Serves an interactive step-by-step operations and pairing runbook covering SmartThings token setup, Samsung Family Hub refrigerator & view-inside camera inspection, and zero-touch local swarm (`swarm-local`) device enrollment.
- **Weekly Refrigerator Assessment & Meal Builder (`1.3.5`; the grocery cart left in 1.9.0, see the top of this page):**
  - Declares optional `phone-control` dependency (`dependencies.optional.apps`) so enrolled companion phones can capture 3-bay optical Family Hub ViewInside camera snapshots (`GET /api/home/fridge-image`, `POST /api/home/fridge-refresh`).
  - `GET /api/home/fridge-assessment` and `POST /api/home/fridge-assessment`: Compares this week's 3-shelf refrigerator inventory against last week's scan and recent order history, flagging depleted staples, running-low items, and fresh items to eat first.
  - `POST /api/home/fridge-meal-plan`: adds a meal the person describes (`action: "build-meal-list"`), notes an item they say they already bought (`"log-order"`), sets the weekly check (`"set-weekly-schedule"`), or forgets earlier grocery items the page moved to Shopping (`"forget-earlier-list"`). The grocery actions of 1.3.5 (`start-cart`, `add-cart-item`, `toggle-cart-item`, `remove-cart-item`) answer 409 `kept_by_shopping` since 1.9.0.

## TVs and streaming sticks (1.4.0)

The person's own computer finds the TVs and streaming sticks on their home network and presses their buttons. This
package never reaches a network (its sandbox has none) and the server never scans one: everything network-facing is
Phone & Device Control's bridge (1.5.0, `phone-control/bridge/oshal_phone_lan.py`) running on a computer of the
person's, through the kernel's `/api/computers/<id>/run`.

- **On the Smart Home screen**, press the **Find TVs** tile under *TVs and streaming* (or a saved TV's tile): pick one of your computers (an online Linux computer
  with oshal Node signed in and control allowed is chosen first) and press **Scan for TVs**. The page updates the
  bridge on that computer when it is not Phone & Device Control's own, runs the scan and saves what it found. Each TV
  gets a card with **Wake**, **Turn off**, **Vol −/+**, **Mute**, the arrows and **OK**, **Home**, **Back**,
  **Play/Pause**, **Show Open Swarm on this TV** (Samsung: its browser; Android: the oshal TV app when it is installed),
  **Pair** for a Samsung, **Connect** for an Android TV this computer has not used yet, and **Install the TV app**
  (asks once more, then installs the signed oshal TV app on that one Android TV). A Roku cannot open a web page, so
  its card has no Show Open Swarm. Each card says what the computer answered, for example "Press Allow on the TV, then
  Retry." while a Samsung TV asks whether to allow Open Swarm.
- **What the scan does**: reads the computer's neighbor table on its real network interfaces (private addresses only;
  container, VPN and tunnel interfaces are skipped), asks SSDP and avahi who is there, probes the TV ports and reads
  what each device says about itself (Samsung `/api/v2/`, Roku `/query/device-info`, Google Cast, adb state). It never
  connects adb to a new TV, never installs anything, and sends Wake-on-LAN only to saved TVs and only when asked.
- **Samsung pairing**: the TV hands out a token after the person presses Allow; it is kept on that computer only
  (`~/.local/state/oshal-phone-bridge/samsung-tokens.json`, mode 0600) and never sent to the server.
- **Android TVs** found with network debugging on are also added to Phone & Device Control, so its screen and remote
  work there too. A Google TV or Fire TV with debugging off is listed with the steps to turn it on.
- **Routes** (`/api/home/lan/*`, per person in `lan-tvs.json`): `GET /lan/devices`, `POST /lan/discover-plan`,
  `POST /lan/control-plan`, `POST /lan/record`. A plan answers `planned`, never done; a TV's on or off state changes
  only when its own answer says the press worked.
- **Jarvis**: the tools `home-lan-devices`, `home-lan-discover`, `home-lan-control` and `home-lan-record`. Since 1.4.3
  the scan and press tools declare `computerPlan` (program `phone-bridge`, verbs `lan-discover` and `lan-control`), so
  the kernel offers home-bot `computer.run_plan` and gives each fitting plan a planId: home-bot passes that planId, the
  kernel runs exactly the planned command once on the person's own computer, and the computer's answer is recorded
  with `home-lan-record`. It is offered only in the person's own conversation, to a person with Editor on Smart Home
  and a connected computer of theirs with control on (not an Android device); otherwise the plan is said as planned
  and the TV buttons on the Smart Home screen run it.
- **Network TVs saved earlier as local devices** are no longer "switched" by flipping a saved state: `POST /control`
  answers `409 tv_needs_computer` and the device grid points to the TV section instead of showing a switch.
- **Tests**: `tests/home-lan-devices.test.cjs`, `tests/browser/home-tvs.test.cjs` (store-ci job `home`), and the
  bridge's own suite in `phone-control/tests/phone-control-lan.test.mjs`. No test presses a real TV.

### Applications on a Roku or a Samsung TV (1.9.1)

Neither a Roku nor a Samsung TV runs the oshal TV app, so Jarvis reaches them with three more actions of
`home-lan-control`, planned and recorded like every other press (Phone & Device Control's bridge 1.20.0):

| Action | Roku | Samsung TV |
|---|---|---|
| `launch_app` | opens one application by its id (digits) or by its name once its applications were read; a title too, with `contentId` (the application's own id for it, never a web address) and `mediaType` | opens one application by its id (digits or a dotted name) or its name; a title is refused in words |
| `list_apps` | the applications with their ids | the applications with their ids, when the TV lists them; said in words when it does not |
| `active_app` | the application in front, the home screen, a screensaver over it and its player's state | whether the one application named is running and in front |

- **What the record keeps:** the applications a TV listed (`apps`, at most a hundred) and what it last reported in
  front (`front`), per person, shown by `home-lan-devices`. A new scan keeps both.
- **What an answer says:** only what the TV itself reported after the press, for example "Netflix is in front on
  Bedroom Roku." or "Open an application was sent to Bedroom Roku, but Netflix was not in front when the Roku was
  read: its home screen was." A Roku does not say which title is showing, and the answer says so.
- **What neither kind can do:** show its screen. There is no screenshot and no on-screen text of a Roku or a Samsung
  TV, so after an application opens, moving inside it is the arrows and OK, unseen. The tool, the application's
  description and the persona say so. An Android or Fire TV that runs Orbit shows its screen through the person's
  computer tools, not through Smart Home, and refuses these three actions in words.
- **An older bridge** on the computer answers `bad_action`; the recorded answer then says to open Smart Home, TVs
  and streaming sticks, and press **Scan for TVs** once, which updates it.
- **Tests**: `tests/home-lan-direct.test.cjs`, `tests/browser/tv-apps-card.test.cjs`, and the bridge's stand-in suite
  `phone-control/tests/phone-control-front.test.mjs`. Locally tested against stand-ins only: these actions have not
  been run against a real Roku or Samsung TV, and Samsung `metaTag` title launches are not built yet (see BACKLOG).

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **64 / 256 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| home-assistant | home assistant request | T2 | none | disable | not yet measured | none recorded |
| scheduled-home-control | timer firing | T2 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
