# Travel (travel) — OSHAL app package

1.2.4 adds the company audience view beside the family one (ADR-164 D6): Studio, Orbit and Commons (the Business shells) open this package's first surface with `?audience=company`, and the shared kit paints the same account-scoped card in the company grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

1.3.0 brings Duffel flight search back on the native kernel. The package declares `api.duffel.com` as egress
with the `duffel` connector; the kernel adds the installation's Duffel access token
(`OSHAL_CONNECTOR_SECRET_DUFFEL` in `oshald.env`, read at kernel start) as the bearer token, and the package never
holds it. With a `duffel_test_` token the offers are Duffel's simulated sandbox fares: the page and the concierge
call them test fares and they never enter the price history. With no token every search answers the Google Flights
search link. Proven by `tests/travel-duffel-egress.test.js`.

The AI travel concierge (ADR-059). Search flights via Duffel, get an honest "good price / typical / high" read
from the swarm's shared price history, watch a route for a fare drop, and book via a
deep-link handoff — OSHAL never books or takes payment. Hotels and cars are demo +
deep-link handoffs today. The **travel-concierge** bot reasons over real candidates
and the price read; it never invents a flight or a price.

Carved out of OSHAL core 2026-07-19 (ADR-085 Wave 3, "skill with a surface"):

- **In this package:** the app manifest (ticketType `travel` + the concierge
  workflow + the ten route-backed tools), the `/api/travel` routes
  (flights/hotels/cars + watches + profile + concierge chat), the surface
  (`tools/travel-app.html`, served from the package), and package copies of the
  travel-concierge + travel-foundation personas for the registrar.
- **Stays in the OSHAL kernel:** the swarm-shared **price engine + fare-watch cron**
  (`@/app/routes/travel-farewatch`: `ensureTravelSchema` / `routeKeyFor` /
  `recordObservations` / `priceRead` + `startTravelFareWatchCron` —
  `travel_observations` is the swarm-wide price DB other bots read; the packaged
  route imports the engine back via the `@/` alias), `scripts/oshal-duffel.js` +
  the `duffel` connector + token broker, migrations `050-travel-platform.sql` +
  `051-seed-travel-bots.sql` (framework-owned, boot bootstrap), and the
  travel-concierge node (container + both `swarm-bot-registry` blocks).

## Surfaces

| Tile | URL | What |
|---|---|---|
| Travel | `/api/travel/app` | Concierge surface — search, price read, watches, budget summary, CSV/`.ics` export, chat (self-served by this package) |

## Recent trip searches and fare-watch exports (1.3.11 – 1.3.13)

Version `1.3.13` adds strict unknown-query and caller-override header rejection, bearer/Duffel/booking-token scrubbing, owner-scoped structured JSON and Markdown brief exports (`GET`/`HEAD /api/travel/watches/export.json` and `GET`/`HEAD /api/travel/watches/export.md` with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`), clickable trip-type chips (`#watchKindChips`), direct JSON/Brief links, and keyboard `.skip-link`/`:focus-visible` (guard: `tests/travel-watch-brief-browser.test.cjs`).

Saved fare watches surface a DOM-only budget summary strip (`Matching watches`, `Target total`, `Last seen total`, `At/under target`, `Next trip`), trip-type/status/keyword filters, and direct server attachment exports (`GET /api/travel/watches/summary`, `GET /api/travel/watches/export.csv`, and `GET /api/travel/watches/export.ics`), all strictly owner-scoped by `user_sub`. Version `1.3.12` adds owner-scoped recent trip search history (`GET /api/travel/searches`, `GET /api/travel/searches/export.csv`) and a pure-DOM Recent trip searches strip with keyword filtering, native CSV export, and one-tap `Fill form` replay. Guards: `tests/travel-export.test.cjs`, `tests/travel-export-browser.test.cjs`, `tests/travel-searches.test.cjs`, and `tests/travel-searches-browser.test.cjs`.

## The Travel Concierge is the one chat window (1.3.5)

The concierge column (on a phone the sheet behind the Travel concierge button, with its Done) holds the
kernel's one chat window (`travel-concierge`, `/shared/ui/js/jarvis-chat-frame.js`), the same window every
concierge is: its model menu, New conversation, Recent conversations, Files, Tap to talk and Keep trying.
Before each turn it is told what the screen shows (`context.screen_state`): the tab, the trip in the form,
the trip searched and its price read, the options with their ids and prices, the watched routes, and the
installation's fact where it has no Duffel rail. After each answer the watched routes read again, so a watch
the concierge opened shows at once. The page draws no chat of its own and no longer calls
`POST /api/travel/chat`, which stays for its callers (`explain-travel-pick`, `prepare-booking`).

What that route did for the page is the concierge's tools: three new ones, `read-travel-notes`
(`GET /notes`: the traveller's remembered notes and the profile's preferences), `remember-travel-note`
(`POST /notes`: keeps a preference the traveller states, grounded in their own words, once) and
`list-fare-watches` (`GET /watches`), and `create-fare-watch` takes the return date, cabin and the fare the
traveller saw. Watch and Stop watching say what happened in a status line under the results. A plan-trip
hand-off fills the form and puts the brief in the window's message box. Needs a kernel with
`/shared/ui/js/jarvis-chat-frame.js` (00c62f98 or later). Guards: `tests/travel-one-chat-window.test.js`
(Chromium at 1440x900 and 412x915 over the compiled routes and a kernel platform export) and
`tests/travel-tools.test.js`.

## Install

```bash
node scripts/oshal-app.js install travel
```

No package migrations — the shared `travel_*` schema is framework-owned (the store
outlives the surface: the kernel fare-watch cron keeps re-pricing watches and growing
the price DB whether or not this package is installed). Guest tier request is `full`
(the core Tier-A demo posture); until an operator approves it, guests get the D4
read-only default.

Travel 1.2.2 loads the shared theme bootstrap (`/shared/ui/css/surface-themes.css` + `/shared/ui/js/surface-theme.js`) in `tools/travel-app.html` and derives its palette from the framework tokens with the previous colors as fallbacks, so the surface follows the operator's chosen cockpit or experience skin whether embedded or opened standalone. No route, data or permission change.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **64 / 256 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| travel-concierge-chat | concierge chat turn | T2 | none | disable | not yet measured | none recorded |
| travel-ticket | travel request ticket | T4 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
