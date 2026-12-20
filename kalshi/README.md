# Kalshi Prediction Markets — OSHAL app package

1.10.9 adds `HEAD /api/kalshi/markets/summary` parity, strictly allowlisted query validation and caller-override header rejection across `/markets/summary`, `/markets/export`, and `/alerts/export`, `Cache-Control: private, no-store` with `X-Export-Count` and `Content-Length`, credential-free schema-versioned JSON projections (`oshal.kalshi.markets.v1`, `oshal.kalshi.alerts.v1`), and pure-DOM Scan summary chips, skip-link, and Clear/Escape filter reset without altering any order execution path.

1.10.8 adds read-only category edge breakdown (`GET /api/kalshi/markets/summary`) and native caller-authenticated CSV/JSON research exports (`GET` and `HEAD /api/kalshi/markets/export`, `GET` and `HEAD /api/kalshi/alerts/export`) with `Cache-Control: no-store`, `Content-Disposition: attachment`, plain-word ratings, and spreadsheet formula-injection neutralization, surfaced on the Scan and Alerts tabs without altering any order execution path.

1.6.3 adds the family audience view beside the company one (ADR-164 D6): Jarvis (the Home shell) opens this package's first surface with `?audience=family`, and the shared kit paints the same account-scoped card in the family grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

`?app=kalshi` — find mispriced event contracts on Kalshi (ADR-094). Every open market is
evaluated like a poker hand: calibrated true probability (learned from Kalshi's own
settled-market tape, beta-shrunk toward price so **no history ⇒ no edge**) versus the ask
plus Kalshi's quadratic taker fee; playable hands are ranked with quarter-Kelly stakes and
explicit risk flags. An empty table means the evaluator folded everything — by design.

Carved out of OSHAL core 2026-07-19 (ADR-085 Wave 3, "skill with a surface").

## The scan is always on, and it is not on the request path (2026-07-30)

Opening this app used to trigger the scan and make you watch it. The api's own log:

```
kalshi scan complete  openPaged=60000  evaluable=6  hands=1  ms=23125
```

23 seconds, because a scan walks 60 pages of 1000 markets at the public tier's ~3 rps — and
the in-process cache died on every api recreate, so the next visitor paid again.

Now a poller owned by this package keeps a snapshot warm:

| | before | now |
|---|---|---|
| when the scan runs | when someone opened the app (2-min cache) | on a configured cadence, default **hourly** |
| what `GET /scan` does | ran the 23s feed walk | reads one row, answers instantly + reports its age |
| where the result lives | process memory (lost on recreate) | `kalshi_scan_snapshots` in Postgres |
| new hands | you had to go look | posted to your **Jarvis** feed (once per hand) |
| where it runs | — | only where this app is installed + ACTIVE |

- **Never blocks.** Before the first snapshot exists, `/scan` returns `awaitingFirstScan: true`
  and the surface says so — an empty table on this surface means "the evaluator folded
  everything", so a not-yet-scanned state must not borrow that wording.
- **"Scan now"** (`POST /scan/run`) asks for an out-of-band walk and returns `202` immediately.
  Single-flighted: the poller tick, the boot catch-up and repeated clicks share one run.
- **Snapshot-clocked, not timer-clocked.** The poller ticks every minute and asks "is the stored
  snapshot older than the cadence?" So a settings change lands within a minute without a restart,
  and a recreate mid-cycle recovers on the next tick instead of skipping the hour.
- **One cycle at a time, deployment-wide.** Per-process single-flight can only see its own process,
  so a cycle also runs under a Postgres advisory lease (`pg_try_advisory_lock`). A second process
  that can't take it serves the existing snapshot instead of walking the same 60 pages; the lease is
  session-scoped, so an api killed mid-cycle releases it automatically. (v1 claimed this property in
  its docs with only the per-process guard behind it — the lease is what makes the claim true.)
- **A toggled-off app goes quiet.** Deactivating the app unmounts the routes but not a timer, so the
  tick checks `swarm_applications.status` first and parks itself (resuming if reactivated). Without
  that, a switched-off app kept scanning and alerting — the runaway ADR-085 P0 describes.
- **A failed cycle backs off** (2^n minutes, capped at 30) instead of retrying a 60-page walk every
  minute against a dead upstream, and `POST /scan/run` is rate-limited (one per 2 min, `429` +
  `Retry-After`) because it is open to any signed-in user and each call spends the deployment's
  share of a ~3 rps public tier.

### What Jarvis gets

Version **1.6.0** registers **Kalshi playable hands** in Jarvis briefing settings. You can
disable delivery or choose its frequency and voice, bubble, or main-screen channel. The
untouched defaults remain enabled, as updates arrive, with voice. Jarvis must be open and
voice requires browser audio permission. Kalshi's existing alert thresholds and `notifyJarvis`
setting still apply; the shared preference controls delivery, not market scanning or orders.

The core checks the existing recipient's exact identity and current application access before
enqueueing and again before showing or announcing a briefing. An ambiguous or unavailable
identity, disabled source, denied access, or disabled preference declines delivery. Kalshi
then leaves that hand's alert ledger marked undelivered and never completes a missing task.
Its existing first-seen deduplication remains in effect; enabling delivery later does not replay
hands already ledgered while delivery was disabled. Optional outward notifications retain
their separate opt-in setting.

This release requires the `jarvis-briefings` and `test-catalog` kernel capabilities. Older cores
reject it during validation. Its [test catalog](tests/test-lab.yaml) registers the existing smoke
and all package suites during activation; local suites remain pending until their runner is
available. Registration alone is not a successful test result.

Run the compiled delivery, scan-rule and trend tests from the store root:

```sh
node --test kalshi/tests/kalshi-briefing-delivery.test.js kalshi/tests/kalshi-scan-config.test.js kalshi/tests/kalshi-trends.test.js
```

The existing Settings/Alerts browser suite uses Node's test runner with Express and Playwright
available via `KALSHI_BROWSER_DEPS` (a checkout containing `node_modules`) and installed Chromium:

```sh
node --test kalshi/tests/kalshi-settings-alerts-browser.test.js
```

These suites use synthetic records and dependency fixtures. They do not connect to Kalshi,
send notifications, or place orders.

New playable hands are written to the user's `jarvis_tasks` feed, which is how background work
reaches Jarvis: he announces it once, and it stays in his OPEN WORK context — so *"what did the
Kalshi scan find?"* is answered from what actually happened rather than a fresh 23-second scan.

Alerts are **first-seen per hand** (`UNIQUE (user_sub, ticker)`): an hourly scan re-finds the same
hand every hour, and re-announcing it is how an always-on feature teaches its owner to ignore it.
They also clear a strength floor, a net-edge floor, and a rolling per-day budget that counts
**announcements, not hands** (each announcement carries a `batch_id`; counting rows made
`alertMaxPerDay: 6` behave like "6 hands/day", i.e. roughly one announcement).

The gate **fails closed**: if the ledger or the budget cannot be read, that user gets no alert this
cycle. Without the dedup set there is no way to tell a new hand from one announced an hour ago, and
guessing means re-announcing everything.

Only users who actually have Kalshi set up are alerted (a saved `kalshi` connection, or saved
settings) — and the copy states the posture: these are **candidates**, stake stays 0% until the
strategy out-scores the market on settled predictions, and **nothing is ever ordered** by the scan.

Outward delivery (email / SMS / Telegram via the notification preference center, topic
`kalshi-edge`) is **off until you turn it on** — an hourly job may not start texting someone
because they once pasted an API key.

### Configuration — the YAML is the source of truth

Every knob is declared in [`oshal-app.yaml`](oshal-app.yaml) under `settings.schema`, and the
package reads its own manifest at activation. Layers, weakest first:

1. in-code defaults (`src-routes/kalshi-scan-config.ts`)
2. **the manifest** — `settings.schema.<key>.default`
3. the deployment row in `kalshi_scan_settings` (`scope_key = '__deployment__'`)
4. the user's row (`scope_key = <sub>`)

`scope:` in the schema decides who may change a key: `deployment` (the cadence — one scan serves
everyone, so it is **operator-only**, a fail-closed 403 otherwise) or `user` (your own alerts).
Values are clamped, never rejected — a bad row degrades the cadence instead of stopping an
always-on scan.

| key | scope | default | what it does |
|---|---|---|---|
| `scanEnabled` | deployment | `true` | master switch for the poller |
| `scanIntervalMinutes` | deployment | `60` | cadence (5 … 1440) |
| `scanOnActivate` | deployment | `true` | one scan ~30s after start, so the first open is warm |
| `scanMaxMarketsPaged` | deployment | `60000` | feed-walk bound (markets paged) |
| `scanMaxMarketsKept` | deployment | `1500` | feed-walk bound (evaluable kept) |
| `staleAfterMinutes` | deployment | `180` | when the served snapshot is labelled STALE |
| `notifyJarvis` | user | `false` | post new hands to your Jarvis feed; off until you switch it on in Settings |
| `notifyOutward` | user | `false` | also send to your notification channel |
| `alertMinEdgeCents` | user | `3` | net-edge floor for an alert |
| `alertMinStrength` | user | `playable` | strength floor (`monster`/`strong`/`playable`) |
| `alertTopN` | user | `5` | hands named in one alert |
| `alertMaxPerDay` | user | `6` | rolling-day alert budget (`0` mutes) |

Change them at runtime on the app's **Settings** tab (`GET`/`PUT /api/kalshi/settings`) — the panel
is rendered *from* the manifest schema, labels and bounds included. Edit the YAML to change what a
fresh install ships with.

**Browser-verified at the package boundary:**
[`tests/kalshi-settings-alerts-browser.test.js`](tests/kalshi-settings-alerts-browser.test.js)
launches real Chromium against an ephemeral local HTTP server that mounts the compiled
`routes/kalshi-routes.js` factory and serves the real `tools/kalshi.html`. A signed, short-lived,
HttpOnly local-session cookie protects the mount. The test drives both tabs, saves and reads the
caller's settings, proves alert isolation across two users, rejects a body-supplied subject,
rejects non-operator deployment writes, and exercises an operator cadence save. Anonymous and
forged sessions receive `401` before the settings store is touched.

The fixture replaces Postgres, the market provider, and the background cron with deterministic
in-memory collaborators because those systems are outside this UI/auth/route contract. It does
**not** claim that a deployed identity provider has been accepted: a production/canary run through
the configured OIDC tenant, recorded against the release commit, remains an external acceptance
step.

**Framework gap (honest):** the store contract documents `settings.schema` as "rendered in a
settings panel", but the kernel does not consume manifest settings yet — nothing in `src/` reads
them. Until it does, this app renders its own panel from its own schema, which is why the schema
carries the `scope` / `min` / `max` / `enum` extensions.

## Browse every market, and ask the quant (1.7.0)

The **Markets** tab lists every open market the last scan walked (not only the playable hands) with
its YES/NO asks, volume, close time and the evaluator's verdict in words. **Why** opens the
walkthrough: price vs calibrated chance, fee, net edge, evidence (settled-market count and
confidence), book, risk flags and sizing, built only from the evaluator's own numbers
(`src-routes/kalshi-market-explainer.ts`, pure). A ticker typed into the search field and Enter (until 1.10.0 a
separate **Look up** field) reads any ticker live from Kalshi and prices it against the shipped calibration table. **Ask the quant** hands that market's question to
the application's own concierge, `kalshi-quant` (`personas/kalshi-quant.yaml`), which reads the
same routes through the `kalshi_market`, `kalshi_markets` and `kalshi_scan` tools and never trades.

| Route | Answers |
| --- | --- |
| `GET /api/kalshi/markets?q=&category=&verdict=all|playable|fold|not-evaluable&sort=verdict|closes|edge|volume&limit=` | the open walked markets with a verdict headline each |
| `GET /api/kalshi/markets/:ticker` | one market with its full walkthrough, from the snapshot else live (404 unknown ticker, 503 no market reader) |

## The Markets tab on a phone (1.10.0)

At 412 px the first market started 51-59% down the screen, under a second title line,
"trading active" beside "paper mode", a chip that wrapped, four rows of controls and a counts paragraph, and each row
showed two unlabelled prices and "monster". The tab is now shaped like the category leaders (Kalshi's app, Polymarket,
Robinhood's prediction markets), measured at 412x915, 390x844, 360x780 and 1440x900:

- **One app bar.** In Today the shell's bar is the app bar: the page adds its own search and help icons to the
  application's part of it, hides the shell's general help link while Kalshi shows (Kalshi's Help ends with "All user
  guides"), and draws the shell's Reload as a small icon on a phone. All of it is a stylesheet scoped to this page's
  own frame plus two buttons in its own bar, so another application gets the shell as it was. Standalone, or under any
  other host, the page draws the same bar itself.
- **One status line:** "Paper trading · Connect your Kalshi account" (the link is the Connections page, `/utilities`);
  a connected account says demo or live and whether real-money orders are on. The exchange is named only when it is
  not plainly open ("Kalshi has paused trading", "Kalshi status unknown"); "trading active" is gone.
- **One line for age:** "Scanned 12 min ago · model from Jul 13, 126 days old", an old scan or model in amber. Scan now
  stays on the Scan tab.
- **Categories as one chip row** that scrolls sideways, beside a **Filter** sheet: Show (All markets, With an edge, No
  edge, No estimate, each with its count) and Sort by (Best rating first, Closing soonest, Biggest edge, Most traded).
  The same `GET /markets` query as before.
- **One card per market:** the question in two lines; **Buy Yes 54¢ · No 47¢** (the two asks, the price to buy one
  contract of each side) with the rating beside them; **Our estimate 68% Yes · +13.8¢ on Yes** (the calibrated chance
  of the side the scan judged, and the edge after the fee); when it closes and how much has traded. A tap on the card
  opens **Why** as a sheet with the walkthrough and Ask the quant; the phone's Back closes it and stays on Kalshi, and
  the floating Jarvis button steps aside while a sheet is open.
- **Plain words,** the same categories underneath: Big edge (the scan's monster), Good edge (strong), Small edge
  (playable), No edge (fold), No estimate (not-evaluable). Help keeps the legend; the Scan and Alerts tabs and the
  alert floor in Settings say the same words.
- **The bottom bar** is five equal tabs with icons, edge to edge (it used to give 72 px to the floating button); the
  page tells the shell the bar's height, so the button rests above it. The Scorecard tab's unexplained dot is gone; on a
  desktop its tab says "1 failing" or "1 proven" in words.
- **The end of the list** sits 144 px up on a phone (104 px on a desktop), so the last card clears the floating Jarvis
  button, whose top edge is 117 px above the bottom on a phone.
- **Desktop** gets the same status line, chips, Filter, an always-open search field and the cards in three columns.

Presentation only: no route, read, order, scan, calibration, schedule, posture, setting or permission changed. Guard:
`tests/kalshi-phone-design-browser.test.js` (Test Lab `phone-design`), with the synthetic markets of
`tests/browser/phone-design-fixture.cjs`; `node tests/browser/phone-design-shots.cjs <dir> <label> [page]` pictures any
version of the page the same way. A read-only check on a running kernel as a test person:
`tests/live/kalshi-phone-live.cjs`.

## Scan now fills the Markets list; the plain words everywhere (1.10.2)

Found on the test slot (2026-11-16): after **Scan now** the Markets tab still said "Nothing has been scanned
yet … press Scan now" under "Scanned just now", and only a reload showed the markets; and Settings, the Jarvis alert and
other text a person reads still said hand, playable, monster and fold.

- **The list follows the scan.** Scan now, and a scan the background job lands (seen at the page's next 30-second read
  of the scan), refresh the Markets list with the person's own search, category and filter. The same scan is never read
  twice (`refreshMarketsFor` in `tools/kalshi.html`).
- **Plain words wherever a person reads them,** from one map (`EDGE_WORDS` / `edgeWord` in
  `src-routes/kalshi-scan-config.ts`): the Jarvis alert ("Kalshi: 2 new markets with an edge", each market as
  "[Big edge] YES …"), the Why walkthrough (its headline leads with the rating in words, the sizing reason and the
  question put to the quant say them), the Home card's note ("rated Big edge"; that route keeps its own copy of the five
  words because it loads nothing but express, `scripts/market-home.test.cjs`, and the guard holds the copy equal), the
  settings labels ("Which edges to
  alert on", "Tell Jarvis when new markets with an edge appear", "Markets named in one alert"), the Jarvis briefing
  ("Kalshi markets with an edge"), the schedule's words, the description and catalog entry, the quant's role, the user
  guide and the page. The quant is told to say the ratings in these words; its tools still return the scan's values.
- **Unchanged:** the rating values (monster, strong, playable, fold, not-evaluable) in every route, the setting keys, the
  briefing id and the routing words; no route, read, order, scan, calibration, schedule, posture or permission.

Guards: `tests/kalshi-scan-refresh-browser.test.js` (Test Lab `scan-refresh-browser`: Chromium with Playwright's clock)
and `tests/kalshi-plain-words.test.js` (Test Lab `plain-words`: every person-facing string in the package, plus the
alert, the walkthrough and the Home note run for every rating). The compiled `routes/*.js` twins were emitted one file
at a time with the framework build's own compiler options (TypeScript's `transpileModule`), which reproduces the
committed output of an unchanged module byte for byte. A read-only check on a running kernel, as a test person:
`tests/live/kalshi-refresh-words-live.cjs` (it lands one scan on that person's own ledger from outside the browser and
waits for the page's next 30-second read to fill the list, then reads every screen for the old words).

**1.10.1:** the company and family summary card (the audience view the Business shells and the Home shell open) says the
same words. It still said "2 playable hands", "Playable hands" and "Top hands", showed each hand's raw rating (monster,
strong, playable) in its table and alerts, and said "folded" for a scan with no edge. It now says "2 markets with an
edge", "With an edge" and "Markets with an edge", a Rating column in Big edge, Good edge, Small edge, No edge or No
estimate from the full page's own table, and "The last scan found no market with an edge". Same reads, same model;
words only. Guard: `tests/audience-view.test.cjs` (Test Lab `audience-view`) and the browser fixture
`tests/audience-view.fixture.cjs`.

## What this package is

- `routes/kalshi-routes.js` (built from `src-routes/kalshi-routes.ts`) — mounted at
  `/api/kalshi` (auth: service-or-oidc; handlers self-gate via `callerSub`):
  - Phase 1: `GET /` (surface), `/scan` (the stored snapshot + freshness), `POST /scan/run`,
    `/scorecard`, `/calibration`, `/status`, `GET`/`PUT /settings`, `GET /alerts`.
  - Phase 2 (ADR-094): `GET /portfolio`, `POST /orders`, `DELETE /orders/:id`,
    `GET /orders/history` — **confirm-gated and fail-closed**: the live gate reads the
    key's DETECTED exchange (never a client flag); live-exchange orders are refused unless
    `KALSHI_LIVE_ENABLED`; every order, rejection, AND refusal is audited to
    `kalshi_orders` with the justifying hand snapshot.
- `routes/kalshi-scan-engine.js` — the scan itself (moved off the request path), the durable
  snapshot, the manifest+DB config resolution, the settings store, the alert ledger.
- `routes/kalshi-scan-cron.js` — the poller and the alert fan-out (Jarvis feed + opt-in outward).
- `routes/kalshi-scan-config.js` — the pure half: config layering/clamping, freshness math, the
  alert gate. No imports, so `tests/` can cover it with plain `node --test`.
- `tools/kalshi.html` — the surface: ranked hands, freshness line ("scanned 12m ago · next in
  48m"), Scan now, Account, Scorecard, **Alerts**, **Settings**.
- `migrations/074-kalshi-orders.sql` + `075-kalshi-forward-test.sql` — package copies of the
  kernel migrations (order audit + the anti-dredging prediction ledger).
- `migrations/076-kalshi-scan-automation.sql` — **owned by this package**: the snapshot, the
  settings overrides, the alert ledger. `kalshi-scan-engine` also self-heals them, so the app
  works whether or not `APP_PACKAGE_MIGRATIONS` is on.

## What stays framework-resident (ADR-093)

The prediction-markets ENGINE (`src/features/prediction-markets` — public client, fee
math, calibration, bet evaluator, RSA-PSS request signing, portfolio, strategy scorecard),
the kalshi connector card + `OSHAL_CRED_KALSHI` broker key, the
`scripts/oshal-kalshi-*.ts` calibration/forward-test CLIs +
`config-seed/kalshi-calibration.json`, and the `tool-kalshi-home` default cockpit tile.
The packaged routes import the engine via `@/` aliases, and reach Jarvis + the notification
preference center through `@/app/routes/jarvis-task-store` and `@/app/routes/notify-routes`.

## Build & test

```bash
# from an OSHAL checkout — compiles src-routes/*.ts -> routes/*.js (@/ imports preserved)
node scripts/oshal-app.js build <this dir> --framework .
node scripts/oshal-app.js validate <this dir>

# all guards (store-ci installs pinned Playwright/Chromium + Express for the browser contract)
cd <this dir> && node --test "tests/*.test.js"

# local alternative: resolve the same dependencies from a sibling oshal checkout (the default),
# or point explicitly at an installed test-dependency root.
KALSHI_BROWSER_DEPS=/path/to/browser-deps node --test "tests/*.test.js"

# the company audience view (ADR-164 D6): the static contract plus behaviour over a stub kit, stub
# fetch and stub DOM (no browser), then the browser fixture over the real page and the real kit
cd <this dir> && node --test tests/audience-view.test.cjs
OSHAL_FRAMEWORK=<oshal checkout> node scripts/audience-views.browser.cjs kalshi   # from the store root
```

## Status

Phase 2 (order placement) is shipped and live-verified against the real exchange, demo-first and
confirm-gated. Phase 1 needs no credentials (public market data), which is why the background scan
can run for the whole deployment.

**Where the calibration table comes from (1.9.0).** The scan prices a market against a table of what a YES price
actually settled at, per category and hours to close. The package rebuilds that table itself: the background-scan job
spends the time each firing has left walking Kalshi's public settled-market tape (the questions the retired study
asked, one at a time, `lib/kalshi-calibration-walk.js`), keeps its place and samples in its own tables, and builds a new
table when the walk ends (`lib/kalshi-calibration-store.js`, `migrations/077-kalshi-calibration.sql`). A rebuild takes
many firings; a table is rebuilt when it is thirty days old. Until the first one finishes, the table the package ships
(built 2026-07-13) is used, and `GET /api/kalshi/calibration` and `/status` say which one is read (`source`:
`rebuilt` or `shipped`). No Kalshi account is needed.

**Where the win/loss record is.** Every hand the scan announces is pre-registered as a prediction
(`kalshi_predictions`, strategy `calibration`) and graded at settlement by this package's own grader
(`routes/kalshi-grade.js`, since 1.8.0): the background scan job grades on the firings where no scan is due, and
opening the Scorecard tab grades what is waiting. It reads Kalshi's public results, so it needs no Kalshi
account. Two places show
it: the **Scorecard** tab (per-strategy Brier vs the market, hit rate, P&L per contract — the staking
gate) and, since 1.1.1, the **Alerts** tab (each announced hand's WIN/LOSS and one-contract P&L, plus a
W-L record line; `GET /api/kalshi/alerts` returns `record`). It is a paper record: an alert never
places an order.

**Trends (1.2.0).** The **Trends** tab is the ledger as a trader watches it: four books (paper/real ×
manual/auto — Real · auto is not built and the tile says so), KPI tiles, a cumulative P&L line per
strategy, and rolling hit-rate vs breakeven small multiples.
`GET /api/kalshi/trends?days=30` serves the series (`src-routes/kalshi-trends.ts`, read-only, no
framework imports). Charts are inline SVG with a legend, crosshair tooltips and a table twin each;
series hues come from a fixed strategy→slot map validated for colour-vision deficiency on the light
and dark surfaces.

**The Paper · auto book is a bankroll (1.6.0).** It used to be a sum of one-contract P&Ls, which is
not the number anyone asks for. Every graded row is now replayed as a **paper** fill of the
quarter-Kelly fraction the ledger already recorded with it (`kalshi_predictions.stake_fraction`),
earning `pnl_per_contract` over what the contract actually cost — the ask **plus** Kalshi's taker fee,
because that is what leaves the bankroll. The tile, the hero KPI and a new **Paper bankroll** curve
all read that number, and all three say *paper*: no order is placed from this book, and a pick
pre-registered at zero stake leaves the curve flat by design (`sized` says how many rows moved money).
The book walks **every strategy together in grading order** and is deliberately not cut by the Trends
window — a bankroll that restarted whenever someone picked "last 30 days" would be a different book
each time it was looked at. The start is deployment config: `KALSHI_PAPER_BANKROLL_START`, default
$1,000. The per-contract P&L line is unchanged and still sits beside it.

**Pops — price since announced (1.6.0).** The **Alerts** tab's *Since announced* column shows, for an
alert whose market has **not** settled, where the price is now against the ask you were quoted, on the
side that was picked: `GET /api/kalshi/alerts/pops` (`src-routes/kalshi-pops.ts`, read-only, no
framework imports — the framework's `getCandles` is injected by the route). It is a separate request
from `/alerts` on purpose: this one talks to Kalshi, and the alert history must render whether or not
the exchange answers. The read is **bounded** (12 markets per request), **spaced** (≥350 ms between
candle reads, the clock held in a per-process cache so two open surfaces queue instead of bursting)
and **cached** (5 minutes) against the shared ~3 rps public tier; a market that rate-limits or has no
tape is counted as unavailable and logged, never thrown, and the surface says how many it left for
the next refresh. A settled alert shows its outcome, not a move.

**The contrarian forward test (1.1.2).** "Bet against ourselves at the extremes" is pre-registered as
the zero-stake strategy `contrarian-extreme`: for every scan hand with our P >= .90 or <= .10, the
opposite side at its own ask (one minus our bid, from the hand's spread), with the claim that the market
is 10 points too generous to our side. Rule in `src-routes/kalshi-scan-config.ts`; rows land in the same
ledger and are graded by the same daily grader, so it shows on the Scorecard tab and stakes nothing until
PROVEN. Its weather twin, `contrarian-weather-disagree`, lives in the core repo's forward script.

**Read `docs/apps/kalshi/strategy-verdict.md` in the core repo before proposing a strategy.** Three
strategy families have been tested and all three were falsified; the honest state is that the
system *correctly folding* is the win. The background scan makes candidates cheap to watch — it
does not make them tradeable, and the evidence gate still forces stake to 0% until a strategy
out-scores the market on settled predictions.

**Company audience view (1.6.2).** The all-inclusive Business shells (Studio, Orbit, Commons) open the
first surface as `/api/kalshi/?audience=company` (ADR-164 D6). The shared kit
(`/shared/ui/js/app-view.js`, loaded right after the theme bootstrap) paints the **saved** state of the
scan: how many markets have an edge, the snapshot's age and freshness, the paper alert record (W–L, hit rate)
and the recorded alerts over five days, then the markets with an edge as the scan ranks them (rating in words, side,
market, ask, net edge, stake, close, flags) and the newest alerts with their delivery and settlement
outcome under the record line. On open it reads only `GET /scan`, `GET /alerts` and
`GET /home-summary` — database reads under the caller's session — never `/status`, `/portfolio` or
`/alerts/pops` (each asks Kalshi live), never `/trends` or `/settings`, never a write. The one action
opens the full page; betting, "Scan now" and settings stay there. Waiting for the first scan, a scan
that is off, a scan that found no market with an edge, a stale or failed snapshot, 401, 403 and failed reads are each named for
what they are. Any other request runs the full page unchanged; its start paths (the loads and pollers,
the account read, the connected-actions mount) are gated on the kit's decision, and a core without the
kit runs it as before.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| quant-walkthrough | question | T2 | hosted | template | not yet measured | none recorded |
<!-- oshal-rating:end -->
