# payroll — run payroll for your team, ADP-style

2.3.6 adds the family audience view beside the company one (ADR-164 D6): Jarvis (the Home shell) opens this package's first surface with `?audience=family`, and the shared kit paints the same account-scoped card in the family grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

An installable OSHAL app package (ADR-085; design in ADR-123).
One OIDC sub = one company: your roster, pay runs, stubs, and reports are yours alone (owner-scoped
tables, tier-1 RLS applied at table creation, `guestTier: blocked`).

> **Open Swarm computes payroll and produces the artifacts; your bank and the tax agencies execute
> them.** It holds no funds, and it **transmits nothing** — no e-file, no EFTPS, no upload happens
> from here. You get the ACH file, the checks, the 941/940/RT-6 and multi-state quarterly
> (all 50 US states + DC — 51/51 verified 2026 jurisdictions alongside FL RT-6) worksheets, the W-2s
> and the SSA EFW2 submission, and you send them.

## What it does

- **Employees** — salary or hourly, the 2020+ Form W-4 (filing status, Step 2 checkbox, Step 3
  credits, 4a/4b/4c, and the 2026 exemption checkbox), pre-tax elections (401(k) %, Section-125
  health), post-tax (Roth %, flat deductions), work state and allowances, birth date for the 401(k)
  catch-up tier, hire/termination dates, and a tipped-occupation code.
- **Pay runs** — drafts the next period from your pay frequency with a line for every employee
  actually employed during it. Per line: hours, overtime (with an FLSA-qualified flag), bonus (paid
  aggregated or at the supplemental flat rate), cash tips, reimbursement, and salary proration for
  mid-period hires and terminations. Every edit recomputes server-side with year-to-date awareness.
  **Approve** is the money action: explicit confirmation, recorded approver and timestamp, immutable
  afterward.
- **Corrections** — a paid run is never edited. **Void** appends a linked run whose every amount is
  the exact negation of the original, so year-to-date totals, the liability report and the W-2
  preview self-correct while the original stays as history. A void cannot be voided, and a run can
  only be voided once (enforced by a unique index, not just the handler).
- **Mid-year switch** — prior-YTD fields feed the wage-base caps and the 401(k) limit so the rest of
  the year is right. They are deliberately excluded from the W-2 preview; the previous provider
  issues its own W-2.
- **Pay stubs** — printable per employee per run, with year-to-date.
- **Reports** — payroll register, quarterly tax liability (941-style, both FICA halves plus
  FUTA/SUTA/state), a per-employee **W-2 preview** including box 12 codes D / TT / TP and box 14b,
  the **FLSA payroll record** (29 CFR 516.2), and the per-order **Garnishment remittance** schedule
  (`GET /reports/garnishment-remittance`) listing withheld amounts per pay date with payee, case
  number, per-order totals, voided-run filtering, and CSV copy (while voiding a paid run restores
  every deduction election's YTD, lifetime, and arrears balances atomically; see
  [item 7 in the package backlog](BACKLOG.md)).

## The tax engine — deterministic by design

No LLM computes a dollar. `src-routes/payroll-engine.ts` is pure arithmetic over versioned constants
in `src-routes/payroll-tax-tables.ts` and `src-routes/payroll-state-tax.ts`. Integer cents end to end.

**Every federal constant was verified against the retrieved primary document** and cites it inline:
IRS Rev. Proc. 2025-32 §4.01 (all three rate schedules and the standard deductions), the SSA 2026
COLA release ($184,500 wage base), IRS Pub. 15-T (2026) (the withholding method and the supplemental
rates), IRS Notice 2025-67 (the 402(g) limits), and the Florida DOR rate page (SUTA).

The engine implements Pub 15-T's percentage method for automated payroll systems (Worksheet 1A), and
the equivalence is **proven in the test suite rather than asserted**: the engine subtracts the full
standard deduction and applies the Rev. Proc. brackets, while Pub 15-T subtracts Worksheet 1A line 1g
($8,600 / $12,900) and carries the remainder in each schedule's 0% band — the same computation. With
Step 2 checked, line 1g is zero and every threshold and the deduction are exactly halved, which is
the engine's `scale = 0.5`. Both are executable assertions with worked figures.

Also modelled: Social Security to the wage base and Medicare with the additional 0.9% over $200,000
(no employer match on that part); Section-125 reducing FICA wages while elective deferrals do not;
the IRC 402(g) deferral ceiling with SECURE 2.0 catch-up tiers; supplemental wages at 22% with the
mandatory 37% above $1M; and employer FICA/FUTA/SUTA including a configurable FUTA credit reduction.

**A new tax year invalidates the tables.** They are data with citations, not logic.

## State coverage — declared, never implied

| Outcome | States | Behavior |
|---|---|---|
| No wage income tax | AK, FL, NH, NV, SD, TN, TX, WA, WY | Withholds a **known** zero. |
| Verified flat | AZ 2.0% (Form A-4 statutory default); CO 4.40% ($5.5k/$11k std deduction, whole dollar); GA 4.99% ($30k/$15k std deduction, $5,000/dep); IA 3.80% ($13k/$19.5k/$26k deduction, $40/allowance credit); ID 5.3% (over $16.1k/$32.2k, whole dollar); IL 4.95% ($2,925/allowance); IN 2.95% ($1,000/WH-4 ex + mandatory county tax warning); KY 3.5% ($3,360 deduction); LA 3.09% ($12,875/$25,750 std deduction); MI 4.25% ($5,900/exemption); NC 4.09% ($12,750/$19,125 std deduction, $2,500/allowance, whole dollar); PA 3.07%; UT 4.45% (minus $485/$970 phased base credit at 1.3% over $9,348/$18,696) | From the verified 2026 state table. |
| Verified progressive | AL (2%–5%, FIT subtraction, stepped std ded); AR (0%–3.7% + recapture, $29 credit); CA (1.1%–14.63% Method B, $168.30 credit); CT (2.0%–6.99% TPG-211 Tables A–E); DC (4.0%–10.75% FR-230, $4,300/allow); DE (0%–6.60%, $110 credit); HI (1.4%–11.0%, $4,350 lump-sum + $1,144/allow); KS (5.20%/5.58%); MA (5.0%/9.0% Circular M >$1,107,750, $2k FICA cap, $120 HoH credit); MD (2.0%–6.50%, $3,400 ded, $3,200/ex + mandatory county tax warning); ME (5.80%–7.15% + 2% surcharge); MN (5.35%–9.85%); MO (0%–4.70%); MS (0%/4.0%); MT (4.70%/5.65%); ND (0%/1.95%/2.50%); NE (0%–4.60% Circular EN); NJ (1.5%–11.8% NJ-WT A/B); NM (1.5%–5.9% FYI-104); NY (Method II + Method III top flat); OH (1.60%/2.99%/3.40% HB 96); OK (0%–4.5%); OR (4.75%–9.90% 150-206-436, phased $8,750 FIT sub, $263 credit); RI (3.75%–5.99%); SC (0%/3%/6%); VA (2%–5.75%); VT (3.35%–8.75%); WI (3.54%–7.65%); WV (2.11%–4.58% one-/two-earner) | From the verified 2026 schedule. |
| **No verified table** | territories (e.g. PR) or custom codes | Falls back to the operator's rate **and warns**. A zero rate produces a louder warning. |

All **50 US states + DC (`51/51`)** ship verified 2026 state withholding rules (`IN` and `MD` also
emit non-silent warnings for mandatory county taxes when no county code is attached; Puerto Rico
`PR` stays recorded in `KNOWN_UNSUPPORTED` under Title 13 Hacienda). **Reports → State withholding
tables & preview** lists all 51 verified jurisdictions with primary-source citations, CSV copy, and
a read-only `POST /api/payroll/states/preview` estimator. **Reports → Local, SDI & PFML tax tables
& preview** covers **265 primary-source verified 2026 jurisdictions** — all 16 mandatory US state
SDI/TDI/DBL/PFML/LTC programs, **7 complete local-tax states** (all **4/4 active Colorado OPT
cities** + CO FAMLI, **1/1 Delaware** Wilmington, all **92/92 Indiana counties**, all **24/24
Maryland counties + Baltimore City + MD Special Nonresident**, all **24/24 Michigan Uniform City
Income Tax Act cities**, **2/2 Missouri** Kansas City & St. Louis, and **2/2 New York** NYC &
Yonkers), Oregon Statewide Transit Tax (`0.10%`), Portland Metro SHS, Multnomah County PFA, PA Act 7
Local Services Tax (`$52/yr`), plus major AL, OH, PA, and KY municipalities — with complete-state coverage
filter pills, live state/type/text filtering (`GET /api/payroll/local-taxes?state=&category=&q=`), and native
formula-safe CSV downloads (`GET`/`HEAD /api/payroll/local-taxes/csv`). Smaller unlisted
municipalities, reciprocity, and multi-state allocation remain tracked in [the package backlog](BACKLOG.md).

## Tax year 2026 (OBBBA)

The tips and overtime deductions are claimed by the employee on their return; they are **not**
withholding exclusions, so the dollar math deliberately does not change. What 2026 makes mandatory is
reporting: box 12 code **TT** (qualified overtime — the FLSA half-time **premium** only, never the
whole payment) and code **TP** (cash tips), with the occupation code in box 14b. Both are accumulated
per employee per year.

## v2 — what changed, and the honest scorecard

v1.1 was an excellent tax **calculator** with a thin shell. A spec review against
a commercial small-business payroll system put it near **25–30% complete**: the
tax engine scored ~85%, the system around it much lower. v2 attacks the
structural gap that every other one inherited — a paycheck stored as scalar
columns.

**Earnings are ROWS now.** A code carries its own taxability across four
independent axes (FIT / FICA / FUTA / state) plus its FLSA regular-rate
treatment. That makes expressible: PTO and holiday (paid but not hours worked,
so they create no overtime), double time, shift differential, commission,
discretionary vs nondiscretionary bonus, cash tips vs charge tips, severance,
retro, imputed group-term life and personal vehicle use (taxed but never paid),
and accountable-plan reimbursement (paid but never taxed).

**Overtime is computed PER WORKWEEK.** 30 hours one week and 50 the next owes
ten hours of premium, even though the period total is 80 — FLSA overtime may
never be averaged across weeks (29 CFR 778.104). The regular rate is weighted
across multiple rates, and a nondiscretionary bonus lifts it (29 CFR 778.117).

**Deductions are ROWS too** — typed codes with annual caps, arrears when net pay
runs out, and multiple garnishments applied in statutory priority (support, levy,
student loan, creditor) under ONE shared CCPA disposable-earnings ceiling.

**A W-2 can stop being a preview.** Encrypted SSN and EIN (AES-256-GCM through
the framework's vault crypto), addresses, and worker classification. Exactly one
route returns a full SSN, it requires an explicit confirm, and it writes the
audit row before the value leaves. `GET /reports/w2-readiness/:id` computes
whether a real W-2 can be issued and names what is still missing.

**Also new:** gross-up (net-to-gross by bisection, correct across the Social
Security wage base and the additional-Medicare threshold where a flat-rate
shortcut silently breaks), off-cycle and final run kinds, payment records with
direct-deposit splits and check-number uniqueness, an append-only change audit
log, and the GL journal + federal deposit schedule (monthly vs semiweekly, with
the $100,000 next-business-day rule).

### Still NOT built — deliberately

**Nothing transmits.** There is no e-file and no EFTPS enrolment, so every artifact is something you
send. Verified state tables cover **four states plus the nine with no wage income tax**; every other
state falls back to an operator-entered rate *with a warning*. No local or city taxes, no state
disability/paid-leave contributions, no employee self-service, no 1099 contractor path, no PTO
accrual engine, and no segregation of duties (one login is still the whole company).
[BACKLOG.md](BACKLOG.md) records each with a done-when.

## Backlog

[BACKLOG.md](BACKLOG.md) is the canonical queue of deferred work for this package, and the only
one — the core repository keeps no payroll queue, only the shared framework dependencies the app
installs against. Sixteen numbered items, each with a status, the reason it was deferred, and a
done-when. **The numbers are permanent:**
ADR-123
cites them by number, so a finished item keeps its place with what it shipped rather than being
deleted. Anything commissioned from that queue ships with a primary-source citation wherever the
answer is legally material, a focused calculation or isolation guard, and clean-tenant output
evidence.

## Try it

Install the package, open the cockpit with `?app=payroll`, set your company in **Settings**, add an
employee in **Employees**, then **Run payroll → New pay run → Approve**. Warnings appear above the
register and are meant to be read before approving.

## Tests

`payroll/tests/` runs dependency-free `node --test` suites against the **compiled** `routes/*.js` —
the same bytes the framework mounts. Coverage includes the two Pub 15-T equivalence proofs, the
Missouri DOR's own worked example, wage-base and additional-Medicare crossings, the 402(g) cap, the
supplemental thresholds, the gross↔net identity under both bonus methods, hostile-input hardening,
both confirm gates with the database provably untouched, void-run negation of every signed column,
and a sweep proving no payroll query reaches the database without a tenant predicate. Wired as the
`payroll` store-ci job.

One suite there is not about arithmetic: `payroll-backlog-queue.test.mjs` reads the shipped
README and [BACKLOG.md](BACKLOG.md) off disk and fails if the queue loses an item number ADR-123
cites, if an unfinished item has no done-when, if a handed-over subject disappears, or if any
paragraph here mentions the queue without linking to it.

## v2.1 — pay and file

The direction here is deliberate: **Open Swarm computes payroll and produces the artifacts; your bank and
EFTPS execute them.** No money moves through Open Swarm, no third-party payroll provider runs your
payroll, and there is nothing to sign up for. The alternative — delegating to an embedded provider —
would mean *their* engine computes withholding and this one becomes decorative.

- **NACHA ACH file.** `Pay & file → Download .ach` builds the fixed-width PPD credit file your own
  bank ingests. Every record is exactly 94 characters, the file is blocked to a multiple of 10, and
  the entry hash and control totals reconcile — a bank rejects the whole file on any one of those, so
  they are what the guards assert rather than a sample output. A **prenote** mode emits zero-dollar
  entries when the bank wants accounts validated first. Generating the file is confirm-gated and
  audited, because it is the artifact that moves money even though we do not send it.
- **Form 941.** The quarterly worksheet with real line numbers — 5a is Social Security *wages* at the
  combined 12.4%, 5c Medicare at 2.9%, 5d the additional 0.9% with no employer share. It also
  **reconciles** line 5e against the FICA actually withheld and says so when they disagree, because a
  gap there means a wage base or threshold was applied inconsistently.
- **Form 940.** Annual FUTA, with the $7,000 base applied **per employee** — the company-wide
  shortcut understates the exclusion badly for anyone earning above it.
- **W-2.** A real document now, not a preview, once the SSN, EIN and addresses are on file.
  Producing one is confirm-gated and audited because it decrypts both identifiers; when identity is
  incomplete it returns `issuable: false` and names exactly what is missing.

## v2.2 — settlement: did everyone actually get paid?

Approving a run says who *should* be paid. v2.2 answers who **was**.

- **ACH returns and notifications of change.** Paste the file your bank hands back and every payment
  moves: a **return** (R02 account closed, R03 no account) marks that person unpaid and says what to
  do next; a **notification of change** does the opposite — the money arrived, and the bank is
  correcting the details for next time. Before this, a payment sat at `pending` forever and a failed
  deposit was indistinguishable from a successful one. Generating an ACH file now also **records the
  trace numbers**, which is the only handle a return gives back; without them nothing can be matched.
  Applying an NOC to an employee's account is confirm-gated and re-checks the ABA check digit.
- **Two banking calendars, because they disagree.** The Federal Reserve decides whether payroll
  funds; the IRS decides when a deposit is due. A holiday falling on a Saturday costs the Fed
  nothing — Reserve Banks stay open the preceding Friday — while the IRS observes it on that Friday.
  DC Emancipation Day moves the deposit deadline with the banks fully open. Friday 2026-07-03 is
  both: money moves, deadline shifts. Pay dates are checked against the first calendar and deposit
  due dates against the second, including Pub 15's extra-day-per-legal-holiday allowance that a
  plain next-business-day roll gets wrong.
- **Florida RT-6.** The first state return, built from the same ledger and reconciled against the
  reemployment tax actually accrued. The $7,000 base is applied **per employee per calendar year**
  with the quarterly year-to-date carry — the same trap as FUTA. It does not generate the payment
  coupon's OCR scanline: no published document describes that string, and a wrong one misroutes a
  payment.
- **SSA EFW2.** The electronic W-2 submission, with its RT totals read back **out of the finished
  file** rather than compared to the builder's own arithmetic. The layout is versioned per tax year
  and an **unverified year is refused by name** — tax year 2026 adds Box 12 codes TT and TP, which
  have no field in the verified 2025 layout, and guessing their positions yields a file the SSA
  rejects or silently truncates.
- **Checks** get numbers from a sequence that cannot reissue one, an amount in words, and the
  six-month staleness legend from UCC § 4-404's actual text. **No MICR line is generated** — see
  below.

### Why there is no MICR line

The standard that governs the MICR band (ANSI X9.100-160-1) is paywalled, and every obtainable
vendor document contradicts the others: 62 versus 65 character positions, the EPC field at 44 versus
44–45, the auxiliary on-us field starting at 44 versus 45, and one manual describing the on-us field
as "positions 13-32" and "nineteen spaces" in consecutive sentences. A MICR line one position out is
rejected by the bank's reader-sorter or posted to the wrong account, and the band needs magnetic
toner no software can supply. Checks therefore print onto your bank's pre-encoded stock. This is the
same rule the state tax tables follow: **a wrong table is worse than an absent one, because the
operator cannot tell it is wrong.**

## v2.4 — tables with their years, and the backlog entries they closed

Each paragraph below is one entry of [BACKLOG.md](BACKLOG.md); the entry itself says what is still
open. Every value named here was read from the primary document cited beside it in the code.

- **Bank-holiday calendars ([backlog item 14](BACKLOG.md)).** Both calendars are now transcribed tables that say
  which years they hold. The Federal Reserve calendar is the Board's *K.8 — Holidays Observed by the
  Federal Reserve System 2026-2030* (last update July 8, 2026), row for row with its Saturday and
  Sunday footnote markers. The IRS calendar is the legal-holiday list in Publication 15 (2026),
  section 11, plus the 2027 list from the IRS early-release draft of Publication 15 (2027); a draft is
  "not for filing", so a due date that touches 2027 says so. A date in a year a table does not hold is
  **refused in words** (which table, which year, which years it holds) instead of being computed.
  Creating a pay run now checks the pay date against the Federal Reserve calendar rather than the
  weekend only, so a pay date on a Reserve Bank holiday (Friday, December 25, 2026) moves to the
  banking day before and the run screen says why. Version 2.4.5 adds `GET /calendar/schedule` and
  **Settlement → Banking calendar → Preview year paydays**, previewing an entire year's scheduled
  paydays, Federal Reserve funding shifts, IRS deposit due dates, and Fed-vs-IRS divergence dates
  (such as `2026-07-03`) with formula-safe CSV copy. The rules in 5 U.S.C. § 6103(a) and D.C. Code
  § 28-2701 are kept only as cross-checks the tests run against the tables.
- **Deposit schedule and due dates ([backlog item 8](BACKLOG.md)).** **Pay & file → Federal tax
  deposits** lists what each deposit period owes and the day it is due. Paydays are grouped the way 26
  CFR 31.6302-1(c) groups them (the calendar month for a monthly depositor; Wednesday to Friday and
  Saturday to Tuesday for a semiweekly one, split where a period spans two quarters), every due date
  comes from the IRS legal-holiday calendar, and the $100,000 next-day rule is tested on taxes
  accumulated in the period, as the regulation says, rather than on one payday. A monthly depositor who
  reaches $100,000 is told it is semiweekly from the next day for the rest of the year and all of the
  next. Each quarter says whether its taxes may be paid with Form 941 instead (the $2,500 rule,
  §31.6302-1(f)(4)). Version 2.4.5 adds the quarterly **FUTA deposit schedule** (26 CFR 31.6302(c)-3,
  $500 cumulative threshold with holiday-rolled due dates), manual **EFTPS deposit confirmation**
  recording (`POST /deposits/confirm` and `DELETE /deposits/confirm/:filingId`, confirm-gated and
  audited inside `payroll_filings`) with paid-vs-owed status badges (`paid`, `partial`, `overdue`,
  `due-soon`, `upcoming`) and KPI totals, plus formula-safe CSV copy. **Settings → Monthly or
  semiweekly?** works out the depositor status from the four Form 941 line 12 amounts of the lookback
  period (Publication 15 (2026), section 11, Table 1).

- **Multiple garnishment orders ([backlog item 7](BACKLOG.md)).** **Employees → orders** holds each
  garnishment order with the facts its limit and priority depend on. One allocator applies them under
  the federal limits, each counting what was withheld before it (29 CFR 870.11): support up to its own
  50 to 65 percent (it had been held to the 25 percent creditor limit), a creditor writ up to 25 percent
  or the excess over 30 times the minimum wage, a federal agency order up to 15 percent of disposable
  pay (31 CFR 285.11(i)), and a federal tax levy above the amount IRS Publication 1494 (2026) exempts.
  Support entered before a levy goes ahead of it (26 U.S.C. 6334(a)(8)). Where the law that decides is a
  state's, the person states it, and a run missing it is refused at approval with the reason. Approval
  now keeps a line built from earning rows on that engine and moves each order's balance once paid.

- **Hours by the workday and the FLSA payroll record ([backlog item 3](BACKLOG.md)).** On a draft run,
  **Hours by day** (under an hourly employee's name in the register) records the hours worked on each
  workday; overtime is then worked out per workweek from the employer's own workweek (Settings:
  **Workweek begins on** and **at**), counting hours an earlier check paid in a workweek this period
  splits (29 CFR 778.104). **Reports → FLSA payroll record** shows, for an employee and date range,
  every item 29 CFR 516.2(a) asks an employer to keep, read from the stored pay runs, names anything not
  on file, gives each period's keep-until date (29 CFR 516.5, 516.6), and (as of v2.4.7) includes period
  summary KPI totals and formula-safe CSV audit copy. The employee form asks for the
  title, occupation and home address the record needs.

- **Florida RT-6 quarterly return workbench ([backlog item 16](BACKLOG.md)).** **Pay & file → Tax forms →
  FL RT-6** builds Lines 2–9b with per-employee `$7,000` taxable wage caps and reconciles against accrued
  SUTA. Version 2.4.7 adds **Line 1 monthly covered employment** (distinct workers paid for the period
  containing the 12th of each month in the quarter), interactive late-filing penalty (`$25`/30-day block)
  and 11% daily-factor interest (`RT-6 filed on`), the **Q1–Q3 quarterly installment schedule** (`$5`
  Line 8 fee; Q4 refused with warning), formula-safe **RT-6A CSV copy**, and confirm-gated manual Florida
  DOR filing confirmations (`POST /forms/rt6/record` and `DELETE /forms/rt6/record/:filingId`, audited in
  `payroll_filings` with zero outbound transmission). Also declares `migrations/004-payroll-garnishment-remittance.sql`
  in `oshal-app.yaml`.

- **Overpayment repayments across tax years ([backlog item 6](BACKLOG.md)).** Version 2.4.8 adds
  **Pay & file → Overpayment repayments & Form W-2c** backed by forced-RLS `payroll_repayments`
  (`migrations/005-payroll-repayments.sql`). Same-year repayments collect net wages and reduce current-year
  W-2 Boxes 1–6 directly; prior-year repayments respect constructive receipt under IRS Publication 15 § 13
  by holding **Box 1 and Box 2 strictly unchanged**, adjusting **Boxes 3–6** on a Form W-2c worksheet
  (`GET /repayments/:id/w2c`), tracking the written employee FICA statement (`26 CFR 31.6413(a)-1`), and
  producing an IRC § 1341 claim-of-right repayment receipt.

- **PTO/sick leave accrual ledger and 1099-NEC contractor payments ([backlog item 9](BACKLOG.md)).**
  Version 2.4.9 adds **Reports → PTO & sick leave accrual ledger** (`payroll_leave_policies`,
  `payroll_leave_ledger`) with per-hour or per-period accrual rules, annual and carryover balance caps,
  idempotent carry-forward from paid runs (`POST /leave/sync-run/:runId`), manual accrual/usage/adjustment
  entries, and synchronized employee balances; plus **Pay & file → Contractor 1099-NEC payments & annual
  worksheet** (`payroll_contractor_payments`, `migrations/006-payroll-leave-and-contractors.sql`) enforcing
  the `1099` worker-class gate, `$600` Box 1 reporting threshold (`26 U.S.C. § 6041A`), Box 4 backup
  withholding (`26 U.S.C. § 3406`), payment-card 1099-K exclusion (`26 U.S.C. § 6050W`), W-9 readiness
  warnings, immutable voiding, and formula-safe CSV copy.

- **Employer 401(k) match, benefit premiums & workers' compensation ([backlog item 9](BACKLOG.md)).**
  Version 2.4.10 closes Item 9 by adding forced-RLS `payroll_employer_benefit_plans`
  (`migrations/007-payroll-employer-benefits.sql`) and **Reports → Employer benefits, 401(k) match &
  workers' comp** (`GET /reports/employer-benefits`, confirm-gated `POST/DELETE /employer-benefits/plans`)
  computing two-tier employer 401(k) matching (`26 U.S.C. § 401(k)(12)(B)`), per-period employer benefit
  premiums, and NCCI workers' compensation class-code audit schedules (`NCCI Basic Manual Rule 2-C-2`
  overtime half-time premium exclusion and experience mod) with formula-safe CSV copy.

- **Local, county, city, SDI & PFML withholding ([backlog item 2](BACKLOG.md)).** Version 2.4.19 adds
  `src-routes/payroll-local-tax.ts` and `migrations/008-payroll-local-taxes.sql` (persisting per-employee
  `local_jurisdictions` and per-line `local_tax_cents`/`local_tax_breakdown`, negated on void runs and
  deducted from CCPA disposable earnings and net pay). Ships **30 primary-source verified 2026
  jurisdictions** covering all 11 mandatory US SDI/PFML/LTC programs (`CA_SDI`, `NY_DBL`, `NY_PFL`,
  `NJ_TDI`, `NJ_FLI`, `WA_PFML`, `WA_CARES`, `MA_PFML`, `CT_PFML`, `OR_PFML`, `CO_FAMLI`) plus 19 major
  local/county/city income taxes across `NY` (NYC Method II, Yonkers), `MD` (5 major counties), `IN`
  (Marion, Allen, Lake, Hamilton), `PA` (Philadelphia with July 1, 2026 rate switch), `MI` (Detroit),
  and `OH` (Columbus, Cleveland, Cincinnati), with YTD wage-base/annual-cap enforcement, non-silent
  warnings for unmodelled jurisdictions, `GET /local-taxes`, `POST /local-taxes/preview`, Employee wizard
  jurisdiction picker, and **Reports → Local, SDI & PFML tax tables & preview**.

## AI Test Lab registration

Version 2.3.1 declares `test-catalog` and [tests/test-lab.yaml](tests/test-lab.yaml). Installation registers the 13 shipped product test files as separate unit-suite cases, plus the existing `package-readiness` smoke case. Registration does not execute these suites. The fourteenth test file, `tests/payroll-backlog-queue.test.mjs`, asserts this repository's own documentation rather than installed behavior, so it runs in store CI and is deliberately not a Lab case.

The local Lab can run 13 suites in its sealed Node sandbox. They exercise the committed compiled modules with synthetic inputs; route/store suites use explicit router, database, logger, vault or bot stubs. They do not establish real HTTP, database/RLS, browser, provider, payment or deployment acceptance.

Open **AI Test Lab**, choose this application and select **Run**. Each declared suite has a 60-second limit and 256 MiB memory bound. The controller stages only eligible package code and starts a disposable, network-disabled container without host mounts or deployment credentials. Results bind the package version and staged source revision; an unavailable runner stays pending.

Existing test commands remain available for a source checkout:

```bash
node --test tests/*.test.mjs
```

Payroll vectors use synthetic identities and versioned tax/calendar tables. Artifact tests create text in memory; they do not submit payroll, tax filings or bank instructions. Passing arithmetic tests do not verify a new tax year or external filing acceptance.

Payroll 2.3.3 loads the shared theme bootstrap (`/shared/ui/css/surface-themes.css` + `/shared/ui/js/surface-theme.js`) in `tools/payroll.html` and derives its palette from the framework tokens with the previous colors as fallbacks, so the surface follows the operator's chosen cockpit or experience skin whether embedded or opened standalone. No route, data or permission change.

Payroll 2.3.5 runs the lazy schema bootstrap (`ensurePayrollSchema`, called by every guarded route) under a package-owned Postgres advisory lock, `PAYROLL_SCHEMA_LOCK_KEY` = 47120123 in `src-routes/payroll-schema.ts`, outside the kernel's own `SCHEMA_LOCK_KEYS` block. Before it, the parallel first reads of a fresh database each ran the same `CREATE TABLE IF NOT EXISTS`, which Postgres does not make race-safe: the loser failed with a duplicate key on `pg_type_typname_nsp_index` and its request returned 500. The kernel now applies the statements in one transaction behind the lock, so concurrent bootstraps run one at a time. [tests/payroll-schema-lock.test.mjs](tests/payroll-schema-lock.test.mjs) fails if the key is removed or changed; it asserts the call on the compiled module and does not contact a database.

### Employee self-service — 2.4.22 (item 5 in [BACKLOG.md](BACKLOG.md))

Payroll 2.4.22 closes item 5 in [BACKLOG.md](BACKLOG.md) with isolated per-employee self-service backed by `migrations/009-payroll-self-service.sql` (`ENABLE + FORCE ROW LEVEL SECURITY` with separated `FOR SELECT` vs. employer-only write policies across `payroll_self_service_grants`, `payroll_self_service_stubs`, and `payroll_self_service_w2`). Employers invite, sync, or revoke employees under **Employees → Employee self-service** (428 confirm-gated `POST /self-service/grants` and `DELETE /self-service/grants/:grantId`), publishing strictly secret-scrubbed pay stubs and masked-SSN W-2 snapshots automatically on run approve and void. Pure invited employee accounts receive `403 employee_self_service_only` on every company-level route and open directly into a read-only **My pay stubs & W-2** portal (`GET /my/profile`, `/my/stubs`, `/my/stubs/:stubId`, `/my/w2`), proven by `tests/payroll-self-service.test.mjs` and `tests/payroll-self-service-browser.mjs`.

### Statutory garnishment priority waterfall & itemized stubs — 2.4.23 (item 7 in [BACKLOG.md](BACKLOG.md))

Payroll 2.4.23 adds `src-routes/payroll-garnish-waterfall.ts` (`explainGarnishmentWaterfall`, `formatStubGarnishments`) and `POST /employees/:id/orders/preview` so employers can preview exact statutory priority execution order (`15 U.S.C. § 1673`, `29 CFR § 870.11`, `31 CFR § 285.11(i)`, `42 U.S.C. § 666(b)(7)`, `26 U.S.C. § 6334(a)(8)`, IRS Pub 1494 Rev. 12-2025), cumulative ceiling headroom, per-order arrears shortfalls, and any `409` approval refusals directly inside **Employees → Garnishment orders** before running payroll. `GET /stub/:runId/:employeeId`, `GET /runs/:id`, and published employee self-service stubs now return itemized per-order garnishment breakdowns (payee, case number, withheld, capped/arrears status) alongside local/SDI/PFML taxes, proven by `tests/payroll-garnish-waterfall.test.mjs` and `tests/payroll-garnish-waterfall-browser.mjs`.

### Annual employer tax reconciliation — 2.4.27 (item 16 in [BACKLOG.md](BACKLOG.md))

Payroll 2.4.27 adds `src-routes/payroll-annual-reconciliation.ts`, `GET /forms/annual-reconciliation`, native `GET`/`HEAD` `GET /forms/annual-reconciliation/csv` (`Content-Disposition: attachment`, formula-injection-safe CSV), and the zero-`innerHTML` **Pay & file → Tax forms → Annual reconciliation** workbench. It reconciles all four quarters of Form 941 against Form W-3 Boxes 1–7 under IRS/SSA Combined Annual Wage Reporting (IRS Pub. 15 § 12), ties out Form 940 FUTA including Schedule A credit reduction, rolls up every active US jurisdiction across all 51 states & DC with per-employee YTD carry-forward wage bases and recorded filing confirmation counts, flags any unassigned/territory work state rather than silently dropping wages, and aligns multi-state quarterly SQL queries cleanly to `payroll_employees.state_code`. Proven by `tests/payroll-annual-reconciliation.test.mjs` and `tests/payroll-annual-reconciliation-browser.mjs`.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

No model in the loop (T0): every feature of this application is deterministic code.
<!-- oshal-rating:end -->
