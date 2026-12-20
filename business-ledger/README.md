# Business Ledger

Double-entry books for a service business on Open Swarm.

## What it does (1.4.1)

- **One book per company, a ledger per business line.** A book is the legal entity (for example Example Services LLC). Each business line (for example Harborview Handyman and Harborview Cleaning) is a ledger inside it. Every journal line names its business line, and every entry must balance in total **and within each business line**. When one bank movement covers two lines, an entry can ask for balancing lines on the inter-line clearing account (1900).
- **Chart of accounts ready on day one**, with a system role on each account (used by automatic posting, so renaming an account never breaks it) and the IRS Schedule C line it reports on.
- **Automatic entries from service events** through posting rules: deposit paid, invoice issued, invoice paid online or by cash/check, payout to the bank, refund, materials bought. Each event carries an idempotency key, so a retry never posts twice.
- **Monthly periods:** open, soft-locked (staff can't post; the owner and accountant can), closed (nobody can post). Each status change is recorded with its reason.
- **Posted entries never change or vanish.** Migrations enforce both `BEFORE UPDATE` and `BEFORE DELETE` immutability triggers (`001` and `002`) alongside `ENABLE` and `FORCE ROW LEVEL SECURITY` on all eight tables; a correction is always a reversing entry linked to the original.
- **Role-based authorization (`authorization.yaml`):** `administrator`, `bookkeeper`, and read-only `accountant-viewer` roles enforced across entry posting, reversals, period closing, reports, and CSV exports.
- **Reports, General Ledger drill-down, Schedule C tax set-aside, 1099-NEC worksheet, AR aging collections & accountant exports (`1.4.1`):** trial balance, profit and loss, balance sheet (with this year's earnings), IRS Schedule C tax summary with configurable quarterly tax set-aside tracking against account `1010 Tax Reserve Savings` and one-click confirm-gated reserve transfer staging, IRS Form 1099-NEC subcontractor worksheet (`GET /books/:id/reports/1099-nec`) with year-indexed federal thresholds (`$600` 2025 / `$2,000` 2026+), reversal netting, `vendor_ref` tagging in journal entries, and missing-vendor warnings, integer-cents General Ledger account register with interactive UI drill-down, filterable AR aging with overdue summary chips and open-invoice drill-down (`bucket`, `q`, `min_balance_cents`), sales-tax summary, earned-budget stage, bank-to-GL reconciliation import, eight formula-injection-hardened accountant CSV exports (`journal.csv`, `trial-balance.csv`, `pnl.csv`, `balance-sheet.csv`, `schedule-c.csv`, `general-ledger.csv`, `1099-nec.csv`, and `GET`/`HEAD` `ar-aging.csv`), and credential-free `GET`/`HEAD` `ar-aging.json` attachment export (with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, and `X-Export-Truncated` surfaced when bounded). Each report runs for the whole company or one business line.
- **Unified Finance Experience summary & responsive UI (`1.1.1`+):** exposes read-only `/home-summary` tiles, enforces `[hidden]` layout state before setup, and keeps interactive controls at >= 44 px touch targets.
- **Money is whole cents everywhere.** No model does arithmetic; every amount is computed by the package's own code.

## Routes (`/api/business-ledger`, signed-in owner; every write needs `confirm: true`, else 428)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/` | The ledger page (including interactive Account Register drill-down) |
| GET | `/home-summary` | Read-only tile summary for the unified Finance Experience |
| GET / POST | `/books` | List books / create a book with its business lines, chart and rules (safe to repeat) |
| GET | `/books/:id/setup` | Accounts, business lines, posting rules |
| GET / POST | `/books/:id/entries` | Recent entries / post a manual entry |
| POST | `/books/:id/entries/:entryId/reverse` | Post the reversing entry |
| POST | `/books/:id/events` | Post an application event through the posting rules |
| POST | `/books/:id/reconcile/import` | Import bank transactions for bank-to-GL reconciliation |
| GET | `/books/:id/periods` | List monthly period statuses and audit trail |
| POST | `/books/:id/periods/:YYYY-MM` | Set a period open, soft-locked or closed, with a reason |
| GET | `/books/:id/reports/{trial-balance,pnl,balance-sheet,general-ledger,schedule-c,1099-nec,sales-tax,ar-aging,earned-budget}` | Reports (`from`, `to`, `year`, `business_line`, `account_code`, `reserve_bps`, and AR `bucket`/`q`/`min_balance_cents` query parameters) |
| GET / HEAD | `/books/:id/export/{journal,trial-balance,pnl,balance-sheet,schedule-c,general-ledger,1099-nec,ar-aging}.csv`, `/books/:id/export/ar-aging.json` | Accountant CSV statement, register, 1099-NEC, and `GET`/`HEAD` AR aging CSV/JSON attachment exports (formula-injection hardened, credential-free, bound to `ledger.export`) |

## Native kernel notes

- Tables are declared in `migrations/001-business-ledger.sql` and hardened in `migrations/002-business-ledger-immutability-and-rls.sql` (`BEFORE UPDATE` + `BEFORE DELETE` immutability triggers and `ENABLE`/`FORCE ROW LEVEL SECURITY` on all eight tables) in the owner's own scope; two people never see each other's books.
- Balance and period rules run in package code inside one transaction (the kernel's SQL admits no custom trigger logic). The only trigger is the kernel's admitted immutable-row shape on posted entries, lines and the period audit.
- Large reports are aggregated in SQL (per account and business line) to stay inside the kernel's row limits.

## Not yet in 1.4.1

Bills and payables, contacts and items, fixed assets, mileage log, and multi-tenant cross-user delegation for external accountants (the `accountant-viewer` role currently scopes to own books while accountant journal and statement CSV exports serve external review).

## Tests

`node --test business-ledger/tests/*.test.cjs`, registered in `tests/test-lab.yaml`.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

No model in the loop (T0): every feature of this application is deterministic code.
<!-- oshal-rating:end -->
