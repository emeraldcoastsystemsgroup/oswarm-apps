# payroll — BACKLOG

The canonical queue of deferred work for the `payroll` package. It lives here, in the package,
because the package is what ships; the core repository keeps only the shared framework dependencies
this app installs against.

**The numbering is load-bearing.** ADR-123
cites these items by number ("backlog item 12", "Item 15", "Item 16"), so items keep their numbers
for life. A finished item stays in place with what it shipped and what it uncovered — the landmines
outlive the gap — rather than being deleted and renumbering everything after it.

**Nothing below is required for the shipped scope to be correct.** Each is a coverage or product
gap, and each says *why* it was deferred so it is not silently re-litigated. Anything commissioned
from this queue ships under the same bar the rest of the package meets:

1. **A primary-source citation wherever the answer is legally material** — a rate, a threshold, a
   field position or a deadline is transcribed from the retrieved document and cites it inline. A
   wrong table is worse than an absent one, because the operator cannot tell it is wrong.
2. **A focused calculation or isolation guard** — a known-value test derived from the source's own
   worked example, or an ownership test that fails when one company reaches another's row. Not a
   test that asserts whatever the implementation happened to produce.
3. **Clean-tenant output evidence** — the artifact produced from an empty company is shown to be
   empty and correct, not merely non-crashing.

Status vocabulary: `SHIPPED`, `PARTLY SHIPPED`, `OPEN`, `REFUSED`, `HUMAN TASK`.

`tests/payroll-backlog-queue.test.mjs` guards this file: contiguous numbering, a status per item, a
done-when on every unfinished item, coverage of every subject, and README references that actually
link here.

---

## 1. State withholding beyond the shipped set

- **Status:** SHIPPED
- **Where:** `src-routes/payroll-state-tax.ts` (`STATE_RULES`, `KNOWN_UNSUPPORTED`, `stateCatalog`), `src-routes/payroll-routes.ts` (`GET /states`, `POST /states/preview`), `tools/payroll.html` (**Reports → State withholding tables & preview**).
- **Shipped (v2.4.11, 2026-12-19):** added four primary-source verified 2026 withholding tables —
  **Georgia (`GA`)** flat `4.99%` after `$30,000` MFJ / `$15,000` single, HoH, or both-working standard
  deduction and `$5,000` per dependent allowance (GA DOR 2026 Employers' Tax Guide updated Sept 2026,
  Table E pp. 51–52, matching both DOR worked examples `$27.03` and `$0.00`); **Idaho (`ID`)** flat
  `5.3%` over `$16,100` / `$32,200` with `$0` sunsetted ICTCAT allowance and whole-dollar rounding
  (Idaho STC EPB00744 Rev. 07-23-2026, matching worked examples `$31.00` and `$20.00`); **Michigan
  (`MI`)** flat `4.25%` less `$5,900` per MI-W4 exemption (MI Form 446 Rev. 02-26 & Treasury calculator;
  Michigan cities remain outside state-only scope under item 2); and **North Carolina (`NC`)** flat
  `4.09%` (`3.99%` 2026 statutory rate + `0.1%` NC-30 withholding margin) after `$12,750`
  Single/Married or `$19,125` HoH standard deduction and `$2,500` per NC-4 allowance rounded to the
  nearest whole dollar (removing `NC` from `KNOWN_UNSUPPORTED`).
- **Shipped (v2.4.12, 2026-12-19):** added `bracketsByStatus` (per-filing-status progressive tables)
  and `allowanceCreditCents` (post-tax allowance credits) to `payroll-state-tax.ts` and shipped four
  more primary-source verified 2026 withholding tables — **Iowa (`IA`)** flat `3.80%` after `$13,000`
  / `$19,500` / `$26,000` deduction less `$40` annual tax credit per IA W-4 allowance (IA DOR 2026
  Withholding Formula, matching all printed DOR examples `$59.26`, `$38.72`, `$45.15`, `$114.92`,
  `$101.00`); **Kansas (`KS`)** two-bracket `5.20%` / `5.58%` per-status tables after `$9,160` /
  `$11,480` / `$18,320` K-4 personal exemption and `$2,320` per dependent rounded to whole dollars
  (KS DOR Pub. KW-100 pp. 6 & 20, matching the `$41` worked example); **Mississippi (`MS`)** `0%` on
  first `$10,000` taxable income and `4.0%` over `$10,000` after Form 89-350 standard deduction plus
  base exemption (`$8,300` / `$12,900` / `$16,600`) and `$1,500` per dependent rounded to whole
  dollars (MS DOR Form 89-700 Rev. 01-13-2026 & 2026 Computer Payroll Flowchart, matching Bi-weekly
  2026 Table A cells `$12`, `$10`, `$28`); and **North Dakota (`ND`)** `0%` / `1.95%` / `2.50%`
  per-status tables for 2020+ Form W-4 rounded to whole dollars (ND 2026 Income Tax Withholding Rates
  & Instructions Section 2 pp. 45 & 47, matching Weekly Table cells `$7`, `$14`, `$6`, `$35`, `$27`).
- **Shipped (v2.4.13, 2026-12-19):** added `pctStandardDeduction` (percentage-of-gross standard
  deduction with cap and optional allowance prerequisite) to `payroll-state-tax.ts` and shipped four
  more primary-source verified 2026 withholding tables — **Minnesota (`MN`)** four-bracket
  `5.35%`–`9.85%` per-status tables after `$5,300` per W-4MN allowance rounded to whole dollars (MN
  DOR 2026 Withholding Tax Instructions `wh-inst-26.pdf`, p. 34 Computer Formula, matching cumulative
  thresholds and `$159.00` single / `$111.00` married biweekly checks); **South Carolina (`SC`)**
  `0%` / `3.0%` / `6.0%` brackets after `$5,000` per allowance plus `10%` standard deduction capped
  at `$7,500` when claiming at least one allowance (`$0` deduction at `0` allowances; SC DOR Form
  `WH-1603F` Rev. 11/4/25, matching the printed `$10.58`/wk worked example to the exact cent);
  **Virginia (`VA`)** four-bracket `2%` / `3%` / `5%` / `5.75%` schedule after `$8,750` standard
  deduction and `$930` per VA-4 exemption (VA Dept. of Taxation Employer Withholding Tables July 1,
  2025 – Dec 31, 2026, pp. 1–2, matching the p. 2 semimonthly formula `$109.48`); and **Vermont
  (`VT`)** four-bracket `3.35%`–`8.75%` per-status tables after `$5,400` per W-4VT allowance (VT
  Dept. of Taxes `GB-1210-2026`, pp. 5–6, matching the p. 6 married weekly example `$45.76`).
- **Shipped (v2.4.14, 2026-12-19):** added `phasedDeductionByStatus` (linear standard-deduction
  phase-out schedules) and `allowanceCutoffAnnualCents` (high-earner exemption cutoffs) to
  `payroll-state-tax.ts` and shipped four more primary-source verified 2026 withholding tables —
  **Maine (`ME`)** `5.80%` / `6.75%` / `7.15%` per-status brackets plus the 2026 `2%` surcharge
  over `$1,000,000` single / `$1,500,000` married after `$5,300` per W-4ME allowance and phased
  standard deduction (`$12,850` / `$28,550`) rounded to whole dollars (Maine Revenue Services
  `26_wh_tab_instr_August2026.pdf`, pp. 6–7, matching all three printed examples `$0`, `$32`,
  `$256`); **Oklahoma (`OK`)** `0%` / `2.50%` / `3.50%` / `4.50%` per-status brackets after `$1,000`
  per OK-W-4 allowance rounded to whole dollars (Oklahoma Tax Commission Packet OW-2 Rev. 11-2025,
  `WHTables-2026.pdf` pp. 6–9, matching the p. 7 example `$37`); **Rhode Island (`RI`)** `3.75%` /
  `4.75%` / `5.99%` brackets after `$1,000` per RI W-4 exemption (`$0` exemption strictly above
  `$290,800` annual wages; RI 2026 Withholding Tax Booklet pp. 9–10, matching the p. 9 example
  `$87.57` to the exact cent); and **Wisconsin (`WI`)** `3.54%` / `4.65%` / `5.30%` / `7.65%`
  brackets after Wisconsin phased standard deduction (`$6,702` single phasing `12%` over `$17,780`
  to `$0` at `$73,630`; `$9,461` married phasing `20%` over `$25,727` to `$0` at `$73,032`) and
  `$400` per WT-4 exemption (WI DOR Pub. W-166 Rev. `1/26` p. 26 Alternate Method, matching all
  three printed examples `$7.59`, `$14.34`, `$22.08` to the exact cent).
- **Shipped (v2.4.15, 2026-12-19):** added `lowIncomeExemptionCents`,
  `marriedSingleAllowanceUsesSingleStdDed`, `topFlatRateByStatus`, `marriedSpouseWorksBrackets`, and
  published cumulative `baseTaxCents` support to `payroll-state-tax.ts` and shipped four more
  primary-source verified 2026 withholding tables — **California (`CA`)** 10-bracket `1.1%`–`14.63%`
  Method B schedules with Table 1 low-income exemption (`$18,896` / `$37,791`), Table 3 standard
  deduction (`$5,706` / `$11,412`), and `$168.30` annual DE 4 exemption credit (CA EDD `26methb.pdf`
  pp. 4–7, matching Annualized Examples A `$0.00`, E `$4.13`, F `$7.17` to the exact cent; CA SDI
  remains outside state income-tax scope under item 2); **New York (`NY`)** Method II exact annual
  schedules (published Column 5 cumulative base tax) + Method III top-income flat rates (`10.45%` /
  `11.10%` / `11.70%`) after `$7,400` / `$7,950` deduction and `$1,000` per IT-2104 exemption
  (NY DTF `NYS-50-T-NYS (1/26)` pp. 14–22; NYC/Yonkers and NY DBL/PFL remain outside state-only
  scope under item 2); **Ohio (`OH`)** HB 96 `1.60%` / `2.99%` / `3.40%` brackets after `$650` per
  IT 4 exemption (OH Dept. of Taxation `WHT_OptionalComputerFormula_2026.pdf` &
  `WHT_PercentageMethod_2026.pdf` Rev. 07/26, effective Aug 1, 2026; Ohio municipal/school district
  taxes remain under item 2); and **West Virginia (`WV`)** `2.11%`–`4.58%` one-earner and
  two-earner schedules after `$2,000` per IT-104 exemption (WV Tax Division Form `IT-100.2A` March
  2026 pp. 1–4).
  Now **51 jurisdictions** (**all 50 US states + DC — 100% US coverage**)
  ship verified 2026 state withholding coverage (42 taxed jurisdictions — AL, AR, AZ, CA, CO, CT,
  DC, DE, GA, HI, IA, ID, IL, IN, KS, KY, LA, MA, MD, ME, MI, MN, MO, MS, MT, NC, ND, NE, NJ, NM,
  NY, OH, OK, OR, PA, RI, SC, UT, VA, VT, WI, WV — plus 9 no-wage-income-tax states), surfaced with
  citations, live `POST /states/preview` withholding calculator, and CSV copy in **Reports → State
  withholding tables & preview**.
- **Shipped (v2.4.16, 2026-12-19):** decomposed state table data into
  `src-routes/payroll-state-tax-tables-a.ts` and `src-routes/payroll-state-tax-tables-b.ts` (keeping
  every state-tax source file under 400 lines), added `phasedCreditByStatus` to `payroll-state-tax.ts`,
  and shipped five more primary-source verified 2026 withholding tables — **Colorado (`CO`)** flat
  `4.40%` after `$5,500` / `$11,000` standard deduction rounded to nearest whole dollar (CDOR Form
  `DR 1098` & USDA NFC `NFC-26-1772551649`; CO FAMLI stays under item 2); **Louisiana (`LA`)** flat
  `3.09%` after 2026 inflation-adjusted `$12,875` / `$25,750` L-4 standard deduction (LDR Form
  `R-1306 (1/26)` & USDA NFC `NFC-26-1767639939`); **Montana (`MT`)** HB 337 `4.70%` / `5.65%`
  brackets (`$47,500` / `$71,250` / `$95,000`) after federal-aligned 2026 standard deduction (MT DOR
  2026 Guide & USDA NFC `NFC-26-1767632355`); **Nebraska (`NE`)** six-bracket `2.26%`–`4.60%`
  Percentage Method tables with published cumulative `baseTaxCents` and `$2,440` per Form W-4N
  allowance (NE DOR 2026 Circular EN `2026_instruct.pdf` p. 9 & `2026_percent.pdf` Table 7, matching
  Biweekly Table 2 `$67.92` single to the cent); and **Utah (`UT`)** S.B. 60 flat `4.45%` minus
  phased annual base allowance credit (`$485` / `$970` reduced by `1.3%` over `$9,348` / `$18,696`,
  UT STC Publication 14 Rev. `04/26` Annual Schedule 7 & USDA NFC `NFC-26-1782763921`).
- **Shipped (v2.4.17, 2026-12-19):** added `midrangeLookupBelowCents`, `recaptureBand`,
  `minusAdjustmentCents`, and `roundAnnualGrossTaxToDollar` to `payroll-state-tax.ts` and shipped
  six more primary-source verified 2026 withholding tables — **Arkansas (`AR`)** five-bracket
  `0%`–`3.7%` formula plus `$94,701`–`$97,600` recapture steps, `$2,470` standard deduction, `$50`
  midrange lookup below `$100,001`, rounded annual gross tax, and `$29` per AR4EC credit (AR DFA
  Withholding Tax Formula Method eff. `01/01/2026`, matching Gary p. 4 worked example `$36.50` to
  the exact cent); **Arizona (`AZ`)** statutory Form A-4 default flat `2.0%` of gross taxable wages
  (A.R.S. § 43-401(B) / USDA NFC AZ Formula); **District of Columbia (`DC`)** seven-bracket
  `4.0%`–`10.75%` schedule after `$4,300` per Form D-4 allowance (DC OTR Form FR-230 & USDA NFC DC
  Formula); **Delaware (`DE`)** seven-bracket `0%`–`6.60%` schedule after `$3,250` / `$6,500`
  standard deduction and `$110` per Form W-4DE credit (DE DOR `bi-wk.pdf` & 30 Del. C. § 1102,
  matching all verified biweekly table cells to the exact cent); **New Jersey (`NJ`)** NJ-WT Annual
  Rate Tables A (Single/Step 2) and B (MFJ/HoH) `1.5%`–`11.8%` after `$1,000` per NJ-W4 allowance
  (NJ Division of Taxation `NJ-WT` pp. 24–25; NJ TDI/FLI stays under item 2); and **New Mexico
  (`NM`)** six-bracket `1.5%`–`5.9%` schedule after federal-aligned 2026 standard deduction (NM TRD
  Pub `FYI-104` & USDA NFC `NFC-26-1776874663`).
- **Shipped (v2.4.18, 2026-12-19 — completes 50/50 US states + DC):** added
  `src-routes/payroll-state-tax-tables-c.ts` (keeping every state-tax file under 460 lines), wired
  computed federal/FICA withholding context from `payroll-engine.ts` into `stateWithholding`, added
  `ficaDeductionCapCents`, `allowanceBaseWhenClaimedCents`, `lowIncomeWithAllowancesCents`,
  `hohAnnualCreditCents`, and `localTaxWarning` primitives, and shipped the final seven verified
  2026 US state tables — **Alabama (`AL`)** stepped standard deduction, federal tax subtraction,
  tiered dependent exemptions (`$1k`/`$500`/`$300`), and `2%`/`4%`/`5%` brackets (ALDOR / Ala. Admin.
  Code r. 810-3-71-.02); **Connecticut (`CT`)** `TPG-211` (Rev. 12/25) Tables A–E exemptions,
  `2.0%`–`6.99%` brackets, `2%` phase-out add-back, recapture, and personal credit; **Hawaii (`HI`)**
  2026 *Booklet A* / USDA NFC `NFC-26-1768321238` `$4,350` extra lump-sum allowance, `$1,144`/HW-4
  allowance, and 12 brackets (`1.4%`–`11.0%`); **Indiana (`IN`)** Departmental Notice #1 (R46/01-26)
  `2.95%` flat state rate after `$1,000`/WH-4 exemption with mandatory non-silent county
  `localTaxWarning`; **Massachusetts (`MA`)** 2026 *Circular M* (Rev. 12/25, pp. 2, 4, 12) `5.0%` +
  `4%` Fair Share surtax above `$1,107,750`, `$2,000` FICA cap, `$3,400 + $1,000×E` exemption factor,
  `$8,000` low-income floor, and `$120` HoH credit (exact cent match to printed Weekly table `$7.16`,
  `$23.83`, `$19.60`, `$18.63`); **Maryland (`MD`)** 2026 Comptroller Employer Withholding Guide
  `$3,400` std deduction, `$3,200`/MW507 exemption, and 10 brackets (`2.0%`–`6.50%`) with mandatory
  non-silent county `localTaxWarning`; and **Oregon (`OR`)** `150-206-436` (Rev. 12-31-25, pp. 5–8)
  Computer Formula with phased `$8,750` FIT subtraction, `$2,910`/`$5,820` std deduction, `$263`/OR-W-4
  credit, and `4.75%`–`9.90%` brackets (matching Examples 1 & 2 `$1,789/yr` to the dollar).
- **Territories & local taxes:** Puerto Rico (`PR`) stays recorded in `KNOWN_UNSUPPORTED` (separate
  Title 13 Hacienda tax code), and mandatory local/county surtaxes (`IN`, `MD`, `OH`, `PA`, `NYC`,
  `MI`) plus state disability/paid-leave programs remain tracked under item 2.
- **Done when:** each additional state's rule is in `STATE_RULES` with a retrieved primary-source
  citation, a known-value test derived from that state's own worked example (the Missouri/Georgia
  pattern), and its removal from `KNOWN_UNSUPPORTED` if listed there.

## 2. Local and city taxes, state disability, and paid-leave contributions

- **Status:** PARTLY SHIPPED
- **Where:** `src-routes/payroll-local-tax.ts`, `src-routes/payroll-local-tax-tables.ts`, `src-routes/payroll-local-tax-tables-b.ts`, `src-routes/payroll-local-tax-tables-in.ts`, `src-routes/payroll-local-tax-tables-mi.ts`, `src-routes/payroll-local-tax-tables-more.ts`, `src-routes/payroll-local-tax-tables-more-b.ts`, `src-routes/payroll-local-tax-tables-more-c.ts` (`LOCAL_TAX_RULES`, `computeLocalTaxes`, `localTaxCatalog`, `filterLocalTaxCatalog`, `localTaxCatalogToCsv`, `localTaxCoverageSummary`, `parseJurisdictionList`), `migrations/008-payroll-local-taxes.sql`, `src-routes/payroll-engine.ts`, `src-routes/payroll-routes.ts` (`GET /local-taxes`, `GET`/`HEAD /local-taxes/csv`, `POST /local-taxes/preview`), `tools/payroll.html` (Employee Step 4 jurisdiction picker + **Reports → Local, SDI & PFML tax tables & preview**).
- **Shipped (v2.4.19 & v2.4.26, 2026-12-19):** added employee `local_jurisdictions` list persistence, per-line `local_tax_cents` / `local_tax_breakdown` columns (negated on void runs and deducted from CCPA disposable earnings and net pay across both scalar and earning-row engines), and **35 primary-source verified 2026 jurisdictions** covering all 16 mandatory US state disability & paid-leave programs (`CA_SDI`, `NY_DBL`, `NY_PFL`, `NJ_TDI`, `NJ_FLI`, `WA_PFML`, `WA_CARES`, `MA_PFML`, `CT_PFML`, `OR_PFML`, `CO_FAMLI`, `HI_TDI`, `RI_TDI`, `ME_PFML`, `DE_PFML`, `MN_PFML`) plus 19 initial county/city taxes across NY, MD, IN, PA, MI, and OH.
- **Shipped (v2.4.28, 2026-12-19):** split verified tables cleanly across `payroll-local-tax-tables.ts` and `payroll-local-tax-tables-b.ts` and doubled verified 2026 coverage from **35 → 70 jurisdictions**:
  - **All 24/24 Maryland counties (+ Baltimore City & MD Special Nonresident = 25 MD entries):** added `bracketsByStatus` progressive per-filing-status engine support for **Anne Arundel County (`MD_ANNE_ARUNDEL`, `2.70%/2.94%/3.20%`)** and **Frederick County (`MD_FREDERICK`, `2.25%/2.75%/2.96%/3.20%`)**, all 17 remaining flat Maryland counties (Allegany, Calvert, Caroline, Carroll, Cecil, Charles, Dorchester, Garrett, Harford, Kent, Queen Anne's, Somerset, St. Mary's, Talbot, Washington, Wicomico, Worcester), and `MD_NONRESIDENT` (`2.25%`) per MD Comptroller 2026 Employer Withholding Guide.
  - **15 additional major OH / PA / MI / KY municipal taxes:** Ohio (`OH_TOLEDO`, `OH_AKRON`, `OH_DAYTON` at `2.50%`), Pennsylvania Act 32 (`PA_PITTSBURGH_RES` `3.00%`, `PA_PITTSBURGH_NONRES` `1.00%`, `PA_ALLENTOWN_RES` `1.975%`, `PA_SCRANTON_RES` `3.40%`), Michigan Uniform City Income Tax Act (`MI_GRAND_RAPIDS_RES` `1.50%`, `MI_GRAND_RAPIDS_NONRES` `0.75%`, `MI_LANSING_RES` `1.00%`, `MI_LANSING_NONRES` `0.50%`, `$600`/exemption), and Kentucky occupational license fees (`KY_LOUISVILLE_RES` `2.20%`, `KY_LOUISVILLE_NONRES` `1.45%`, `KY_LEXINGTON_RES` `2.75%`, `KY_LEXINGTON_NONRES` `2.25%`).
  - **Filterable catalog & native formula-safe CSV export:** added `?state=&category=&q=` filtering on `GET /local-taxes`, native `GET`/`HEAD /local-taxes/csv` download (`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`, formula-neutralized cells), and pure-DOM filter & download controls in **Reports → Local, SDI & PFML** verified by `tests/payroll-local-tax.test.mjs` and `tests/payroll-local-tax-browser.mjs` at `1440x900` and `412x915`.
  - **Unmodelled jurisdiction honesty:** any code outside the 415 verified entries (e.g. `OH_UNMODELLED_VILLAGE`) emits a loud warning rather than silently withholding zero.
- **Shipped (v2.4.29, 2026-12-19): complete ALL 92/92 Indiana counties (`70 → 158` verified 2026 jurisdictions).**
  - Added `src-routes/payroll-local-tax-tables-in.ts` transcribing all 88 remaining Indiana counties (`01` Adams through `92` Whitley, joining `IN_ALLEN`, `IN_HAMILTON`, `IN_LAKE`, and `IN_MARION` for **92/92 = 100% of Indiana counties**) directly from official Indiana DOR Departmental Notice #1 (`R47/10-26`, cross-checked against `R48/01-27` at `in.gov/dor/files/dn01.pdf` with explicit Jan 1, 2027 change notes on `IN_LAPORTE`, `IN_MIAMI`, `IN_MONROE`, and `IN_TIPPECANOE`).
  - Added `localTaxCoverageSummary` on `GET /local-taxes` (`completeStates: ['IN', 'MD']`) and clickable `>= 44px` complete-state coverage filter pills (`All (158)`, `IN · All 92 counties`, `MD · All 25 (24 + NR)`, `SDI / PFML (16)`) in **Reports → Local, SDI & PFML**, proven by `tests/payroll-local-tax.test.mjs` and `tests/payroll-local-tax-browser.mjs` at `1440x900` and `412x915`.
- **Shipped (v2.4.30, 2026-12-19): complete ALL 24/24 Michigan Uniform City Income Tax Act cities (`158 → 200` verified 2026 jurisdictions).**
  - Added `src-routes/payroll-local-tax-tables-mi.ts` covering all 21 remaining Michigan taxing cities (42 resident & nonresident rules, joining Detroit, Grand Rapids, and Lansing for **24/24 = 100% of Michigan taxing cities — 48 MI entries** under MCL 141.601 / Act 284 of 1964) with verified per-city resident/nonresident rates and ordinance exemption amounts (`$600` baseline, `$700` Ionia, `$750` Battle Creek / Benton Harbor / Saginaw / Springfield, `$1,000` Hudson / Portland, `$3,000` Grayling).
  - Updated `localTaxCoverageSummary` (`completeStates: ['IN', 'MD', 'MI']`) and added the clickable `>= 44px` `MI · All 24 cities (48)` coverage filter pill in **Reports → Local, SDI & PFML**, proven by `tests/payroll-local-tax.test.mjs` and `tests/payroll-local-tax-browser.mjs` at `1440x900` and `412x915`.
- **Shipped (v2.4.31, 2026-12-19): complete Delaware and Missouri local cities + Oregon STT/Metro SHS/Multnomah PFA + AL/OH/KY expansion (`200 → 235` verified 2026 jurisdictions, 6 complete local-tax states).**
  - Added `src-routes/payroll-local-tax-tables-more.ts` adding **35 primary-source verified 2026 rules**: Delaware (`DE_WILMINGTON_RES` / `DE_WILMINGTON_NONRES` at `1.25%` — 1/1 taxing city = 100% of DE), Missouri (`MO_KANSAS_CITY_RES/NONRES` & `MO_ST_LOUIS_RES/NONRES` at `1.00%` — 2/2 taxing cities = 100% of MO), Oregon (`OR_STT` `0.10%` Statewide Transit Tax with HB 3991 paused by Measure 120, `OR_METRO_SHS` `1.00%` above 2026 inflation-adjusted `$128,000` single / `$205,000` joint thresholds, `OR_MULTNOMAH_PFA` `1.50%` / `3.00%` brackets with 2026 hike delayed), Alabama (`AL_BIRMINGHAM`, `AL_BESSEMER`, `AL_GADSDEN`, `AL_AUBURN`, `AL_OPELIKA`, `AL_MACON_COUNTY`), 12 major Ohio cities (`OH_CANTON`, `OH_PARMA`, `OH_LORAIN`, `OH_HAMILTON`, `OH_SPRINGFIELD`, `OH_KETTERING`, `OH_LAKEWOOD`, `OH_ELYRIA`, `OH_DUBLIN`, `OH_WESTERVILLE`, `OH_MENTOR`, `OH_MASON`), and 8 major Kentucky cities (`KY_BOWLING_GREEN`, `KY_OWENSBORO`, `KY_COVINGTON`, `KY_PADUCAH`, `KY_FRANKFORT`, `KY_FLORENCE`, `KY_RICHMOND`, `KY_GEORGETOWN`).
  - Expanded `localTaxCoverageSummary` to **6 complete local-tax states** (`completeStates: ['DE', 'IN', 'MD', 'MI', 'MO', 'NY']`), added `'transit'` category filter, and added clickable `>= 44px` `MO`, `DE`, and `OR` coverage chips in **Reports → Local, SDI & PFML**, proven by `tests/payroll-local-tax.test.mjs` and `tests/payroll-local-tax-browser.mjs` at `1440x900` and `412x915`.
- **Shipped (v2.4.32, 2026-12-19): complete ALL 4/4 active Colorado OPT cities + PA Act 7 LST & 10 PA Act 32 cities + 15 Ohio municipalities (`235 → 265` verified 2026 jurisdictions, 7 complete local-tax states).**
  - Added `flat_monthly` and `flat_annual` threshold-aware fixed-dollar withholding primitives (`computeFixedRule`) in `src-routes/payroll-local-tax.ts` and expanded `src-routes/payroll-local-tax-tables-more.ts` by **30 primary-source verified 2026 rules**: all 4 active **Colorado Occupational Privilege Tax (OPT)** cities (`CO_DENVER` `$5.75/mo >= $500/mo`, `CO_GREENWOOD_VILLAGE` `$2.00/mo >= $250/mo`, `CO_GLENDALE` `$5.00/mo > $750/mo`, `CO_SHERIDAN` `$3.00/mo` — Aurora OPT verified repealed effective Jan 1, 2025, making **CO the 7th 100%-complete local-tax state** alongside `CO_FAMLI`), **PA Act 7 Local Services Tax** (`PA_LST_52`, `$52/yr` pro-rated per pay period with mandatory `< $12,000/yr` exemption), 10 **PA Act 32 city EIT rules** (Reading Res/Nonres, Erie Res/Nonres, Harrisburg Res/Nonres, Lancaster, Bethlehem, York, Altoona), and 15 **Ohio RITA/CCA/city municipalities** (Cuyahoga Falls, Delaware, Fairfield, Findlay, Gahanna, Grove City, Hilliard, Huber Heights, Lancaster, Mansfield, Newark, Reynoldsburg, Strongsville, Upper Arlington, Westlake).
  - Updated `localTaxCoverageSummary` (`completeStates: ['CO', 'DE', 'IN', 'MD', 'MI', 'MO', 'NY']`) and added the clickable `>= 44px` `CO · All 4 OPT + FAMLI (5)` coverage chip in **Reports → Local, SDI & PFML**, proven by `tests/payroll-local-tax.test.mjs` and `tests/payroll-local-tax-browser.mjs` at `1440x900` and `412x915`.
- **Shipped (v2.4.33, 2026-12-19): complete ALL 8/8 West Virginia Municipal City Service Fee cities + 27 Ohio municipalities (`265 → 300` verified 2026 jurisdictions, 8 complete local-tax states).**
  - Added the `flat_weekly` engine primitive (`weeklyFlatCents` converted cleanly across weekly/biweekly/semimonthly/monthly pay frequencies) in `src-routes/payroll-local-tax.ts` and created `src-routes/payroll-local-tax-tables-more-b.ts` adding **35 primary-source verified 2026 rules**: all 8 active **West Virginia Municipal City Service Fees** (`WV_CHARLESTON` `$3/wk`, `WV_HUNTINGTON` `$5/wk`, `WV_MORGANTOWN` `$3/wk`, `WV_WHEELING` `$2/wk`, `WV_PARKERSBURG` `$2.50/wk`, `WV_WEIRTON` `$5/wk`, `WV_FAIRMONT` `$2/wk` nonresident, `WV_MADISON` `$3/wk` — making **WV the 8th 100%-complete local-tax state**) plus **27 additional verified 2026 Ohio RITA/CCA/city municipalities** (reaching **60 verified Ohio cities**, including the Jan 1, 2026 voter rate updates for Bowling Green `2.15%`, Chillicothe `1.80%`, and Avon `1.95%`; Beavercreek and Boardman Twp verified `0.00%` and omitted).
  - Updated `localTaxCoverageSummary` (`completeStates: ['CO', 'DE', 'IN', 'MD', 'MI', 'MO', 'NY', 'WV']`) and added the clickable `>= 44px` `WV · All 8 CSF cities` coverage chip in **Reports → Local, SDI & PFML**, proven by `tests/payroll-local-tax.test.mjs` and `tests/payroll-local-tax-browser.mjs` at `1440x900` and `412x915`.
- **Shipped (v2.4.34, 2026-12-19): 27 Kentucky cities & wage-capped Northern/Central KY counties + 8 Pennsylvania Act 32 cities (`300 → 335` verified 2026 jurisdictions).**
  - Expanded `src-routes/payroll-local-tax-tables-more-b.ts` with **27 primary-source verified 2026 Kentucky rules** (`39` KY total): Northern Kentucky county wage-capped levies (`KY_BOONE_COUNTY` `0.80%` capped at `$79,494`, `KY_BOONE_MENTAL_HEALTH` `0.15%` capped at `$16,666` / `$25` max, `KY_WALTON` `2.00%` new 2026 FICA-capped, `KY_KENTON_COUNTY` `0.6997%` FICA-capped, `KY_ELSMERE` mid-year `1.25%` → `1.75%` effective July 1, 2026, `KY_CAMPBELL_COUNTY` `1.00%` FICA-capped, `KY_CAMPBELL_SENIOR` `0.05%` capped at `$50,000` / `$25` max, plus Alexandria, Cold Spring, Fort Thomas, Highland Heights, Southgate, Wilder, Newport), Central/statewide KY cities & counties (Elizabethtown `1.95%`, Henderson `1.65%`, Hopkinsville `1.95%`, Ashland `2.375%` eff. Jan 1, 2026, Danville `1.90%` + Boyle County `1.25%`, Nicholasville `1.50%`, Murray `1.00%`, Winchester `2.15%`, Somerset `1.20%` eff. Jan 1, 2026, Shelbyville `1.50%`, Warren County & Madison County unincorporated `1.00%`), plus **8 additional PA Act 32 cities** (`25` PA total: Chester City Act 47 `3.75%` res / `2.00%` nonres, Easton `1.95%`, Wilkes-Barre `3.00%`, Williamsport `2.00%`, Johnstown `1.50%`, McKeesport `1.70%`, Norristown `1.00%`).
  - Added clickable `>= 44px` `KY · Cities & counties (39)` and `PA · Act 32 & LST (25)` coverage chips and presets in **Reports → Local, SDI & PFML**, proven by `tests/payroll-local-tax.test.mjs` and `tests/payroll-local-tax-browser.mjs` at `1440x900` and `412x915`.
- **Shipped (v2.4.35, 2026-12-19): 24 Ohio RITA/self-administered municipalities + 11 Alabama occupational tax municipalities (`335 → 370` verified 2026 jurisdictions).**
  - Expanded `src-routes/payroll-local-tax-tables-more-b.ts` with **24 primary-source verified 2026 Ohio municipalities** (`84` OH total: Sidney `1.75%` eff. Jan 1, 2026, Troy `1.75%`, Miamisburg `2.25%`, Springboro `1.50%`, Lebanon `1.50%`, Bay Village, Beachwood, Berea, Brecksville, Broadview Heights, Eastlake, Fairview Park, Fostoria, Fremont, Garfield Heights, Lyndhurst, Maple Heights `2.50%`, Mayfield Heights, Middleburg Heights, Olmsted Falls, Painesville, Piqua, Rocky River, Willoughby) plus **11 primary-source verified 2026 Alabama occupational tax municipalities** (`17` AL total: Tuskegee `3.00%` stacking with Macon County `1.00%`, Leeds `1.00%`, Irondale `0.50%`, Fairfield, Midfield, Tarrant `0.50%`, Attalla `2.00%`, Rainbow City `2.00%`, Glencoe `2.00%`, Southside `2.00%`, Shorter `1.00%`).
  - Added clickable `>= 44px` `OH · RITA & cities (84)` and `AL · Occupational (17)` coverage chips and presets in **Reports → Local, SDI & PFML**, proven by `tests/payroll-local-tax.test.mjs` and `tests/payroll-local-tax-browser.mjs` at `1440x900` and `412x915`.
- **Shipped (v2.4.36, 2026-12-19): 43 Ohio RITA/CCA/municipal cities + 2 Kentucky occupational taxes (`370 → 415` verified 2026 jurisdictions, surpassing 400+).**
  - Added `src-routes/payroll-local-tax-tables-more-c.ts` with **43 primary-source verified 2026 Ohio municipalities** (`127` OH total: Youngstown `2.75%`, Bedford `3.00%`, Warrensville Heights `2.60%`, North Canton `2.00%` eff. Jan 1, 2026, Englewood `1.75%` CCA, Perrysburg `1.50%`, Sharonville `1.50%`, Vandalia `2.00%`, Tallmadge `2.25%`, Hudson, Aurora, Avon Lake, Bedford Heights, Chardon, Circleville, Cuyahoga Heights, Fairborn, Galion, Groveport, Harrison, Independence, Loveland, Macedonia, Mayfield Village, Milford, North Ridgeville, Norwalk, Oakwood, Oberlin, Oxford, Powell, Ravenna, Richmond Heights, Seven Hills, South Euclid, Steubenville, Streetsboro, University Heights, Vermilion, Wickliffe, Willoughby Hills, Willowick, Worthington) plus **2 Kentucky occupational taxes** (`41` KY total: Scott County `1.00%` stacking with Georgetown `1.00%`, Versailles `1.50%`).
  - Proven across all 415 rules by `tests/payroll-local-tax.test.mjs` and `tests/payroll-local-tax-browser.mjs` (`1440x900` & `412x915`).
- **Remaining scope:** remaining PA Act 32 school-district/PSD EIT & LST tables, remaining smaller Ohio municipalities (RITA/CCA/SDIT), and remaining smaller Kentucky cities.
- **Done when:** remaining local county/municipality tables are added with primary-source citations and known-value tests while every unmodelled jurisdiction continues to warn rather than silently withholding zero.

## 3. Per-workweek hours, and the FLSA records behind them

- **Status:** SHIPPED
- **Shipped (v2, 2026-08-01):** earnings are rows, each carrying a workweek index
  (`src-routes/payroll-ledger.ts`), so overtime is computed **per workweek** and never averaged
  across them — 30 hours one week and 50 the next owes ten hours of premium even though the period
  total is 80 (29 CFR 778.104). The regular rate is weighted across multiple rates and a
  nondiscretionary bonus lifts it (29 CFR 778.117). The derived row is **premium-only**: an early
  draft emitted a full time-and-a-half row on top of hours already paid straight and paid the base
  hours twice, which is why `src-routes/payroll-codes.ts` says so where the derivation lives.
- **Shipped (v2.4, 2026-11-20): hours by the workday, and the 29 CFR 516.2 record from stored rows.**
  An earning row carries the day it was worked (`work_date`), and a dated row's workweek comes from
  the date and the employer's fixed workweek start (Settings: the day and the time of day, 516.2(a)(5)),
  never from a typed index; a date outside the period, or an undated hour beside dated ones, is refused
  in words (`src-routes/payroll-workweek.ts`). The register's **Hours by day** editor records them.
  **Reports → FLSA payroll record** (`src-routes/payroll-flsa-records.ts`) answers each 516.2(a) item
  for an employee and date range from the rows stored when the run was paid: name and number, home
  address, date of birth if under 19, the title the regulation allows for sex and the occupation, the
  workweek start, hours each workday and each workweek, the regular rate in a workweek with overtime,
  the basis of pay, payments left out of the regular rate, straight time, premium, every addition and
  deduction, wages paid, and the date and period, with each period's keep-until date (516.5(a): three
  years; 516.6(a)(1): two for time cards). An item not on file is named, and a period whose hours were
  entered for the period rather than by the day says so. Paid runs are never deleted (a void corrects
  them) and an employee with history is terminated, not deleted, so the record is the stored rows.
- **The defect this closed:** a workweek that two checks split (every semimonthly period splits some)
  was computed on each check's share alone, so 18 hours on one check and 32 on the next owed no
  overtime anywhere. With dated rows, the later check reads what earlier paid checks recorded for that
  workweek (voided ones left out) and pays the premium over the whole workweek at its weighted regular
  rate, less any premium already paid. A line moved to earning rows keeps the deductions set on the
  employee form.
- **Shipped (v2.4.7, 2026-12-19): summary rollups and formula-safe CSV audit copy.**
  `flsaSummary` (`src-routes/payroll-flsa-records.ts`) rolls up period count, total hours, straight-time pay, overtime premium, total wages, net paid, gap count, and retention keep-until bounds on `GET /reports/flsa-records/:employeeId`, surfaced as a summary KPI bar and formula-safe CSV copy in **Reports → FLSA payroll record**.
- **Where it stops:** a line entered as hours for the whole period (the hours-and-rate line) still
  cannot answer 516.2(a)(7)'s daily half or split a workweek with another check; the record names that
  period, and entering its hours by the day fixes both.

## 4. Protected identifiers — SSN, addresses, and the employer EIN

- **Status:** SHIPPED
- **Shipped (v2, 2026-08-01):** `src-routes/payroll-identity.ts` seals the SSN and EIN with the
  framework's vault crypto; `ssn_last4` backs a masked display, and the ciphertext envelope is
  scrubbed at the same chokepoint as date normalization — a guard caught `GET /employees` returning
  the envelope, which is still the value, wrapped. Exactly one route returns a full SSN
  (`POST /employees/:id/ssn`), it is confirm-gated with a 428, and it writes its audit row **before**
  the value leaves. `GET /reports/w2-readiness/:id` derives whether a real W-2 can be issued and
  names what is missing, so "preview" became a computed state rather than a permanent label.
- **What it cost:** the package is now a holder of the most sensitive identifier a person has. Any
  new read path for it is an isolation question first and a feature second.

## 5. Employee self-service

- **Status:** SHIPPED
- **Shipped (v2.4.22, 2026-12-19):** `migrations/009-payroll-self-service.sql` (declared in `oshal-app.yaml` and mirrored in `src-routes/payroll-schema.ts`), `src-routes/payroll-self-service.ts`, and `src-routes/payroll-routes-self-service.ts` introduce a separate per-employee self-service identity boundary with top-level `ENABLE + FORCE ROW LEVEL SECURITY` and separated `FOR SELECT` (employer OR active `employee_sub`) vs. `FOR INSERT`/`UPDATE`/`DELETE` (employer-only `user_sub`) policies across `payroll_self_service_grants`, `payroll_self_service_stubs`, and `payroll_self_service_w2`:
  - **Employer invite, sync, and revoke (`GET /self-service/grants`, 428 confirm-gated `POST /self-service/grants` and `DELETE /self-service/grants/:grantId`, `POST /self-service/grants/:grantId/sync`):** binds an employee to their distinct verified OIDC account (`employee_sub !== employer_sub`), immediately publishes strictly allowlisted secret-free pay stub and annual W-2 snapshots (zero `ssn_encrypted`, zero `ein_encrypted`, zero bank routing/account ciphertext, masked `***-**-XXXX` SSN), auto-syncs affected active grants on `POST /runs/:id/approve` and `POST /runs/:id/void`, and deletes all published statements immediately inside the revoke transaction (`payroll_audit` records both invite and revoke).
  - **Strict employee read-only routes (`GET /my/profile`, `GET /my/stubs`, `GET /my/stubs/:stubId`, `GET /my/w2`):** query strictly by `employee_sub = callerSub` joined to active grants, ignoring any caller-supplied `employeeId` or company query parameter, and returning uniform `404` on foreign or absent stub IDs.
  - **Hard employer-route isolation:** pure self-service employee accounts (active grant, no employer company row) are refused `403 employee_self_service_only` before any database query on every company-level route (`/company`, `/employees*`, `/runs*`, `/stub/*`, `/reports/*`, `/forms/*`, `/ach/*`, `/checks/*`, `/contractors/*`, `/leave/*`, `/repayments/*`, `/employer-benefits/*`, `/self-service/grants*`), and `tools/payroll.html` switches automatically to a zero-`innerHTML` **My pay stubs & W-2** portal with `>= 44px` tap targets.
  - Proven by the adversarial isolation spec in `tests/payroll-self-service.test.mjs` and real Chromium E2E at `1440x900` and `412x915` in `tests/payroll-self-service-browser.mjs`.

## 6. Overpayment repayment across tax years

- **Status:** SHIPPED
- **Shipped (v2.4.8, 2026-12-19):** `src-routes/payroll-repayments.ts` and owner-RLS table `payroll_repayments` (`migrations/005-payroll-repayments.sql` with top-level `ENABLE + FORCE ROW LEVEL SECURITY`) model **same-year** and **prior-year** wage repayments as separate, audited transactions distinct from voids, citing IRS Publication 15 (2026) Section 13, General Instructions for Forms W-2 and W-3 (Repayments), Form W-2c Instructions, 26 CFR 31.6413(a)-1, and IRC § 1341:
  - **Same-year repayment (`kind = 'same_year'`):** employee repays the net overpayment; current-year Form W-2 Boxes 1–6 decrease directly and no Form W-2c is required.
  - **Prior-year repayment (`kind = 'prior_year'`):** constructive receipt applies — **Box 1 and Box 2 are strictly held at delta `$0.00` (unchanged)** while **Boxes 3–6** adjust via the **Form W-2c worksheet** (`GET /repayments/:id/w2c`, showing Previously Reported vs. Correct Information vs. Change), tracking the written employee FICA non-claim statement (`26 CFR 31.6413(a)-1`), flagging non-refundable prior-year Additional Medicare (`Form 8959`), and generating an IRC § 1341 claim-of-right employee repayment receipt for repayments exceeding `$3,000`.
  - Surfaced in **Pay & file → Overpayment repayments & Form W-2c** (`POST /repayments/preview`, confirm-gated `POST /repayments` and `DELETE /repayments/:id`, `GET /repayments/:id/w2c`) with accessible dialog and formula-safe CSV copy. Proven by `tests/payroll-repayments.test.mjs` and `tests/payroll-repayments-browser.mjs`.

## 7. Multiple garnishment orders with statutory priority

- **Status:** PARTLY SHIPPED
- **Shipped (v2, 2026-08-01):** deductions are typed rows (`src-routes/payroll-codes.ts`) with annual
  caps, arrears when net pay runs out, and garnishment codes for support, a federal levy, a student loan
  and an ordinary creditor writ.
- **The defect this closed then:** before it, a single garnishment field had no CCPA Title III cap at all
  and could exceed the legally protected wage.
- **Corrected (v2.4, 2026-11-20): the shipped orders did not reach a paid run, and their ceilings were
  wrong.** Four defects, each read in the code: approval recomputed every line from hours and rate, so
  a line built from earning rows lost its rows and its deduction elections at the moment it was paid;
  the balance write-back that moves arrears and year-to-date was never called; it would have counted
  carried arrears twice; and the one shared room every order drew on was the 25 percent creditor limit,
  so a support order was held to 25 percent where 15 U.S.C. 1673(b)(2) allows 50 to 65, and a levy and
  an agency order were held to the creditor limit too. `src-routes/payroll-garnish.ts` is now the one
  allocator both engines use:
  - **cumulative federal ceilings** (29 CFR 870.11(b)(2) and its four illustrations): support up to its
    own percentage, a creditor writ up to the 15 U.S.C. 1673(a) limit (29 CFR 870.10's 30-times-minimum-
    wage floor per pay period), each less what orders with priority already took;
  - **a federal agency order, including a student loan** (31 CFR 285.11(i)): the order's amount up to 15
    percent of disposable *pay*, which is also after health insurance premiums, and behind an order with
    priority at most 25 percent of disposable pay less that order;
  - **a federal tax levy**: no CCPA ceiling (15 U.S.C. 1673(b)(1)(C)); it takes take-home pay above the
    amount IRS Publication 1494 (Rev. 12-2025) exempts for 2026, by the employee's filing status,
    dependents and additional standard deductions (a statement not returned counts as married filing
    separately with none, IRM 5.11.5.4.1), until the amount owed is paid;
  - **priority**: support before other legal process (42 U.S.C. 666(b)(7); 31 CFR 285.11(i)(3)(i)),
    except that a levy goes ahead of support entered after it (26 U.S.C. 6334(a)(8)).
  Approval keeps an earning-row line on its own engine, moves each order's own balance once the run is
  paid, and refuses (409, with each employee's reason) a run whose garnishment facts are missing.
  Employees → **orders** is where a person enters each order and its facts.
- **Refused rather than guessed, by design:** which of two or more non-support orders comes first is
  State law or other federal law (29 CFR 870.1(a)), so the person states it and a check without it is
  refused; how several support orders share a ceiling they exceed together is the work state's law (42
  U.S.C. 666(b)(6)(A)(i)(IV)), so that check is refused until each order's amount is entered as
  allocated; a levy whose statement year is not 2026 is refused, because only the 2026 Publication 1494
  is held. A state's own lower garnishment limit is entered on the order; no state's limits are held.
- **Shipped (v2.4.4, 2026-12-19): void balance restoration and per-order remittance.**
  - Approval snapshots each deduction row's `prior_arrears_cents` (`migrations/004-payroll-garnishment-remittance.sql`), and `POST /runs/:id/void` rolls back every election's `ytd_cents`, `lifetime_cents`, and `arrears_cents` inside the same void transaction (`src-routes/payroll-ledger.ts` `rollbackDeductionBalances`, `computeRestoredBalances`) while writing negated deduction rows on the void run and auditing each rollback (`void-rollback`). The unique void constraint ensures balances can never roll back twice. Proven by approve-then-void round-trips in `tests/payroll-garnishment-remittance.test.mjs` and `tests/payroll-garnishment-remittance-browser.mjs`.
  - `GET /reports/garnishment-remittance` (`src-routes/payroll-reports.ts` `garnishmentRemittance`) and **Reports → Garnishment remittance** list every garnishment order's withheld amounts per pay date with its payee, case number, per-order totals, remaining levy or arrears balance, missing-reference warnings, voided-run exclusion/inclusion toggle, and formula-safe CSV copy; `PUT /employees/:id/deductions/:electionId/order` also persists payee and case-number edits. Clean companies return an empty-and-correct schedule.
- **Shipped (v2.4.23, 2026-12-19): statutory priority waterfall simulator and itemized pay stub / run garnishment breakdowns.**
  - `src-routes/payroll-garnish-waterfall.ts` (`explainGarnishmentWaterfall`, `formatStubGarnishments`) and `POST /employees/:id/orders/preview` let an employer preview the exact statutory priority order (`42 U.S.C. § 666(b)(7)`, `26 U.S.C. § 6334(a)(8)` pre-levy vs. post-levy support, `31 CFR § 285.11(i)` disposable pay after health premiums, `15 U.S.C. § 1673(a)/(b)` cumulative ceilings & `30×` min-wage floor, IRS Pub 1494 Rev. 12-2025 exempt amount), per-order cap headroom, withheld/shortfall amounts, and any `409` approval refusal **before** creating or approving a run, surfaced in **Employees → Garnishment orders → Statutory priority waterfall preview** (zero-`innerHTML`, `>= 44px` phone tap targets).
  - `GET /stub/:runId/:employeeId`, `GET /runs/:id`, and published employee self-service pay stubs (`payroll-self-service.ts`) now include itemized per-order garnishment breakdowns (order type, payee, case number, withheld amount, arrears/cap status) alongside local/SDI/PFML taxes so every pay stub and run register reconciles every deduction transparently. Proven by `tests/payroll-garnish-waterfall.test.mjs` and `tests/payroll-garnish-waterfall-browser.mjs`.
- **Still open, annually:** the Publication 1494 held is 2026's (`PUB1494_BASE`, `PUB1494_PER_DEPENDENT`,
  `PUB1494_ADDITIONAL`, `LEVY_TABLE_YEAR`).
- **Done when:** each new year's Publication 1494 is transcribed from that year's publication when the
  IRS issues it.

## 8. Deposit schedule and due dates

- **Status:** SHIPPED
- **Shipped (v2.2, 2026-08-02):** a depositor status of monthly or semiweekly drives a per-payday
  deposit amount and due date (`src-routes/payroll-calendar.ts`, surfaced through
  `src-routes/payroll-reports.ts`), including the $100,000 next-business-day rule that overrides the
  status, and Pub 15's extra-day-per-legal-holiday allowance for the semiweekly window — which is
  **not** a next-business-day roll and can land later than one.
- **Corrected (v2.4, 2026-11-20): the deposit report did not use the calendar it was credited with.**
  `GET /reports/deposits` rolled a due date off weekends only and tested the $100,000 rule on each
  payday alone. January 2026 liabilities came out due Monday February 16 (Washington's Birthday)
  instead of Tuesday the 17th; a Friday payday before Memorial Day came out due Wednesday instead of
  Thursday; and two paydays adding to $100,000 in one month never triggered the next-day rule. The
  report now goes through `src-routes/payroll-deposits.ts`, which groups paydays by **deposit period**
  (the calendar month, or Wednesday to Friday and Saturday to Tuesday, split where a period spans two
  quarters), takes every due date from the IRS legal-holiday calendar (item 14), makes the One-Day
  test on taxes **accumulated in the period** and starts anew after the day it is met, turns a monthly
  depositor semiweekly from the next day for the rest of the year and the next, and reports the
  $2,500 pay-with-return test per quarter. Sources: 26 CFR 31.6302-1(b), (c) and (f)(4) (eCFR, current
  to 2026-11-18) and Publication 15 (2026), section 11; the tests are built from that publication's
  Spruce Co., Green, Inc., Elm, Inc., Fir Co. and Rose Co. examples and the regulation's Memorial Day
  example.
- **The depositor status is worked out, not guessed:** Settings has a lookback helper that takes the
  four Form 941 line 12 amounts (July 2024 to June 2025 for 2026, or calendar 2024 for a Form 944
  filer) and answers monthly or semiweekly against the $50,000 line. The package holds no payroll
  from the lookback period, so it asks for the amounts. Form 943, 944 and 945 depositors are not
  modelled; the package produces Form 941 only.
- **Shipped (v2.4.5, 2026-12-19): quarterly FUTA ($500 cumulative threshold) and manual EFTPS confirmation ledger.**
  - `GET /reports/deposits` now also computes the **quarterly FUTA deposit schedule** (26 CFR 31.6302(c)-3; Pub 15 §11): quarters where cumulative undeposited FUTA stays at or below `$500` carry forward to the next quarter, and any quarter reaching `> $500` (or Q4 with a remaining balance) rolls its due date off weekends and IRS legal holidays (`futaDepositDue`).
  - Confirm-gated (428) `POST /deposits/confirm` and `DELETE /deposits/confirm/:filingId` record and remove manual EFTPS confirmation numbers against each 941 or FUTA deposit period inside the existing owner-scoped `payroll_filings` table (audited, zero outbound transmission). `GET /reports/deposits` reconciles those confirmations into paid-vs-owed status (`paid`, `partial`, `overdue`, `due-soon`, `upcoming`, `zero`) and summary KPI totals surfaced in **Pay & file → Federal tax deposits** with an accessible confirmation dialog and formula-safe CSV export.
- **Note:** automated outbound EFTPS transmission remains item 12; v2.4.5 records manual confirmations you enter after paying at EFTPS.gov.

## 9. Benefits, accruals, pay rates, payment records, and contractors

- **Status:** SHIPPED
- **Shipped:** multiple pay rates with a weighted regular rate (item 3); payment records with
  direct-deposit splits, check-number uniqueness and the ACH trace numbers a return is matched by
  (items 13 and 15); bank-holiday pay-date shifting (item 14); and imputed group-term life and
  personal vehicle use as earnings codes that are taxed but never paid.
- **Shipped (v2.4.9, 2026-12-19): PTO/sick leave accrual ledger and 1099-NEC contractor payments & annual worksheet.**
  - Forced-RLS `payroll_leave_policies` and `payroll_leave_ledger` (`migrations/006-payroll-leave-and-contractors.sql`, `src-routes/payroll-benefits-1099.ts`, `src-routes/payroll-routes-benefits.ts`) let an operator configure per-hour or per-period PTO/sick/vacation accrual policies with annual accrual and carryover balance caps for W-2 employees, carry balances forward idempotently across paid payroll runs (`POST /leave/sync-run/:runId`), record manual accrual/usage/adjustment entries (`POST /leave/ledger`), keep `payroll_employees.pto_balance_hours` / `sick_balance_hours` synchronized, and export formula-safe CSV from **Reports → PTO & sick leave accrual ledger**.
  - Forced-RLS `payroll_contractor_payments` plus `GET /contractors/1099-nec`, confirm-gated `POST /contractors/payments`, and immutable `POST /contractors/payments/:paymentId/void` record payments exclusively to `worker_type = '1099'` contractors, compute Form 1099-NEC Box 1 Nonemployee Compensation and Box 4 Federal Backup Withholding against the statutory `$600` threshold (`26 U.S.C. § 6041A`) and backup-withholding rule (`26 U.S.C. § 3406`), exclude payment-card disbursements reported on Form 1099-K (`26 U.S.C. § 6050W`), surface missing W-9 TIN/address warnings, and produce empty-and-correct output on a clean company in **Pay & file → Contractor 1099-NEC payments & annual worksheet**.
- **Shipped (v2.4.10, 2026-12-19): employer 401(k) match, employer benefit premiums, and workers' compensation class rates.**
  - Forced-RLS `payroll_employer_benefit_plans` (`migrations/007-payroll-employer-benefits.sql`, `src-routes/payroll-employer-costs.ts`, `src-routes/payroll-routes-employer-costs.ts`) tracks per-employee employer two-tier 401(k) matching formulas (`26 U.S.C. § 401(k)(12)(B)` safe-harbor basic match default), per-period employer benefit premiums, and NCCI workers' compensation class codes/rates per `$100` of subject remuneration (with `NCCI Basic Manual Rule 2-C-2` overtime half-time premium exclusion and experience modification factor).
  - `GET /reports/employer-benefits` and **Reports → Employer benefits, 401(k) match & workers' comp** (`POST/DELETE /employer-benefits/plans`, confirm-gated `428`) roll up annual employer costs per employee and per WC class code with formula-safe CSV copy and empty-and-correct clean-company output. Proven by `tests/payroll-employer-costs.test.mjs` and `tests/payroll-employer-costs-browser.mjs`.

## 10. Money movement and filings

- **Status:** PARTLY SHIPPED
- **Shipped (v2.1, 2026-08-01):** the NACHA PPD ACH file the employer uploads to their OWN bank (with
  a prenote mode for zero-dollar account validation), Form 941 and Form 940 worksheets carrying real
  line numbers and reconciling against the tax actually withheld, and issuable W-2s once identity is
  on file. **oshal computes and produces; the employer's bank and EFTPS execute.**
- **Correction to this item's original premise, kept because it will be proposed again:** the Gusto
  connector is READ-ONLY (`GET /me`, `/companies/{id}/employees`, `/companies/{id}/payrolls`) and was
  never a filing path. More decisively, an embedded payroll provider computes its **own** withholding,
  so delegating would make the verified engine in this package decorative — a UI over someone else's
  payroll. That is why the self-contained direction was chosen.
- **Remainder:** items 11–16 below.
- **Done when:** items 11–16 are each shipped, refused with a recorded reason, or closed; this item
  is their rollup and closes with the last of them.

## 11. Electronic W-2 filing (SSA EFW2)

- **Status:** HUMAN TASK
- **Shipped (v2.2, 2026-08-02) for verified tax years:** `src-routes/payroll-efw2.ts` builds the
  RA/RE/RW/RT/RF submission at 512 fixed positions for tax year 2025, whose Publication 42-007 was
  retrieved in full and whose fields were verified to tile positions 1–512 with no gap or overlap.
  Its RT totals are read back **out of the finished file** rather than compared to the builder's own
  arithmetic. The RW and RT field ORDERS diverge (RW runs Q, C, V, Y, AA, BB, DD, FF; RT runs Q, DD,
  C, sick-pay, V, Y, AA, BB, FF), so a positional loop swaps DD and C and mis-aligns everything after
  them — both maps are keyed by name and a guard asserts it with distinguishable amounts.
- **The block, and it is not a code problem:** `EFW2_VERIFIED_TAX_YEARS` is `[2025]`. Publication
  42-007 for TY2026 could not be retrieved — `https://www.ssa.gov/employer/efw/26efw2.pdf` returns
  HTTP 403 to every automated fetch (WebFetch, curl and PowerShell, multiple user agents). TY2026
  **adds Box 12 codes TT and TP**, which this engine already computes and which have no field
  anywhere in the 2025 layout, so the builder refuses that year **by name** rather than guessing.
  A person with a browser downloads it in ten seconds; no amount of agent effort gets past the edge
  block.
- **Done when:** `26efw2.pdf` is retrieved, its layout is added to `EFW2_VERIFIED_TAX_YEARS` with the
  TT and TP money-field positions cited to that document, and a generated file is validated through
  AccuWage Online — itself a human step, an SSA web tool rather than an API.

## 12. Enrolled filing and payment rails — EFTPS deposits and 941 e-file

- **Status:** OPEN
- **Today:** the deposit schedule (item 8) and the 941 worksheet (item 10) both exist. **Nothing
  transmits.** There is no e-file and no EFTPS enrolment.
- **Why deferred:** both need an enrolment and credentials a human completes, and the worksheet
  already tells an employer exactly what to pay and by when. This is the one item in the group that
  is not a code problem.
- **Done when:** a deposit is initiated through an enrolled channel and its confirmation number is
  recorded against the obligation, so the deposit report shows paid-versus-owed rather than
  owed-only — with the credential resolved per request, used outbound, and never logged, stored in
  the clear, or returned.

## 13. ACH returns and notifications of change

- **Status:** SHIPPED
- **Shipped (v2.2, 2026-08-02):** `src-routes/payroll-ach-returns.ts` parses the file the bank hands
  back. A **return** (R02 account closed, R03 no account) marks that person unpaid with the statutory
  consequence attached; a **notification of change** means the opposite — the money arrived and the
  bank is correcting the details for next time. Treating an NOC as a failure is a common and
  expensive mistake, so it is asserted in both directions. Applying a correction to an employee's
  account is confirm-gated and re-validates the ABA check digit.
- **The prerequisite this uncovered:** `buildAchFile` assigned each entry a trace number and threw it
  away, and a return identifies its entry ONLY by that original trace — so there was nothing to match
  against. The builder now returns the traces and the ACH route persists them. **Runs whose ACH file
  was generated before v2.2 have no stored trace and must be matched by hand**; the settlement view
  reports that count rather than hiding it.
- **Provenance, stated in the module rather than implied away:** the Nacha Operating Rules are
  paywalled and were never read. The addenda 98/99 layouts are reconstructed from concurring
  secondary sources — a Nacha-member education deck, moov-io/ach's parser source, and a real
  bank-produced return file. The package **parses only** and never originates a return, dishonour or
  reversal, which is the safe direction at that level of confidence.

## 14. Bank-holiday calendars

- **Status:** PARTLY SHIPPED
- **Shipped (v2.2, 2026-08-02):** `src-routes/payroll-calendar.ts` drives both the pay-date shift and
  the deposit due date, chaining through consecutive closures, with the reason shown.
- **The finding that mattered: ONE holiday list is a bug — there are TWO calendars.** The Federal
  Reserve decides whether money moves; the IRS decides when a deposit is due, and they disagree. A
  holiday falling on a SATURDAY costs the Fed nothing (Reserve Banks stay open the preceding Friday)
  while the IRS observes it on that Friday. DC Emancipation Day is an IRS legal holiday the Fed does
  not observe at all. Friday 2026-07-03 is both at once: banks open, payroll funds, deposit deadline
  moves. A single shared `isHoliday()` gets one of the two wrong, silently.
- **Shipped (v2.4, 2026-11-20): both calendars are transcribed tables with the years they hold.**
  The Federal Reserve calendar is the Board's K.8 schedule for 2026 to 2030 (last update July 8,
  2026), row for row with its own Saturday and Sunday footnote markers. The IRS calendar is the
  twelve-line list in Publication 15 (2026), section 11, plus the thirteen-line 2027 list from the
  IRS **early-release draft** of Publication 15 (2027) dated October 15, 2026. A draft is marked
  "not for filing", so the 2027 list is returned with `verified: false` and its basis named. The
  observance rules (5 U.S.C. 6103(a) for K.8, D.C. Code 28-2701 for the IRS lists) are kept only as
  cross-checks the tests run against the tables.
- **What changed in behaviour:** a date in a year a table does not hold is **refused by name**
  (`CalendarCoverageError`, a 422 in words on every route) where it used to be computed from the
  rules and flagged. A due date reports unverified when either the payday's year or the due date's
  year is unverified, so a December 2026 payday due in January 2027 says so. And two defects closed:
  creating a run shifted a pay date off a weekend only, so a pay date on a Reserve Bank holiday
  (Christmas Friday 2026) was kept and would not have funded; and a pay date outside the tax year
  surfaced as a 500 from the first line. Run creation now uses the Federal Reserve calendar and
  answers with the reason, and the tax-year refusal is a 422 in words.
- **Shipped (v2.4.5, 2026-12-19): full-year dual-calendar payday schedule preview.**
  - `buildPaydayCalendar` (`src-routes/payroll-calendar.ts`) and `GET /calendar/schedule` preview an entire calendar year's paydays for weekly, biweekly, semimonthly, or monthly schedules across **both** calendars at once: each row shows the scheduled payday, the Federal Reserve K.8 funded pay date (shifted earlier with reason when Reserve Banks are closed), the IRS Pub 15 deposit due date with holiday extensions, and an explicit badge on dates where the two calendars diverge (such as Friday `2026-07-03`, when Reserve Banks stay open while the IRS observes Independence Day). Surfaced in **Settlement → Banking calendar** (`Preview year paydays`) with formula-safe CSV copy.
- **Still open, annually:** `IRS_HOLIDAYS_VERIFIED_THROUGH` is 2026. On 2026-11-20 the final
  Publication 15 (2027) had not been published (`irs.gov/pub/irs-pdf/p15.pdf` was still the 2026
  edition), so the 2027 list could only be read from the draft. No IRS list is held for 2028 or
  later, and K.8 prints no year after 2030.
- **Done when:** each new tax year's Pub 15 legal-holiday list is transcribed from that year's
  **final** publication and `IRS_HOLIDAYS_VERIFIED_THROUGH` moves with it (for 2027: compare the
  thirteen lines with the final Publication 15 (2027), set the list's basis to `publication` and move
  the constant), and each new K.8 column is added when the Board publishes it. Re-read the document
  rather than trusting the cross-check rule.

## 15. Check printing, and the MICR line that is refused

- **Status:** PARTLY SHIPPED
- **Shipped (v2.2, 2026-08-02):** `src-routes/payroll-checks.ts` produces numbering from an atomic
  single-statement sequence that cannot reissue a number, the printable check with the amount in
  words, and the six-month staleness legend from UCC § 4-404's actual text.
- **Refusal:** **no MICR line is generated, ever.** ANSI X9.100-160-1 governs the MICR band and is
  paywalled, and every obtainable vendor source contradicts the others — 62 versus 65 character
  positions; the EPC field at "either, but not both, positions 44 or 45" versus "position 44–45"; the
  auxiliary on-us field starting at 44 versus 45; and one manual describing the on-us field as
  "positions 13-32" and "nineteen spaces" in consecutive sentences. A line one position out is
  rejected by a reader-sorter or posted to the wrong account, and the band needs magnetic toner no
  software supplies. Checks print onto the bank-encoded stock small employers already buy.
- **Done when (if ever):** someone buys ANSI X9.100-160-1 and X9.100-20, the field positions are
  cited from the standard rather than from vendors, and a printed sample is accepted by a real
  reader-sorter. Until a paid-for standard is in hand this stays refused — do NOT "fix" it by picking
  whichever vendor number appears most often.

## 16. State quarterly returns, starting with Florida RT-6

- **Status:** SHIPPED
- **Shipped (v2.2, 2026-08-02):** `src-routes/payroll-rt6.ts` produces every line from the same
  ledger and reconciles against the reemployment tax actually accrued, following the 941 pattern. The
  $7,000 base is applied per employee per calendar year with the quarterly year-to-date carry — the
  same trap as FUTA, where a company-wide shortcut understates the exclusion badly.
- **Why Florida was first:** the "never outrun correctness" rule. Florida levies no wage income tax,
  so there is no withholding table to be wrong about — it is the one state whose return can be
  trusted before the tables are.
- **Two deliberate omissions:** it does not generate the payment coupon's OCR scanline (no retrieved
  document describes that string's structure or check digit, and a wrong one misroutes a payment),
  and it does not roll the penalty-after date off a weekend (Florida's rule for that appears in none
  of the department's documents, and the IRS calendar is the wrong authority for a state deadline —
  it includes DC Emancipation Day).
- **Shipped (v2.4.7, 2026-12-19): Line 1 monthly headcount, installment plan, late calculator, RT-6A CSV, and filing confirmation ledger.**
  - `GET /forms/rt6` now returns **Line 1 monthly covered employment** (`rt6MonthlyEmployment`: distinct employees paid for payroll periods including the 12th of each month in the quarter), the **Q1–Q3 quarterly installment schedule** (`buildRt6InstallmentPlan`, splitting tax evenly and reconciling Line 9a with the $5 Line 8 fee while refusing Q4 installments with a warning), and any recorded manual confirmation from `payroll_filings`.
  - Confirm-gated (428), audited `POST /forms/rt6/record` and `DELETE /forms/rt6/record/:filingId` record and remove manual Florida DOR RT-6 filing confirmations inside the existing owner-scoped `payroll_filings` table (zero outbound transmission). **Pay & file → Tax forms → FL RT-6** adds `RT-6 filed on` (interactive `$25`/30-day late penalty and 11% daily-factor interest), `RT-6 installments ($5 fee)`, Line 1 monthly headcount table, installment schedule table, formula-safe RT-6A CSV copy, and an accessible confirmation dialog.
- **Shipped (v2.4.20–v2.4.21, 2026-12-19): Multi-state quarterly returns for CA, TX, NY, PA, IL, OH, GA, NC, MI, and NJ (top 11 US states alongside Florida RT-6).**
  - `src-routes/payroll-state-quarterly.ts` and `GET /forms/state-quarterly` (plus confirm-gated `POST/DELETE /forms/state-quarterly/record` in existing owner-RLS `payroll_filings`) generate quarterly SUTA & withholding worksheets with per-employee YTD carry-forward wage base capping, monthly 12th-of-month covered employment filtered strictly to each state's employees, withholding/SDI/TDI/FLI/municipal reconciliation, formula-safe CSV copy, and empty-and-correct clean-tenant output across ten additional verified states: **California** (`EDD Form DE 9 & DE 9C`, `$7,000` UI/ETT base, `0.1%` ETT, `1.30%` uncapped SB 951 SDI reconciliation, CA PIT), **Texas** (`TWC Form C-3`, `$9,000` SUTA base), **New York** (`Form NYS-45`, `$17,600` 2026 UI base per NY Labor Law § 518, `0.075%` non-FUTA-creditable Re-employment Service Fund Line 5, Part B NYS/NYC/Yonkers withholding split), **Pennsylvania** (`Form UC-2/UC-2A & REV-1667`, `$10,000` employer base, `0.07%` uncapped 2026 employee UC withholding per 43 P.S. § 781.4, `3.07%` PIT reconciliation), **Illinois** (`IDES Form UI-3/40 & IDOR Form IL-941`, `$14,250` 2026 UI base per 820 ILCS 405/235), **Ohio** (`ODJFS Form JFS-20125 & IT 501`, `$9,000` base + OH municipal withholding), **Georgia** (`GDOL Form DOL-4N & Form G-7`, `$9,500` base), **North Carolina** (`DES Form NCUI 101 & Form NC-5`, `$34,200` 2026 base per N.C.G.S. § 96-9.3), **Michigan** (`UIA Form UIA 1028 & Form 5080`, `$9,000` standard non-delinquent base + Detroit withholding), and **New Jersey** (`Form NJ-927 & WR-30`, `$44,800` 2026 UI/WF/SWF base, `0.425%` worker UI/WF/SWF, and TDI/FLI reconciliation).
- **Shipped (v2.4.24, 2026-12-19): Multi-state quarterly returns expanded to the Top 21 US states (+10 primary-source verified 2026 states: VA, WA, AZ, MA, TN, IN, MD, MO, WI, and CO).**
  - Extracted `STATE_QUARTERLY_SPECS` into `src-routes/payroll-state-quarterly-specs.ts` and added **Virginia** (`VEC Form FC-20/FC-21 & VA-5`, `$8,000` base per Va. Code § 60.2-229), **Washington** (`ESD Form EMS 5208A/5208B`, `$78,200` 2026 base per RCW 50.24.010 + `WA_PFML` & `WA_CARES` LTC reconciliation), **Arizona** (`DES Form UC-018/UC-020 & A1-QRT`, `$8,000` base per A.R.S. § 23-622), **Massachusetts** (`MA DUA Quarterly`, `$15,000` base per M.G.L. c. 151A, § 14 + `0.056%` Workforce Training Fund + `M-941` + `MA_PFML`), **Tennessee** (`TDLWD Form LB-0456/LB-0851`, `$7,000` base per T.C.A. § 50-7-213, no wage income tax), **Indiana** (`DWD Form UC-1/UC-5A & WH-1`, `$9,500` base per IC § 22-4-4-2 + `IN_*` county LIT), **Maryland** (`MD DOL Form OUI 15 & MW506`, `$8,500` base per Md. Lab. & Emp. Code § 8-607 + `MD_*` county tax), **Missouri** (`DOLIR Form MODES-4 & MO-941`, `$9,000` base, `2.376%` new employer per RSMo § 288.036), **Wisconsin** (`WI DWD Form UCT-101 & WT-6`, `$14,000` base per Wis. Stat. § 108.02(26)), and **Colorado** (`CDLE Form UITR-1, FAMLI & DR 1094`, `$30,600` 2026 base per C.R.S. § 8-70-103 + `CO_FAMLI`).
- **Shipped (v2.4.25, 2026-12-19): Multi-state quarterly returns expanded to the Top 36 US states (+15 primary-source verified 2026 states: MN, SC, AL, LA, KY, OR, OK, CT, UT, IA, NV, AR, MS, KS, and NM).**
  - Added `src-routes/payroll-state-quarterly-specs-b.ts` with **Minnesota** (`MN UI`, `$44,000` base + `MN_PFML` 2026 Paid Leave `0.88%` total / `0.44%` max employee), **South Carolina** (`UCE-120 & WH-1605`, `$14,000` base + `0.06%` DACA), **Alabama** (`UC-CR-4 & A-1`, `$8,000` base), **Louisiana** (`LDOL-ES4 & L-1`, `$7,000` base), **Kentucky** (`UI-3 & K-1`, `$12,000` base + `KY_*` local occupational tax tie-out), **Oregon** (`Form OQ/132`, `$56,700` base + `OR_PFML` / `OR_PAID_LEAVE`), **Oklahoma** (`OES-3 & WTH-10001`, `$25,000` base), **Connecticut** (`UC-2/UC-5A & CT-941`, `$27,000` base + `CT_PFML`), **Utah** (`Form 33H & TC-941`, `$50,700` base), **Iowa** (`Form 65-5300 & 44-095`, **`$20,400`** 2026 SF 607 base & Table D), **Nevada** (`Form NUCS-4072`, `$43,700` base + `0.05%` CEP, no wage income tax), **Arkansas** (`DWS-ARK-209B & AR941M`, `$7,000` base), **Mississippi** (`UI-2/UI-3 & 89-105`, `$14,000` base), **Kansas** (`K-CNS-100 & KW-5`, `$15,100` base), and **New Mexico** (`ES-903A & TRD-41414`, `$34,800` base).
- **Shipped (v2.4.26, 2026-12-19): Complete ALL 50 US states + DC (`51/51` jurisdictions) quarterly SUTA & withholding returns (+15 final verified 2026 jurisdictions: NE, ID, WV, HI, NH, ME, MT, RI, DE, SD, ND, AK, DC, VT, and WY).**
  - Added `src-routes/payroll-state-quarterly-specs-c.ts` with **Nebraska** (`UI-11T/UI-11W & 941N`, `$9,000` standard / `$24,000` Cat 20), **Idaho** (`TAX020/TAX026 & 910`, `$58,300` base), **West Virginia** (`WVUC-A-154 & WV/IT-101Q`, `$9,500` base), **Hawaii** (`UC-B6, HW-14 & HI_TDI`, `$64,500` Schedule C base + `0.50%` TDI max `$7.50/wk`), **New Hampshire** (`DES 200`, `$14,000` base, no wage income tax), **Maine** (`ME UC-1, 941ME & ME_PFML`, `$12,000` Schedule A base + `0.50%` PFML), **Montana** (`UI-5 & MW-1`, `$47,300` base), **Rhode Island** (`TX-17 & RI-941`, `$30,800`/`$32,300` base + `RI_TDI` `1.10%` on `$100,000`), **Delaware** (`UC-8/UC-8A, W1Q & DE_PFML`, `$14,500` 2026 phase-in base + `0.40%` PFML), **South Dakota** (`Form 21`, `$15,000` base, no wage income tax), **North Dakota** (`SFN 41263 & Form 306`, `$46,600` base), **Alaska** (`TQ01C`, `$54,200` base + `0.50%` employee-paid SUTA max `$271.00/yr`, no wage income tax), **District of Columbia** (`UC-30, FR-900Q & DC PFL`, `$9,000` UI base + `0.75%` employer-only DC Paid Family Leave on uncapped gross wages), **Vermont** (`C-101 & WHT-436`, `$15,400` base), and **Wyoming** (`WYO-056/WYO-078`, `$33,800` base, no wage income tax). Also added `HI_TDI`, `RI_TDI`, `ME_PFML`, `DE_PFML`, and `MN_PFML` to `src-routes/payroll-local-tax.ts` (`35` verified 2026 local/SDI/PFML rules). Surfaced across all 50 states/DC in **Pay & file → Tax forms → State quarterly return** (alongside **FL RT-6**) and proven by `tests/payroll-state-quarterly.test.mjs`, `tests/payroll-local-tax.test.mjs`, and `tests/payroll-state-quarterly-browser.mjs`.
- **Shipped (v2.4.27, 2026-12-19): Annual Employer Tax Reconciliation (IRS/SSA CAWR Form 941 Q1–Q4 vs. W-3 + Form 940 FUTA Credit Reduction + 51-Jurisdiction Annual Roll-Up) & `state_code` SQL schema parity.**
  - Added `src-routes/payroll-annual-reconciliation.ts`, `GET /forms/annual-reconciliation`, native `GET`/`HEAD` `GET /forms/annual-reconciliation/csv` (`Content-Disposition: attachment`, formula-injection-safe CSV), and the zero-`innerHTML` **Pay & file → Tax forms → Annual reconciliation** workbench reconciling all 4 quarters of Form 941 against Form W-3 Boxes 1–7 (IRS Pub. 15 § 12 CAWR), Form 940 FUTA including Schedule A credit reduction, and every active US state/DC (all 51/51 jurisdictions) with per-employee YTD carry-forward wage bases, statutory add-ons, recorded filing confirmation counts, non-silent warnings for unverified/unassigned states, and clean-tenant `$0.00` output. Also aligned `payroll-state-quarterly.ts` and `payroll-self-service.ts` strictly to canonical `payroll_employees.state_code` (`migrations/001-payroll.sql`). Proven by `tests/payroll-annual-reconciliation.test.mjs` and `tests/payroll-annual-reconciliation-browser.mjs`.
- **Done when (annual):** update each jurisdiction's indexed UI wage base and statutory TDI/PFML parameters when state agencies publish next year's notices.
