# Venture Plan

1.6.1 hardens the **Assumption Ledger** summary and native export pipeline with owner-scoped
`GET`/`HEAD /api/venture/ventures/:id/assumptions/summary` (bound in `authorization.yaml` to
existing `[venture.read]`) and explicit `HEAD` parity (`Content-Length`, `Cache-Control: private, no-store`,
`X-Content-Type-Options: nosniff`, empty body) on `export.csv` and `export.json` (`[venture.export]`,
`59/256` total HTTP bindings), deterministic register sorting (`weakest_first`, `key_asc`, `domain_asc`,
`newest_desc`), leading-whitespace spreadsheet formula neutralization, pure-DOM `#asmSummaryChips`,
`#asmSortFilter`, and `#asmClearBtn` (+ `Escape` search reset), and keyboard accessibility polish
(`.vp-skip-link` to `#vp-main`, `:focus-visible`, `>= 44px` phone controls, `>= 16px` mobile inputs/selects).
Proven by `tests/venture-catalog-bindings.test.js`, `tests/venture-register-export.test.js`, and
`tests/venture-register-export-browser.test.mjs` (`1440×900` & `412×915` Chromium).

1.5.7 adds the **Saved-quote inbox** inside the **Assumptions** tab of `tools/venture.html`, backed by the pure deterministic quote document parser (`src-routes/venture-quote-parser.ts` / `routes/venture-quote-parser.js`) and the owner-scoped `venture_quote_inbox` table (`migrations/006-venture-quote-inbox.sql` + `migrations/native/002-venture-quote-inbox.sql`). Operators attach or paste supplier quotes (`.txt`, `.csv`, `.md`, `.eml`, or selectable-text `.pdf`; image-only PDFs honestly note that no selectable text was found), review the extracted candidate fields (vendor, exact integer micro-currency unit price, currency, MOQ, lead time days, incoterm, quote ref, SHA-256 digest, and plain-English extraction notes) — nothing ever auto-commits — and explicitly **Promote to Quotes** (enforcing the exact foreign-currency `fxAssumptionId` contract and stamping the quote's provenance notes with the source filename and SHA-256) or **Dismiss**. All four routes bind in `authorization.yaml` strictly to existing `[venture.read]` and `[venture.change]` permissions. Proven by `tests/venture-quote-inbox.test.js` and `tests/venture-quote-inbox-browser.test.mjs` (registered in `tests/test-lab.yaml`).

1.5.6 adds the **FX Evidence Console and foreign-currency quote binding** inside the **Assumptions** tab of `tools/venture.html`, backed by the pure decimal-string helper `tools/venture-fx-console.js`. Operators record immutable, sourced exchange-rate snapshots (`POST /api/venture/ventures/:id/fx-assumptions`) using exact string-to-integer nano-unit parsing (`1.085` -> `1085000000`, zero floating-point error), inspect saved snapshots (`GET /api/venture/ventures/:id/fx-assumptions/:fxId`) with safe `http:`/`https:` link handling and zero Edit/Delete actions, and bind foreign-currency supplier quotes (`POST /api/venture/ventures/:id/quotes`) to a recorded FX snapshot with live exact BigInt conversion previews matching `routes/venture-currency.js`. Saved foreign quote rows display both the original supplier currency amount and the converted reporting-currency amount alongside the FX snapshot provenance badge; quotes in a currency lacking a recorded snapshot are refused inline. No route, schema, or `authorization.yaml` changes were needed. Proven by `tests/venture-fx-console.test.js` and `tests/venture-fx-console-browser.test.mjs` (registered in `tests/test-lab.yaml`).

1.5.5 adds **side-by-side scenario compare** across 2 to 10 saved scenarios for a venture. The pure deterministic module (`src-routes/venture-compare.ts` / `routes/venture-compare.js`) runs each selected scenario through `buildVentureModel` with zero model calls and zero floats in financial math, computes exact integer micro-currency and basis-point deltas against a chosen baseline, rolls up publishability and weakest-confidence posture per scenario, and surfaces every differing assumption (value or confidence) and scenario lever. The owner-scoped read-only route `GET /api/venture/ventures/:id/scenarios/compare` is bound in `authorization.yaml` to existing `[app.open, venture.read]` permissions, and the **Compare** tab in `tools/venture.html` renders selection checkboxes, baseline switching, deltas, and differing assumptions via `textContent`. Proven by `tests/venture-compare.test.js` and `tests/venture-compare-browser.test.mjs` (registered in `tests/test-lab.yaml`).

1.5.1 makes the schema setup at api boot safe to run twice at once. Every boot builds the console and the rebaseline-tick routers in one go and each starts the package's whole schema bootstrap; the two ran side by side and PostgreSQL sometimes aborted one with `deadlock detected` (40P01), logged as "venture rebaseline schema bootstrap failed" (the tick router keeps that failure, so an activated scheduled tick would then fail on every run until the package's routes are mounted again). On a first install the same pair failed on duplicate catalog rows (23505). The bootstrap now runs in one transaction behind a package-owned advisory lock (`VENTURE_SCHEMA_LOCK_KEY`), so the second run waits for the first. Proven against a disposable PostgreSQL by `tests/venture-schema-postgres.test.mjs` (Test Lab case `schema-bootstrap-postgres`): 1.5.0 fails it, 1.5.1 passes. No route, migration or authorization change.

1.4.4 adds the family audience view beside the company one (ADR-164 D6): Jarvis (the Home shell) opens this package's first surface with `?audience=family`, and the shared kit paints the same account-scoped card in the family grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

Version 1.1.0 accepts the `research-brief` v1 context through `research-idea` on `venture-home`. A compatible source, such as World Intelligence, may fill the new-venture name and idea fields with a finding, supporting notes and source URL. Receiving context only opens a draft: it does not create a venture or start paid research. The existing **Scope it** button remains the explicit next step. Source text must be reviewed as evidence, not treated as execution authority. File exports continue to use artifact exchange.

**Turn an idea into the document set a real decision needs — and be able to say, of every number in it, exactly where it came from.**

> **Posture: planning instrument.** This application produces estimates, not forecasts. Its default output rests on numbers a language model proposed and labelled as its own guesses. It is designed so that you can see which ones those are and go replace them with quotes. See [What this is not](#what-this-is-not).

An OSHAL app package (ADR-085). Suite `ai-finance` — it serves the person deciding whether to commit capital and place a manufacturing order.

---

## The problem it exists to solve

Ask a language model for a business plan and you get a fluent one, with a bill of materials, a margin, a break-even and a cash curve. Every number in it is invented, and none of them look invented. That is worse than having no plan: it reads as researched, so somebody commits tooling money against it.

Telling the model "don't make things up" is not a control. It is a hope.

## So the system splits at the arithmetic line

**Bots supply assumptions. Code does the calculations.** The split is enforced by mechanism, not by instruction:

| | Bots | Engine |
|---|---|---|
| Produce | a value, a unit, a **band**, a **source**, a **confidence** | every computed figure |
| Never produce | a total, a margin, a break-even, a cash position | an opinion |
| Enforced by | **every source kind a bot can author is capped on the way in** — `model-estimate` at `estimated`, `published-rate` at `benchmarked`. `quoted` and `observed` are reachable only through a recorded vendor quote or an operator's own entry, so relabelling a guess does not launder it | pure modules with no clock, no randomness and no network, covered by hand-derived tests |

Four consequences that make it real rather than decorative:

- **Every figure carries its provenance.** A computed figure names the assumptions it rests on — an aggregate inherits the chains of everything it was built from — and its confidence is the *weakest* confidence anywhere in that chain. A chain is worth its worst link.
- **A figure resting on an unregistered input turns `canPublish` false, and so does one resting on nothing.** An empty provenance chain is unprovenanced, not clean. The document is refused, not footnoted.
- **The two statements have to tie.** Cash at the horizon end must reconcile to net income through the closing working-capital position, term by term. An unnamed difference between profit and cash blocks — because that is the shape of a real cost charged in one statement and not the other.
- **Narration cannot smuggle a number in.** Prose is written as figure tokens (`{{fig:landed.unit-cost}}`), and a token naming a figure the engine did not compute **throws** at render time. A blank in a funding document is indistinguishable from a zero, so it fails loudly instead.

The list of numbers worth buying a quote for is **generated** from the source kind on each record, not asserted by anybody. That is why flagging honestly is in the bots' interest as well as yours.

---

## The method

Work runs in stages, and **each stage may buy only the evidence the next gate needs.** A venture that is going to fail should cost almost nothing to find out.

| Stage | What happens | Gate | The question |
|---|---|---|---|
| **0 Frame** | The idea becomes a scoped venture. No spend. | **G0** | Is this stated as a decision somebody could take? |
| **1 Screen** | Banded estimates only. No supplier is contacted. | **G1** | At the **optimistic** end of every band, does it clear its required landed cost? |
| **2 Source** | Quotes on the top cost lines, a customs classification, a named test lab. | **G2** | Does the critical path carry real quotes rather than estimates? |
| **3 Commit** | Tooling and the purchase order. Real money leaves. | **G3** | Is the model's posture `quoted`, and is the cash trough funded? |
| **4 Launch** | Packaging, channel onboarding, the season. | **G4** | Is the schedule feasible against a date that does not move? |

**G1 kills on the optimistic end deliberately.** If the best corner of every band still cannot clear the required landed cost, no amount of sourcing work rescues it. Stopping at stage 1 for the price of a few model calls is the most valuable thing this application does.

This is a sibling of the platform's engagement method (core `docs/delivery/ENGAGEMENT-METHOD.md`), with one step that method has no need for: **inversion**. An engagement measures what exists; a venture forecasts what does not, so the useful question is not "what is the answer" but "what would each input have to become for the answer to change". The engine answers that by rebuilding the whole model at each end of each researched range — never by rearranging a formula, which would drift the moment somebody adds a fee line.

---

## The bots

Four, and the reason is pipeline shape rather than taxonomy. The dependency graph has a **code phase in the middle of it**:

```
strategist (scope) → bom-analyst → ( market-analyst ∥ ops-analyst )
                   → [ deterministic engine ] → strategist (narrate)
```

| Bot | Contract | Explicitly cannot |
|---|---|---|
| `venture-strategist` | idea → venture spec; frozen model → prose | type a numeral with money, a percentage or a quantity — only `{{fig:…}}` tokens |
| `venture-bom-analyst` | components, price **bands**, supplier terms | emit a total, a per-unit cost, or any price |
| `venture-market-analyst` | demand scenarios, observed shelf prices, channel rate cards, seasonality, returns | name a part or a component cost |
| `venture-ops-analyst` | process, tooling, freight, duty candidates, certification path, schedule, headcount | say a product passes, complies with, or is exempt from any standard |

All four are concierge nodes resolved inline on the api (Form B) — reason-only brains with no shell-out and no store of their own. Cost lands in `chat_tasks` under each `agentId` like any other node, which is what ADR-036 requires and what doing the reasoning in a route would bypass.

Two of them run in parallel; one runs strictly *after* the arithmetic on inputs the others never see; and the operator's real workflow is a per-domain re-run ("a quote came back — redo only the BOM"), which a single monolithic call cannot do without paying for all four. There is **no critic bot**: "which assumption most changes the answer" is a tornado chart, which is arithmetic, and a bot asked to opine there would be guessing at something measurable.

---

## The document set

A worked example ships with the package: the Halloween projection prop — an inflatable pumpkin with a projector inside it throwing a talking, lip-syncing face onto its own skin — taken end to end. Read [`examples/pumpkin/`](examples/pumpkin/README.md).

Regenerate it, and the regeneration audits itself:

```bash
cd venture-plan
node examples/pumpkin/regenerate.js
```

It exits non-zero if any dollar figure in any document did not come out of the engine, if any document references a figure the engine did not compute, or if any competitive absolute appears in the prose.

The corpus covers the decision (`00`), the two documents that make the rest honest (`01` what would have to be true, `02` the assumption register), what exists versus what does not, technical feasibility gates with their worked arithmetic, market and competition, bill of materials, manufacturing, suppliers, logistics and landed cost, compliance, unit economics, channel waterfalls, the profit statement, cash and working capital, sensitivity and risk, org and hiring, timeline and critical path, go-to-market, the funding ask, the fatal-flaw register, the gate memo, and an engine reconciliation against an independent hand-computation.

**The two that get read first are `01` and `02`, and that ordering is on purpose.** What-would-have-to-be-true and the assumption register are produced *before* the narrative, because they are what make the stage's spend decision honest.

---

## Running it

> This section describes the package as the manifest declares it. Whether the HTTP and surface layer is present in *your* checkout is answered by `oshal-app.js validate` — see [Build state](#build-state). The engine, the guards and the worked example below run with plain `node` and no install regardless.

**In the cockpit.** Activate the package; the ribbon gains a *Venture Plan* icon which opens the console at `/api/venture/`. Describe an idea in a sentence, and the strategist scopes it. From there the three analysts author assumptions, the engine computes, and the documents render.

**Editing an assumption costs nothing.** Replace a guess with a real quote and the whole model recomputes in code, synchronously, with **no model call**. That is the load-bearing interaction of the whole product: watching the answer move as you buy evidence must never spend money.

**Foreign supplier quotes bind to immutable FX evidence.** Record the source-to-reporting rate first with `POST /ventures/:id/fx-assumptions`, using integer nano-rate units (`1 EUR = 1.085 USD` is `1085000000`). A quote whose currency differs from the venture currency is refused unless it names that exact `fxAssumptionId`. The quote keeps both the supplier-currency micros and the converted reporting-currency micros; the assumption ledger and BOM receive only the latter, with the FX id in their provenance. Rate rows are append-only and idempotent retries must match every business field. There is no live FX feed: the operator supplies the observed rate and its source.

**Scheduled rebaseline has a first-class kernel activation path.** The manifest registers an hourly deterministic service-route tick, not a bot prompt. Its static exact `execute: true` body only asks the package to evaluate policy: every venture policy still defaults disabled and dry-run, and an enabled paid policy also requires a positive integer micro-USD per-run cap. Preview and either dry-run gate reserve no run and call no bot. A due run refreshes BOM, market, and ops assumptions, then recomputes in code, omitting narration for a maximum of three paid calls. The UTC venture/slot is database-unique, and measured provider cost is persisted after each call. The atomic call that first reports an overshoot cannot be unspent, but no later call begins; missing cost also fails closed. Local tests prove registration, service authentication, route ownership, payload immutability, deactivation, and package policy behavior; live provider, real forced-RLS, and deployed scheduler acceptance remain unclaimed. See the technical specification.

**The tick runs only after a swarm administrator activates it (1.5.0).** Nothing runs by declaration (core ADR-157): the tick skips as *not activated* until a swarm administrator activates `rebaseline-policy-tick` as a system service, which grants the application's service principal exactly `venture.rebaseline` from [the authorization catalog](authorization.yaml). Before 1.5.0 the package had no catalog, and the kernel refuses that activation with `409 authorization_service_catalog_required`. One limit holds today and is proven by `tests/venture-catalog-kernel.core.spec.mjs`: the activated tick runs, opens at most one run per venture and UTC slot, and the cost gate works, but **the analyst calls of a scheduled run do not spend**. Each call is made for the policy owner, and the kernel refuses an owner-pinned bot call under the service principal (`authorization_execution_identity_required`). The run records `capture-failed` and skips the later calls. Making scheduled runs spend needs an operator decision on the service class (core backlog entry *Venture rebaseline scheduler activation*).

**Authorization (1.5.0).** [authorization.yaml](authorization.yaml) binds every route, the four bots and the scheduled tick to named permissions on one `own`-scoped resource, `venture`. One role, `member`, carries the whole app: `app.open` and `venture.read` for every read, `venture.change` for writes that spend nothing (including the free recompute), `venture.execute` for every call that reaches a bot (creating a venture, runs, chat, document regeneration) and for arming paid scheduled runs, and `venture.export` for the four downloads. `venture.rebaseline` belongs to no role. Row ownership is unchanged: every handler still scopes every statement to the caller, with row-level security underneath. Installing 1.5.0 over 1.4.x is a catalog **adoption**, and **Venture Plan is down until an administrator approves it**. Loading the 1.5.0 manifest is refused with `authorization_catalog_migration_required`, and a breaking AUTH-07 review is recorded. On a box that installs by copying the package and restarting the api, that refusal is logged as a failed auto-load. Nothing activates the package: `/api/venture*` is not mounted and the tick is not registered. This lasts until the review is approved and the package is loaded again from disk, for example by the next api restart. The old `@app-admin` assignment is not carried over, so people are granted `member` afterwards.

**As a swarm ticket.** The package registers ticket type `venture-plan` with the strategist as worker, so a re-baseline can arrive as a real ticket on the kernel queue ("the injection-mould quote came back at $14.20 — redo the plan") rather than borrowing another app's type.

**Exports.** `.docx` narrative plan, `.xlsx` financial model, `.pptx` decision deck, and a `.zip` of everything plus the assumption register as CSV — through the `deck-generation` kernel skill. **There is no PDF renderer in either repo**, so PDF is browser print from the print view, and this README says so rather than implying an export that does not exist. An export is refused when no computed model snapshot exists; a plan must never be rendered from unresolved inputs.

---

## Build state

Counts below were produced by running the command in the last column, not typed from memory.

| | Value | Derived by |
|---|---:|---|
| Modules (source) | 42 | `ls src-routes/*.ts \| wc -l` |
| Compiled modules (what the framework loads) | 42 | `ls routes/*.js \| wc -l` |
| Test suites | 35 | `ls tests/*.test.js \| wc -l` |
| Tests, passing | 371 / 371 | `node --test "tests/*.test.js"` |
| Kernel-boundary tests, passing | 12 / 12 | `OSHAL_CORE_ROOT=<core checkout> node --test tests/venture-catalog-kernel.core.spec.mjs` |
| Boot-time schema bootstrap on a disposable PostgreSQL, passing | 3 / 3 (20 installed + 20 first-install boots) | `OSHAL_CORE_ROOT=<core checkout> node --test tests/venture-schema-postgres.test.mjs` (Docker, local `postgres:16-alpine` image) |
| Personas | 4 | `ls personas/*.yaml \| wc -l` |
| Migrations | 6 | `ls migrations/*.sql \| wc -l` |
| Documents in the worked example | 23 | `ls examples/pumpkin/[0-9]*.md \| wc -l` |
| Scenarios in the worked example | 21 | `node examples/pumpkin/regenerate.js` (first line) |
| Channel shapes modelled | 4 | direct, marketplace, big-box, distributor |

```bash
cd venture-plan && node --test "tests/*.test.js"          # the engine and its honesty guards
node scripts/oshal-app.js validate ../oswarm-apps/venture-plan   # from the CORE repo
```

`validate` must pass before the package is admitted to the catalogue. The runtime loads the committed files under `routes/`; every source module under `src-routes/` therefore has a compiled twin, and the parity guard fails when those sets drift. The engine, its suites and the worked example run from plain `node` with no install.

Money is **integer micro-currency** (1e-6 of the venture or quote currency) and contractual rates are **integer basis points**. Not cents: a $0.0034 fastener rounds to $0.00 in cents and the unit cost is silently understated, which compounds up a three-level bill of materials. FX rates are integer nano-units and convert through an identified immutable snapshot using an exact integer intermediate. Rounding is half-up *away from zero* and happens only at declared rate/conversion and presentation boundaries.

## What the guards actually assert

Every guard is written against the **compiled** modules — the same bytes the framework loads — and asserts calls and behaviour, never source text.

- **Hand-derived known values**, written out in comments beside each assertion, with the code made to match them rather than the reverse. BOM roll-up with scrap and price-break selection; the landed stack with the merchandise-processing-fee cap binding; every channel waterfall round-tripping forward↔inverse; break-even agreeing with the monthly profit statement *by construction*; the cash trough summed month by month.
- **Foreign quotes cannot masquerade as reporting-currency money.** Known-value and half-micro vectors exercise exact FX conversion; missing, foreign-owner and wrong-pair FX ids fail before any write; vendor and BOM references are owner-bound even when a UUID is known; concurrent retry keys replay or conflict rather than rebinding; and database triggers enforce the same ownership, conversion and immutability rules.
- **Scheduled spend is default-deny at three boundaries.** No-row policies are disabled and dry-run, owner dry-run cannot dispatch, and the service tick itself requires exact `execute: true`. Tests prove unique UTC run slots, owner-bound progress writes, integer-only settlement, no callback after cap exhaustion/overshoot/capture failure, and no owner subject in service results.
- **No bot-authorable source kind can reach `quoted` or `observed`.** The cap is a table, not a single branch: a `model-estimate` stops at `estimated` and a `published-rate` — a page a model says it read, and never fetched — stops at `benchmarked`. Those two strongest grades are reachable only through a recorded vendor quote or an operator's own entry. The guard proves it by relabelling every money assumption as a published rate with a plausible URL and asserting the document posture stays an estimate.
- **An input with no ledger entry turns `canPublish` false**, and so does a computed figure that names no input at all. An empty provenance chain is unprovenanced, not clean — both classification branches test the reference list, so an empty list used to fall through both and score like a fully-quoted number.
- **A document naming a figure the engine never computed throws** rather than printing a blank.
- **Cash ties to profit through the closing working-capital position**, term by term, and an unexplained residual is a BLOCKING issue. Every buyer-paid leg of the landed stack must also leave the bank — the import cash events are derived from `paidBy`, so a leg cannot enter cost of goods without a matching outflow.
- **The cost of stock that does not sell is charged to the profit statement**, so building more than can be sold cannot raise reported profit. The write-down rate is computed once, in the schedule, and the break-even sell-through inversion reads that same figure rather than deriving its own.
- **The generator has its own suite.** Statutory rate ranges (a fee typed at ten times its published value passes every arithmetic test), the basis-point-versus-fraction formatter split, the not-advice boundary on every rendered document, and the sell-through claim reading the inversion rather than break-even units.
- **The sensitivity sweep genuinely rebuilds** — proven by call count, so a future refactor that substitutes an analytic approximation goes red.
- **Purity asserted as behaviour**: byte-identical output across repeat runs, the input object unmutated afterwards, and every compiled module required in a child process with an empty module path so a stray framework import fails loudly.
- **Boot cannot deadlock its own schema setup.** The disposable-PostgreSQL suite builds both schema-bootstrapping routers as one api boot does, round after round from a fresh schema, and fails on any logged bootstrap error, a scheduled tick that cannot run, or a missing table, forced policy, function or trigger. The bare store suite pins the advisory-lock key the bootstrap hands the kernel.
- **The worked example's own vectors are re-derived** by the dataset suite, so a provenance flag cannot be quietly dropped to make a chart look confident.

Each of these was mutation-proven: the mechanism was broken on purpose, the suite went red, the break was reverted.

---

## What this is not

- **Not a forecast.** It computes what follows from a set of stated inputs. Nothing has been produced or sold and there is no track record, and the application will not imply one.
- **Not sourced, by default.** A first pass rests almost entirely on numbers a model proposed. The assumption register tells you exactly which, and the posture on every document header says so in numbers that change on every regeneration.
- **Not financial, investment, legal, tax or customs advice.** The funding section states a cash requirement computed from the model; how you fund it is an accountant's and a lawyer's question. This boundary is printed in the header of **every generated document**, not only here — a README stays in the repository while the documents travel, and the funding ask and the compliance plan are the two most likely to be forwarded on their own. The regeneration fails a document that loses it.
- **Not a legal or regulatory opinion, and not a compliance claim.** The application **cannot represent a passed test** — a compliance item's status can only be `identified`. Certification scope is a test laboratory's determination and a compliance lawyer's.
- **Not a customs classification.** Where a tariff reading is arguable, both candidate codes are carried with their own duty rates and the model reports both branches. It will not blend them into one landed cost, because a blended rate is the shape of that error that survives review.
- **Not a substitute for a quote.** The point of the assumption register is to be emptied. A plan whose critical path is still `estimated` is a plan for what evidence to buy next, and it should not be shown to a lender or a contract manufacturer as anything else.

A plausible number is the failure mode this application is built around. If it ever prints one you cannot trace, that is a defect — open it with the figure id.

---

## Next increments (not built)

- **Live acceptance for rebaseline scheduling.** The package policy, dry-run service tick, idempotent run, measured-cost gate, first-class kernel service-route schedule and the 1.5.0 catalog are built and locally exercised. The dated live walk is automated (`tests/rebaseline-live-acceptance.mjs`, registered as `rebaseline-live-acceptance`) and has not run; until the service-class decision above is made it fails at the opted-in run's first analyst call, by design of the kernel's owner pin. Real forced-RLS, provider, and deployed scheduler evidence still require an authorized environment; no local test is represented as that live proof.
- **Automated live FX rate ingestion.** The 1.5.6 FX Evidence Console lets operators record immutable, sourced FX snapshots and bind foreign-currency supplier quotes in the cockpit today. Automated ingestion from an external rate feed is not built yet; any future rate feed must save the observed response as a new append-only snapshot rather than mutate prior quotes.
- **Live supplier directory lookups.** Deliberately absent: a directory search that returns plausible-looking suppliers nobody has contacted would re-introduce exactly the confidence this package exists to remove.

## AI Test Lab registration

Version 1.4.1 declares `test-catalog` and [tests/test-lab.yaml](tests/test-lab.yaml). Installation registers every shipped Node test file as its own case (the 20 `tests/*.test.js` suites and the audience-view contract), the framework-coupled kernel suite `kernel-catalog-activation` (it needs the core checkout the runner stages as `fixture:core-checkout`), the dated live walk `rebaseline-live-acceptance` (an external case run by hand after install, never by the sandbox), the boot-time schema bootstrap against a disposable PostgreSQL `schema-bootstrap-postgres` (an external case: it needs Docker and the core checkout, which the sandbox does not provide), plus the existing `package-readiness` smoke case. Registration does not execute these suites.

The local Lab runs the eligible suites in its sealed Node sandbox. They exercise the committed compiled modules with synthetic inputs; route/store suites use explicit router, database, logger, vault or bot stubs, and the kernel suite names its seams in the case. They do not establish real database/RLS, browser, provider, payment or deployment acceptance. The one database exception is `schema-bootstrap-postgres`, run by hand outside the sandbox: it applies the real schema bootstrap to a disposable PostgreSQL and reads back the tables, forced-RLS flags, policies, functions and triggers; it does not exercise row filtering.

Open **AI Test Lab**, choose this application and select **Run**. Each declared suite has a 60-second limit and 256 MiB memory bound. The controller stages only eligible package code and starts a disposable, network-disabled container without host mounts or deployment credentials. Results bind the package version and staged source revision; an unavailable runner stays pending.

- `venture-dataset` waits for `fixture:package-venture-datasets`; its persona or public example/dataset directory is deliberately outside the sealed execution inventory.
- `venture-example-pumpkin` waits for `fixture:package-venture-example`; its persona or public example/dataset directory is deliberately outside the sealed execution inventory.

Existing test commands remain available for a source checkout:

```bash
node --test tests/*.test.js
```

Venture tests never start real paid research or provider work. The example and dataset suites remain registered and pending; excluding runtime data from the sandbox is deliberate. Store stubs verify call contracts, while real forced-RLS and deployed scheduler proof remain separate acceptance work.

### Assumption register triage & native exports (`1.6.0`)

- The **Assumptions** tab includes a live triage toolbar (`#asmSearch`, `#asmConfFilter` with `Needs quote (estimated/guessed)`, `#asmDomainFilter`, `#asmFilterCount`) and direct native attachment downloads (`#asmExportCsv`, `#asmExportJson`) alongside links on the **Documents** tab.
- Authenticated, owner-scoped read-only routes bound to existing `[venture.export]` in `authorization.yaml`:
  - `GET /api/venture/ventures/:id/assumptions/export.csv` (`Content-Disposition: attachment`, RFC 4180 formula-safe CSV)
  - `GET /api/venture/ventures/:id/assumptions/export.json` (`Content-Disposition: attachment`, engine-graded, owner-subject-redacted JSON)
  - Works directly over the live assumption ledger without requiring a prior model snapshot, and fails closed with `400` on unknown/invalid query parameters (`confidence`, `domain`, `q`).

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| venture-scoping | venture scope | T2 | none | template | not yet measured | none recorded |
| assumption-authoring | assumption run | T2 | none | template | not yet measured | none recorded |
| document-narration | plan document | T3 | none | disable | not yet measured | none recorded |
| scheduled-rebaseline | scheduled rebaseline run | T2 | none | disable | not yet measured | none recorded |
| venture-chat | strategist chat turn | T2 | none | disable | not yet measured | none recorded |
| venture-plan-ticket | venture plan ticket | T3 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
