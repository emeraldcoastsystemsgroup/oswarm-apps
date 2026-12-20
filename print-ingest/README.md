# Print Ingest

0.5.7 extends Print Inbox summary and filing exports with strictly allowlisted query validation, explicit rejection (`400`) of all 6 caller-override headers, NUL/whitespace-safe CSV formula neutralization, `GET`/`HEAD /api/print-ingest/documents/export.json` (schema `oshal.print-ingest.documents.v1`, bound to `app.open` + `intake.read`), `Cache-Control: private, no-store` + `X-Export-Count` + `Content-Length`, and pure-DOM summary chips, `.skip-link`, `Clear filters`, and `Escape`-to-clear keyboard controls.

0.5.6 adds owner-scoped Print Inbox summary and spreadsheet-safe filing audit export: `GET`/`HEAD /api/print-ingest/documents/summary` reports awaiting, filed, partial/failed, rejected, printer-source, total character, and filed copy counts (`state`, `source`, `q` filters, `Cache-Control: no-store`); `GET`/`HEAD /api/print-ingest/documents/export.csv` streams formula-neutralized RFC-4180 CSV attachments (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`), bound alongside `/api/print-ingest/ui/inbox-export.mjs` to existing `app.open` and `intake.read` permissions; and the Print Inbox UI lazily mounts search, source filter, summary readout, and native CSV download links when documents are present without disturbing the phone first-screen budget. Proven by `tests/print-export.test.cjs` and `tests/print-export-browser.test.cjs` (Test Lab case `inbox-export`).

0.3.3 adds the family audience view beside the company one (ADR-164 D6): Jarvis (the Home shell) opens this package's first surface with `?audience=family`, and the shared kit paints the same account-scoped card in the family grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

An inbound virtual printer for the swarm: a document printed to the oshal virtual printer, or sent to its inbox, is filed into the swarm's knowledge, never printed on paper. It cannot print to a home or office printer.

**Printing from your own computer (0.4.0).** With Orbit's *Let people print to this computer* on, computers on
the same private network see a printer named after that computer. Orbit sends each job to the swarm with its own
device credential; the swarm reads the text out of the PDF and keeps it, never the file, for the computer's owner,
at most 50 waiting and each for 7 days. Opening Print Inbox takes them, in your own session only, and each arrives
awaiting approval, marked *Came from a printer* with the computer it was printed to, the sending address, its
pages, size and time.

Everything printed lands in **one inbox**. A `print-queue` ticket proposes where the document should
be filed — a bot's corpus, the swarm's shared knowledge, or private to you — and **nothing is written
to any corpus until a human approves it**. An approved document can be filed to several destinations
at once, on purpose.

Design record: ADR-135.
Specification: print-ingest-spec.

**Status: 0.1.0, installs `inactive`.** A fresh install does nothing until an operator activates it.

---

## Why several copies of one document

Retrieval ranks *within a collection*. A document competes only with what shares its collection, so
the same page ranks high in a focused bot corpus and is buried in a large swarm one — for the
identical query. Filing a copy close to the bot that needs it is the difference between found and
not found.

Three rules keep that from becoming a mess:

1. **Every copy shares one document id** (`print:<sha256>` of the text), so results dedupe by
   document and every copy is reachable from a single value.
2. **The fan-out set is recorded** on the intake row. Core RAG has no per-document delete, so this
   record is the only thing standing between *retractable later* and *permanent by accident*.
3. **Fan-out is never silent.** The form lists every destination a copy will land in; approving one
   is not approving three.

## Shelves: curated documents filed the same way

A shelf is a curated set of documents Print files for a bot through its own intake and approval, so the engine's
knowledge rail holds them like any approved print. `shelves/quant-library/` is the quant library that Intelligent
Trades' trading-concierge reads (binding `quant-library`, tenant scope, audience `intelligent-trades/trading-concierge`).

- `sources.json` names every source; `build_shelf.py <shelf-dir> <cache-dir>` fetches each once, reads its licence on the
  official page at build time, and writes `works.json` (one record per work, licence and where it was read),
  `documents.jsonl` (passages of at most 450 words, each starting with its citation line) and `shelf.json`.
- Full text only under CC BY, CC BY-SA or CC0. NonCommercial or NoDerivatives texts and copyrighted classics are a record
  plus a summary in our own words (`classics.json`), with the link. `shelf-check.cjs` refuses anything else.
- `node scripts/load-shelf.mjs shelves/quant-library <base> <session-token-file>` files it as a publisher (Print's publisher
  role and access to Intelligent Trades), re-runnable: a passage already filed is skipped, never filed twice. Run it as one
  person per installation; another publisher's filing would be a second copy.
- `shelves/eval-hybrid.mjs` grades `questions.json` with the local embedding model, the way recall ranks.

### Publisher account, shelf updates, and undo

`scripts/ops.mjs` and `scripts/undo.py` keep publisher provisioning, incremental shelf updates, and `oshal_compare_exchange`
undo operations under version control while taking receipt, session, and token file paths as arguments:

- **Provision a dedicated shelf publisher once per installation** (`kernel` viewer, `intelligent-trades` viewer, Print `publisher`):
  ```bash
  node print-ingest/scripts/ops.mjs make-person <blue|production> publisher \
    --subject=quant-library-publisher --name="Quant library publisher" \
    --kernel-tier=viewer --trades=viewer \
    --record=<state-dir>/people/publisher.json --token-file=<token-file>
  node print-ingest/scripts/ops.mjs give-role <blue|production> publisher print-ingest publisher \
    --record=<state-dir>/people/publisher.json
  ```
- **Update the shelf incrementally** (unchanged passages report `"already"`; new or edited passages file once):
  ```bash
  node print-ingest/scripts/ops.mjs signin <blue|production> publisher <session-file> \
    --record=<state-dir>/people/publisher.json
  node print-ingest/scripts/load-shelf.mjs print-ingest/shelves/quant-library <base-url> <session-file> --dry-run
  node print-ingest/scripts/load-shelf.mjs print-ingest/shelves/quant-library <base-url> <session-file> \
    --receipt=<shelf-load-receipt.json>
  node print-ingest/scripts/ops.mjs signout <blue|production> <session-file>
  ```
- **Verify recall as the publisher** (temporary `editor` standing for one turn, then restored to `viewer`):
  ```bash
  node print-ingest/scripts/ops.mjs kernel-tier <blue|production> publisher editor --record=<state-dir>/people/publisher.json
  node print-ingest/scripts/ops.mjs signin <blue|production> publisher <session-file> --record=<state-dir>/people/publisher.json
  node print-ingest/scripts/ops.mjs ask <blue|production> <session-file> trading-concierge <answer.json> "Explain the Sharpe ratio and what it leaves out."
  node print-ingest/scripts/ops.mjs kernel-viewer <blue|production> publisher --record=<state-dir>/people/publisher.json
  node print-ingest/scripts/ops.mjs signout <blue|production> <session-file>
  ```
- **Undo (dry run by default; pass `--apply` to execute):**
  ```bash
  python3 print-ingest/scripts/undo.py books --receipt <my-knowledge-books.json> [--apply]
  python3 print-ingest/scripts/undo.py shelf --slot <blue|production> --publisher <principal-uuid> --tenant <tenant-uuid> [--expect <count>] [--apply]
  node print-ingest/scripts/ops.mjs remove-person <blue|production> publisher --record=<state-dir>/people/publisher.json [--apply]
  ```

## What it does not do

- **A bot corpus is routing, not privacy.** Anything filed there is readable by every signed-in
  user, because per-bot chunks carry no access control. The form says so at the point of choice.
  Put anything that must stay private in *Private to me*, where `owner_sub` and RLS enforce it.
- **It never infers ownership.** The printer's `requestingUser` and `clientIp` are whatever the
  printing machine declared; they are recorded for audit and shown as hints, and they never become
  `owner_sub`, a collection name, or a bot id.
- **It does not read images.** Documents arrive as recovered text. A document with no text layer is
  reported, not guessed at.

## Configuration

| Environment variable | Meaning |
|---|---|
| `PRINT_INGEST_BOT_DESTINATIONS` | The bot destinations offered, `;`-separated: `id\|Label\|collection\|topic,topic`. Adding a bot is configuration, never a release. A malformed entry is dropped rather than half-registered. |

Example:

```
PRINT_INGEST_BOT_DESTINATIONS="maintenance|Maintenance bot|agent-knowledge-maintenance|heat exchanger,service interval;finance|Finance bot|agent-knowledge-finance|invoice,accounts payable"
```

The two built-in destinations — *Private to me* (`my-knowledge`, owned) and *Swarm knowledge*
(`swarm-knowledge`, readable by everyone signed in) — are always present. The swarm level is
kernel-reserved, so it is **withheld from a non-admin approver** rather than offered and refused at
write time.

## Association rules

An admin can map a source (client IP, originating computer, printer) to a suggested user and default
destinations, stored in `print_intake_rule`. Rules make the common case one click instead of a
decision made twice a week. Their bounds are enforced, not documented:

- A rule **pre-ticks; it does not approve.**
- **No rule may auto-approve into the swarm-wide level** — that one is world-readable and always
  takes a human.
- A rule **never establishes ownership**; its suggested user is a hint.
- A rule with **no match criteria matches nothing**, because a rule that matched every document is
  never what an admin meant.

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/print-ingest/destinations` | The destinations this caller may file into |
| `POST` | `/api/print-ingest/documents` | Intake: `{ text, sidecar }`. Idempotent on the text's hash |
| `GET` | `/api/print-ingest/documents?state=` | The inbox |
| `POST` | `/api/print-ingest/documents/:id/approve` | `{ destinations: [id], title? }` → fan-out |
| `POST` | `/api/print-ingest/documents/:id/reject` | Discard, and keep the decision |
| `POST` | `/api/print-ingest/printed/collect` | Take the documents printed to your own computers into the inbox, awaiting approval |
| `GET` | `/api/print-ingest/app` | The inbox surface |

Intake takes **text, not the binary**: the printer already recovers a document's text, so the swarm
never parses untrusted binary and the original stays on the machine that produced it.

## The company view (Business shells)

The Business shells (Studio, Orbit, Commons) open the Print Inbox with `?audience=company`. The page then
paints, through the shared audience-view kit (ADR-164 D6), the signed-in account's own inbox: awaiting
approval, failed or partly filed and received in 5 days (the Home summary's counts), fully filed (from the
inbox list), the newest ten documents with where each was proposed or filed, the failed or partly filed ones
with their reasons, and the summary's notes. It reads only `GET /api/print-ingest/documents` and
`GET /api/print-ingest/home-summary`; it never approves, rejects, imports or files, and a signed-out session,
a refusal, a count that could not be checked and a failed read are each named. Without the parameter the full
Print Inbox runs unchanged.

## Intake states

| State | Meaning |
|---|---|
| `awaiting_approval` | In the inbox. Nothing written |
| `ingested` | Every approved copy was written |
| `partially_ingested` | Some copies exist and some do not. Not an error dressed up — a written copy cannot be un-written, and a blind retry would duplicate the ones that succeeded |
| `rejected` | Discarded by a person; the decision is kept |
| `failed` | No copy was written |

## Development

```bash
# Compile src-routes/*.ts -> routes/*.js against a framework checkout
node <oshal>/scripts/oshal-app.js build print-ingest --framework <oshal>

# Validate the manifest
node <oshal>/scripts/oshal-app.js validate print-ingest

# Tests: plain node, zero dependencies, against the COMPILED routes/*.js
node print-ingest/tests/run.js

# Printed documents: the collect route over the real compiled router, and the printed row on the page
node --test print-ingest/tests/printed-collect.test.cjs print-ingest/tests/printed-row.test.cjs

# The company view: static kit contract + behaviour over the real compiled routes (plain node)
node --test print-ingest/tests/audience-view.test.cjs

# The same view in headless Chromium with the real kit (needs a core checkout with playwright)
OSHAL_FRAMEWORK=<oshal> node scripts/audience-views.browser.cjs print-ingest
```

The decision logic lives in two dependency-free modules — `print-classify` (what to recommend and
why) and `print-fanout` (what to write and where it went) — precisely so it can be tested without a
database, a stack or a model. That is where the guards are, because that is where a wrong answer is
permanent.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| print-queue-classify | printed document | T1 | none | template | not yet measured | none recorded |
<!-- oshal-rating:end -->
