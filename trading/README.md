1.62.11: Download report and Download execution CSV now save a file when Trading is open inside Open Swarm, as they already did in a tab of its own; before, nothing was saved and nothing was said. The browser saves the file from Trading's own private link, after Trading has checked that the file matches the report or history on screen. The execution file is read again for your own account only and is never kept in a cache. If the file cannot be prepared, the page says so in words instead of claiming a download. Nothing places an order.

1.62.10: A paper pass refuses a time slot older than the passes it keeps, so a pass that arrives hours late can never run a second time for a slot whose record was cleared. A replay of three sessions of strategy passes, with and without the 1.62.9 clearing, gives the same result on every pass. Nothing any strategy or paper account decides changes.

1.62.9: Trading reads less of its own records in the background, with the same results. In the evening the Quant desk chose which companies' SEC details to refresh by reading every saved company and fund record twice a minute; it now reads one short summary of when each was last read and picks exactly the same names. Paper accounts keep their latest 100 passes instead of every pass since they started (screens and strategies only ever read the latest 20), so each paper pass reads far fewer rows. Nothing any strategy or paper account decides changes.

1.62.8: A strategy that borrows can no longer be assigned to an account that cannot borrow. A strategy set above 100% gross exposure could be assigned to a cash or retirement account, although its backtest, research review and planning preview are all refused there; it could never trade, but the account showed it as its strategy. Assigning one now gives the same reason the backtest gives: borrowing scenarios require a confirmed taxable margin account. If an account already has such a strategy, saving it with that strategy kept says why and what to do (choose a strategy at or under 100%, remove it, or confirm the account as taxable margin); the existing assignment is never changed for you. Daily strategies keep their own account rules.

1.62.7: The concierge can read your saved strategies again. Asked about saved strategies, it answered that the strategy lookup failed because the reply was too large to read: the lookup returned every saved strategy and every backtest with full copies of the strategy and the account inside each one, more than the 64 KB a bot is shown of one answer. The lookup now gives the concierge one row per saved strategy with every setting you chose, the newest 20 backtests' results, the presets' fixed settings in full and the strategy each account runs, always within what a bot can read; if your records outgrow it, it says what it left out. A new lookup reads one strategy in full with all of its backtests. The Strategies screens read the same records as before, unchanged. Read only: nothing is saved, assigned or traded.

1.62.4: Continuity execution has its own versioned approval boundary. Version one keeps its exact existing order code and approved behavior; the candidate version two uses separate owner-scoped goals and cycle records to account for filled work, price changes, settled cash and protective exits. It refuses execution without matching explicit native version-two admission. Installing this release adopts no existing account, changes no approval and starts no schedule. The current portfolio, quant library and review screens are preserved.

1.62.2: The quant names the library source it used. When it explains an idea with a passage from the quant library, the answer now ends with a source line taken from that passage: the title, the authors and the year, the link, and, for our summaries of copyrighted papers, that the source is a summary. Before, on the local model (bot-fast), answers named their source only some of the time. Research only.

1.62.1: Asking the concierge about options always checks your options. A question such as "what implied volatility are AAPL options pricing?" now always reads your option chain first, and the concierge says plainly when there is no Schwab login to read it from; before, it sometimes answered without looking. Also a correction: the 1.61.3 note said Trading keeps a stock's archived prices for ten minutes so the next question about it is quicker. That never happened, because Trading answers each of your quant questions in a fresh process and the kept prices were gone before the next question. The unused keeping is removed. Each stock answer without Schwab reads the World archive, which usually takes about a quarter of a second and up to about two seconds after a quiet spell.

1.62.0: The quant has a finance library. When it explains one of the fifty ideas, the engine now hands the trading concierge passages from the quant library that Print Inbox files: openly licensed texts (QuantEcon lectures, Wikipedia articles, and research papers under CC BY) and our own summaries of the classic papers and books it cannot store (Markowitz, Black-Scholes, Kelly, Fama-French, Avellaneda-Stoikov and the rest). It cites the passage it used: title, authors, year, licence, link and section or page, and it says when a passage is a summary. Books you file "Private to me" in Print Inbox reach it the same way, for you only. It needs the kernel release that lets Trades read a shelf (K1). Research only.

1.61.3: The concierge picks the right quant tool again. Asked about a stock (its Sharpe ratio, whether it trends), the concierge had sometimes started the Quant desk's own run instead of analyzing the stock, and for a market-maker question with numbers it explained the idea without working the numbers. The desk's Run now is now only for refreshing the desk's list, and an explanation is always followed by the tool that does the math.

1.61.2: The Treasury bill rate loads, and the Quant desk never waits on an outside website. The Treasury's website did not answer the way the quant identified itself; it answers the plain name in half a second. And when a website takes the call and never answers, the desk now gives up after 1.5 seconds for real: the kernel ends the read when the desk asks it to (before, it held the read for 20 seconds, which held up all of Trading). On a kernel that cannot end a read early yet, the desk does not read these sources at all and every answer says so.

1.61.1: Quant answers never wait on an outside website. In 1.61.0 a risk question could take 20 seconds when the rate's source did not answer, and because Trading answers one request at a time that wait held up everything else, the stop watcher included. Now a quant answer uses only the reference data already kept for you and says plainly when a piece is not there yet; the Quant desk's own runs (Run now, and the nightly job) fetch it, one piece at a time, giving up after 1.5 seconds. The Treasury bill rate now comes straight from the U.S. Treasury's daily bill rates. Asking the concierge what an idea means now always starts with its explanation tool.

1.61.0: The quant uses real reference data. Factor questions now run the official Fama-French three factors as Kenneth R. French publishes them (daily, from his data library at Dartmouth) beside the ETF stand-ins, and say which is which and up to what date. Sharpe ratios, the CAPM, the efficient frontier, Kelly and option parity use the latest 3-month Treasury bill rate (the Federal Reserve's DTB3, via FRED) unless you give a rate, and name it with its date. Both are read at most weekly and daily, kept for you, and credited in every answer that uses them; if a source cannot be read, the answer says so instead of making a number up. A new option view reads your own Schwab option chain (with the kernel release that adds the chain read): the implied volatility and expected move for the nearest expirations, the volatility smile, put-call parity and the market's Greeks, against how much the stock has really been moving. With no Schwab connection it says there is no chain to show. Research only.

1.60.0: The quant's toolkit. Ask the trading concierge about any of the fifty ideas Roger named, from expected value and the Sharpe ratio to GARCH, risk parity, Black-Litterman, option pricing, market makers and the Kalman filter, and it explains it in plain words and applies it with a tool: one stock's risk, behavior, volatility, trading cost or factor exposure; several stocks as a portfolio; two as a statistical-arbitrage pair; a Monte Carlo of where a stock could end; the Quant desk's own backtests checked for overfitting; or the same math on numbers you give it (an option's price and Greeks, a Kelly bet size, a value at risk). With a Schwab login it uses your own daily prices; without one it uses the World archive's recorded prices and says they are archived, not official closes, and what a short history cannot support. The order book beyond the best bid and ask and live option chains are not read, and the Fama-French factors are ETF stand-ins; the concierge says so. Research only: nothing here reaches an account, a strategy or an order.

1.59.0: Groundwork for the quant's toolkit. Roger asked that the quant know and be able to use fifty named ideas, from expected value and the bell curve to option pricing, GARCH, risk parity, backtest overfitting, market makers and the Kalman filter. This release adds the math behind them as one tested library (routes/quant/math): statistics and returns, present value, the Sharpe ratio and volatility drag, regressions with honest errors, Black-Scholes, the Greeks, binomial trees and implied volatility, GARCH and GJR-GARCH, the efficient frontier, risk parity, Black-Litterman and Kelly, value at risk for fat tails, random-walk, mean-reversion and cointegration tests, a Kalman hedge ratio, Monte Carlo and the bootstrap, the deflated Sharpe ratio and the probability of backtest overfitting, spread and market-impact models, and factor models. Each piece is checked against textbook or published values. Nothing on screen changes yet and no tool calls it yet: the next release puts it to work on real stocks. It reads no prices, accounts or orders.

1.58.1: On an account's details page, a holding's price against the comparison symbol (SPY unless you choose another) is drawn again. The page asked for its daily prices at an address Trading does not serve, so the chart always said "Price comparison unavailable"; it now reads them where the account value comparison already reads them.

1.58.0: Intelligent Trades opens on a portfolio overview. The total of the connected accounts shows its value, today's change and the change over a chosen range (1W, 1M, 3M, YTD, 1Y or All), with the value over time and the daily change bars under it, green up and red down; a day with no recorded value is left blank and the bars are labelled change in value, deposits and withdrawals included. One card per account shows its value, day change, a small trendline with its daily bars and its running or parked chip, and opens the account's details. One chart compares each account's percent change with the S&P 500 (SPY) and Treasury bills (BIL), and one sortable table lists the holdings across accounts. Under "Is it trading?" and on each card, an account's approval shows when it ends; when that is within 14 days, or before the account's next trade, it says so plainly ("Approval ends Nov 30, before the Dec 1 trade.") with a link to Strategy settings and approval, where it is renewed. An account's details page draws its recorded value history with daily change bars from the same recorded values; it said "Account history could not be read" before, because its read tried to save first. The 1.57.0 cards that say whether each account is trading are unchanged on their own tab, Trading status, which one line on the overview opens. The overview reads recorded daily values (GET /api/trading/paper/values, one SELECT) and the daily prices the charts already read; it changes nothing.

1.57.1: Review blockers goes visibly to what is holding the allocation up. Before, with the account's evidence section already open, the button focused that section's heading and nothing on screen moved, and the section never said which holdings were blocking. Now the section leads with "Holding up the allocation": exactly the holdings the watcher's last check names, each with its reason in plain words and what you can do (for example, a stale price is read again on the next watcher check; a sale held by a protective order waits for that order, listed under Watcher evidence & submitted orders). When the record does not name a holding, the page says so. Those holdings are marked Blocker in the targets table. Every next step (Review blockers, Review last check, Review recorded orders, See targets and holdings, Review setup) scrolls its own content into view and gives it a visible focus, whether its section was open or closed. Presentation only: no order, strategy, approval, allocation, watcher, schedule or route changed, and no button resolves a blocker.

1.57.0: The Accounts screen answers three questions first, from saved records: is each account running or parked and in what, what did it do today, and why did its value move. One card per account shows its state (running, needs you, not running, stopped, watching only, not set up or unknown), how much of the strategy's saved plan is in its fallback fund (parked, mostly parked or partly parked) with the strategy's own rule, today's orders and fills, and the change in value since the last earlier record as two parts that add up. Every part names its source and the time of its record, and a figure the records cannot support reads Unknown. A paper card says its value counts prices only: the interest and dividends a fund pays are not added. Each card has one button, which opens the existing screen for its next step; nothing on the first screen can change an order, a strategy, an approval or a job. The former landing (balances, holdings and positions across accounts) is one closed section, "Balances and holdings, read from your broker now". The watchlist is on Research and the connected-login list is in Settings. The screen no longer waits for the broker to paint, and opening it no longer starts the account status read. Strategy, approval, schedule and order behavior is unchanged.

1.56.0: The selected connected account leads with its recorded outcome and one next step: Review blockers, Review last check, Review setup, Review recorded orders, or See targets and holdings. These buttons open saved evidence or existing settings. The latest attempt and the retained submitted count each show their own date; an unavailable count stays Unknown. Strategy settings, approval terms and research sit in a disclosure. Deactivate strategy stays directly available. Existing strategy, confirmation, schedule and order behavior is preserved.

1.53.5: Account strategy pages save validated daily models alongside whole-share monthly models, report failed daily backtest validation immediately, and keep default research windows at least 252 NYSE sessions within the 370-day bound without changing `orderAuthority`. Monthly presets load with whole-share defaults, and local paper account cards expose direct saved-strategy assignment and clearing. No account is armed by installation.

1.53.4: Quant responses stay with the view that requested them. Leaving the desk stops further manual run passes and discards late reviews; returning releases the old run button. Account details retain render, detached-host, request and selected-holding protection. Saved strategies and schedules are unchanged.

1.53.3: Forward paper runs use the daily replay’s costed sizing, turnover, saved stop state and next-session retirement settlement. Decisions and risk state commit with fills so an interrupted metadata save cannot duplicate a session. Paper history uses the native extended request; film rendering loads only for film routes.

1.53.2: Daily activation and renewal reviews use the same account cost basis, saved trailing stops and completed-session decision as scheduled execution.

1.53.1: Strategy tools describe the saved daily presets and require passing daily validation; the backtest tool timeout covers its bounded history request.

1.53.0: Saved daily stock execution and historical replay through the native trading tool protocol. Native daily mandate support is required for activation; an older monthly-only service cannot approve or execute this model. No account is migrated or armed by installation.

Daily stock model: `quant-stock-daily` persists an explicitly selected equity universe (up to the native tool’s twenty-symbol bound) and a named Quant price signal. The application saves, backtests, assigns, monitors and submits through its existing native tool routes. Runtime and replay share the Quant desk factor definitions. The default signal is momentum; the model is price-based and does not back-project today’s fundamentals, news or industry classifications. Retirement uses its separate cash-funded model. Synthetic broker route acceptance demonstrates the workflow; it is not real-money performance evidence.

1.52.1: The stock Quant proposal uses the actual published price signal and its matching historical comparison. A failed or missing signal cannot fall back to the composite and propose replacements. Each account shows its saved execution mode, observation and monthly-versus-daily mismatch; this is not a verification of live authority. Older proposal target lists require refresh. Daily stock execution is provided by the separately saved model described above and requires the matching native daily release.

1.52.0: Separate database-backed daily ETF models for taxable margin and cash retirement accounts. Their exact account and capital require a passing costed, second-half and stressed backtest before a daily native mandate can be reviewed. Failed validation remains blocked. Existing monthly approvals are retained; fractional residuals remain valued. The separate Quant stock-quality proposal remains unvalidated and unarmed.

1.51.6: Research → Quant desk can build and restore a daily Quant strategy proposal for review. It uses the owner’s completed-session ranking and measured accounts, states selection and concentration rules, proposes daily reassessment and next-session re-entry, and records the exact snapshot in the database. It creates no account assignment, mandate, schedule or order. The existing signal history verdict stays visible; this exact daily strategy has no completed backtest or forward paper record and cannot activate live trading.

Account strategy pages now name the account’s actual execution state and show confirmed broker executions with timestamps and order IDs. A reconciled protective sale counts toward an outstanding allocation reduction, and independent remaining actions can continue; a stopped instrument is not immediately repurchased from the same old signal.

Kernel f10e9db9 and later keep active strategy and protection configuration effective across package releases. Draft activation reviews still require their reviewed source; saved account/model, expiry, cash, capital, turnover and order limits remain enforced. Deploy that kernel before this release changes the live order modules.

1.51.2: the daily report, the Quant desk and the Futures study start by themselves when a person uses Trading, with no money to spend. Paused or removed jobs stay off. The moving-stop watcher, which can place real orders, still waits for the person.

1.49.0: the Quant desk surfaces the beaten-down names. A new **deep dip** price signal ranks the furthest falls from the 52-week high and takes its place in the history test, so ten years of prices say whether buying the biggest fallers ever worked (the published research on the 52-week high found the opposite; the verdict, not the hypothesis, decides). A new **quality dip** ranking answers "a legitimate company just took a 25% hit": at least 25% below its 52-week high, yet profitable with growing revenue in its latest annual SEC filing, deepest fall first. Its filing inputs are only known today, so like Profitable growth it is judged by the forward scoreboard alone. Both join **Rank by** on the Quant desk, the concierge's list answer carries tonight's quality-dip candidates, and every pick is graded against SPY at 5, 21 and 63 sessions. Still research only: a candidate list, never a buy instruction.

1.48.3: the Quant desk's industry names fit what they hold, and JPMorgan keeps its industry.

1.48.2: the Quant desk's history test says plainly that missing failed companies flatter every signal, whether or not the list beat SPY.

1.48.1: a Quant desk read that fails gets a second try once the sweep ends, so a name is not left out because the connection refreshed while it was being read. The history test says how many stocks it could choose from.

1.48.0: the Quant desk assesses about 3,400 names instead of about 200: the 3,000 largest US-listed companies, every name members of Congress have disclosed trading since March 2024, and themes such as gold and silver, copper, steel, uranium, lithium, coal, crypto stocks and funds. A stock must trade at least $5 million a day to be ranked, today and in each month of the history test. The screen reads the list a page at a time with a group filter, a search box and a summary of each industry and theme. Passes are now 12 seconds, once a minute, so the rest of Trading stays quick while it reads.

1.47.5: the Quant desk's buttons say what they did, the state line shows the nightly job's real status and next run, and Run now says when there is nothing new to score.

1.47.4: activating live trading or watcher exits also starts the watcher job they depend on, and opening the page restarts one the kernel suspended while an approval is active. A job you deactivated on purpose stays off.

1.47.2: the Quant desk measures the average stock and the momentum leaders next to SPY, since an index can sit near its high while what led it collapses. A strong rank far below its 52-week high carries a caution.

1.47.1: a Quant desk signal must beat the list both as it stands and without the biggest 20% of eventual winners to read **Holds up**; passing only with them in reads **Promising**, because a list of today's survivors inflates exactly that kind of signal. The list is led by the signal with the best evidence, and you can rank by any other.

1.47.0 adds the **Quant desk** (Research, Quant desk). After each close it reads up to about eleven years of daily prices from your Schwab login and scores a broad list of stocks on fixed, published signals: momentum, moving-average trend, nearness to the 52-week high, low volatility and one-month reversal, plus SEC filings and Congress disclosures. It publishes a ranked list with reasons and cautions, where your holdings rank, and how the market looks. Two records say whether any of it works: a **history test** of each signal's top ten stocks every month after costs, judged against the same list's average because a list of today's survivors flatters any comparison with SPY; and a **forward scoreboard** of every pick, recorded before its outcome and graded against SPY after 5, 21 and 63 sessions. Research only: it holds no order path, and its tools never touch an account. Turn it on with **Turn on nightly scoring** or ask the concierge. Validation: `node --test tests/native-quant-desk.test.js tests/native-quant-desk-browser.test.js`.

1.46.1: a strategy on paper needs a year of daily prices, which come from your connected Schwab login (read-only), the same as a backtest. Putting a strategy on a paper account now works out its current targets right away and shows them, or says plainly why it cannot.

1.46.0 runs saved strategies on paper. Ask the concierge for a strategy: it agrees the assets and weights with you, saves it, creates a paper account and puts the strategy into use there (`trading_paper_strategy`). From the next scheduled pass of an open market the account is rebalanced in whole shares to the strategy's current targets (the same targets a live account would get), and again at each new monthly decision. Simulated only; real accounts are still switched by you on Strategies.

1.45.1: while you have an armed paper account, the Trading page switches your paper schedule on in your own session (on open and every minute while visible), so an account the concierge creates in chat starts trading at the next five-minute pass of an open market without a separate button.

1.45.0 lets the concierge set up paper trading: it lists local paper accounts with their last tick and when the person's paper schedule last ran (`trading_paper_accounts`), creates an armed account the person agreed to (`trading_paper_create`), and starts or stops one (`trading_paper_start`, `trading_paper_stop`). Paper accounts are simulated and never reach a broker. Switching the paper schedule on stays the person's own consent: Reports, Local paper accounts, **Activate / refresh paper schedule**.

1.44.0 lets the concierge work on strategies with the owner: it reads saved strategies, their completed backtests and each account's assigned strategy (`trading_strategies`), saves a research strategy the owner agreed to (`trading_strategy_save`), and backtests it on a named account against SPY (`trading_strategy_backtest`). Saving and backtesting never assign a strategy, activate live trading or place an order; the concierge names the owner's Strategies steps instead. Owner approvals now bind to the declared order code (`orderAuthority`), so this kind of release no longer cancels them.

1.43.0 adds separate **Manage strategy** and **Account details** dashboard links. Account details shows held stocks, quantity, price, average cost, market value, unrealized gain/loss and weight; measured account-value history and a bar comparison with SPY or another supported stock/index symbol. History uses actual owner/account/connection observations, never today's holdings projected backward. Comparisons use matching dates and are value changes, not cash-flow-adjusted returns. Older history is available only when previously recorded. Dashboard execution status reflects current authority and schedule; ambiguous broker position day amounts are withheld after sales.

Native validation: `node --test tests/native-account-details.test.js tests/native-account-details-browser.test.js`. Fixtures are synthetic; the UI sends read-only requests and cannot activate orders.

1.42.12 gives account strategy and watcher controls clear boundaries in light and dark themes. Account totals and shared watcher status sit above the two control cards; review and activation actions are distinct, and detailed execution evidence expands beneath compact approval terms. Accounts remains the portfolio dashboard and management stays in Strategies. Execution rules, saved terms and personal confirmations are unchanged.

1.42.11 restores the Accounts dashboard’s balance cards, watchlist and combined holdings. Strategies opens Account strategies directly, with per-account value, assignment, live authority and watcher status. Manage strategy stays under Strategies; an account selector, section navigation and bookmarkable exact account/connection keep the controls reachable. Strategy research and Futures research remain separate sections. This release changes presentation and navigation only; all execution and authorization rules are unchanged.

1.42.8 includes every connected Schwab account in the OSHAL report’s trade recap, including manual and partially filled trades. Today’s executions are shown by account; recent broker history is retained with its 60-day order-entry coverage and missing-data exceptions. Realized tax-lot profit and fees are not inferred. Local paper fills remain separate.

# Intelligent Trades (`trading/`)

1.42.7 adds **Reports → Local paper accounts** and the private **OSHAL report**.
Named paper accounts reuse the native paper engine, accounting and decision ledger.
They keep cash and positions locally; no Alpaca trading account is required. Each
account has separate capital, posture, holdings, fills and tick idempotency. The
shared person-activated paper schedule visits armed accounts during regular US
sessions. Archive and Restore retain history; restoring leaves a book stopped
until Start is selected. The reference-book restart archives every old ledger row
in one transaction before starting the new cash balance and performance window.

Paper market reads use fresh platform archive data and, when its prices/history
are inadequate, the connected native Schwab **read-only** quote/candle service.
Fallback candle reads are bounded to 24 symbols per pass with held names first;
unscanned, missing and stale data remain exceptions. The source is recorded on
each tick. There is no simulated fill without an eligible observed price and
enough indicator history. These are paper results, not evidence of broker fills.

The OSHAL report saves private owner-scoped snapshots of real accounts, effective
native strategy/exit authority, exact completed research windows and separate
local-paper performance. Its optional person schedule runs at 5:05 p.m. Central
on weekdays. Refresh creates a report directly; no satellite desktop worker is
needed. The themed presentation has slides, an editable presenter name, a script,
local-only browser narration and a private JSON download. An optional private Video
Studio clip supplies reusable presenter footage, played silently alongside current
results and narration. No account data is uploaded for voice generation or published
to an external site.
The older Daily Trade Recap video pipeline remains a separate application.

1.50.0 added **report films**, and since 1.51.0 they are made entirely inside Trading: the
`report-video` schedule (weekdays every five minutes from 5:20 to 5:55 p.m. Central, after
the daily report saves) films **one video per connected account** per pass — the day's
fills, the positions, the strategy and the desk close as themed slides drawn by the
installation's ffmpeg, narrated through the kernel's `voice.speak` (the installation's own
voice settings) as `am_michael`, with the owner's silent presenter clip in the corner — into
the package's lasting storage (`lastingStorage: true`). Nothing is installed on the host: an
installation that has Trading has the films. The Reports tab lists and plays them with byte
ranges; migration 014 keeps the owner-scoped index, and the stream route serves a file only
to the caller whose index row names it. `ops/measure/report_film_sandbox.py` films a synthetic report through a throwaway kernel (a given binary, a disposable database, the real sandbox and voice service, a real browser press) without acting as anyone. No broker call in the render path, no external
upload, no model spend. Validation: `node --test tests/native-report-video.test.js` (Test
Lab case `report-films`).

Signal-justified stock trading (ADR-052) — carved out of OSHAL core 2026-07-20
(ADR-085 Wave 3, "skill with a surface"). **Install by directory name:**
`node scripts/oshal-app.js install trading` — the app's registered NAME stays
`intelligent-trades` (the exact identity the kernel manifest carried), so
`?app=intelligent-trades` URLs, the default tile, guest-tier records, and the
`intelligent-trades` queue id survive unchanged.

## Watcher-managed moving exits (1.42.5)

The existing account watcher maintains the observed trailing peak and floor. A separately reviewed
watcher-exit policy latches a fresh bid crossing and submits an ordinary sell-only DAY limit with
extended-session eligibility. It checks every minute, including outside regular hours, while
monthly allocation checks retain their five-minute cadence and regular-session authority.

The crossing, floor and original quantity survive restarts, partial fills and repricing. Only the
watcher's own acknowledged exit limits can be cancelled for repricing; cancellation must be
confirmed before another sale. Existing broker stops and manual orders retain their reservations.
Quantity changes need matching native fills or newly reviewed holdings; unexplained adjustments
retain their prior floor and require reconciliation.
Unknown acknowledgements prevent duplicate submissions. Fresh real-time bids, positive bid size,
a 30-second quote age, a 1% spread ceiling and a 1% bid price allowance are required. Each ticket
is capped at $50,000 and the policy retains the eight-attempts-per-five-minutes limit. Purchases,
new borrowing and shorting require different authority and are unavailable through this policy.

Broker-held trailing protection remains a separate execution option. Saved reviews state which
mode is being approved. Observed floors are retained when the watcher starts; fractional shares,
unavailable quotes and conflicting reservations remain visible exceptions. A limit can remain
unfilled, and venue availability governs execution. Daily-bar research does not reconstruct
extended-session quote paths or actual fills.

## Native monthly strategy management (1.38.0)

The Strategies screen binds an owned completed backtest to its exact whole-share monthly model
and a single Schwab account. A monitor is review-only until the person separately approves the
kernel-held real-money mandate and activates their own watcher schedule. Strategy-owned enrollment requires a flat account and verified cash; separately reviewed whole-account
enrollment can adopt existing measured long holdings using net-equity capital. The reviewed mandate names the account,
model and backtest fingerprints, allowed instruments, cash capital cap, daily turnover ceiling,
30-day expiry and the order code it was approved against. On a kernel with order authority (1.44.0 and later
declare `orderAuthority`), that is the two declared modules and every package file they load: a change to the
live strategy, allocation, watcher or model code needs reapproval, while a page, chart, research or concierge
release keeps the approval. A model change always needs reapproval.
No borrowing, shorts, options, or intraday protective stops are enabled by this mandate.

Monthly allocation runs every fifth minute and executes one regular-session day-limit order at a time,
records each attempt before contacting the broker and reconciles actual working orders and fills
before proceeding. It retains one immutable plan per completed monthly signal. Repeated ticks
cannot re-trade a completed cycle. Unknown attempts, incomplete fills, expired/rejected orders,
changed holdings, stale quotes, unavailable cash and authority withdrawal stop further submissions
and remain visible. Orders are not an atomic basket; fill timing and slippage can differ from the
price-only close-based backtest, which excludes dividends and taxes. Monthly model exits supply
no intraday drawdown protection.

Stop revokes future submissions even when the broker login is unavailable. Already submitted
orders remain at the broker and need separate cancellation. Exact manual order review,
cancellation and uncertain-attempt matching remain available. Kernel-only authority and ticket
records cannot be forged through application SQL or package storage. The historical legacy
multi-sleeve engine and its additional strategy families are not represented as restored by this
monthly execution path.

## Native portfolio review and research (1.36.2)

**Evidence basis (1.36.2).** Congress candidates retain the stored filing identity and collector
observation timestamp when supplied by the kernel. The screen reports timing coverage and keeps
collection separate from disclosure and transaction dates. Missing, malformed, future or
predisclosure timestamps remain unavailable. This is still a bounded current-universe study,
not a validated historical Congress-following strategy.

Broker accrued interest, margin equity and equity percentage are displayed separately from
the signed margin balance and direct debit field; none is substituted for a settled loan payoff.
Native day P&L is explicitly the reported open-position sum. It does not reconstruct closed-trade
results or cash flows, and a zero for an empty account is not a full account return.

**Calendar rotation and Congress candidates (1.36.1).** Research → Congress is a dedicated,
bookmarkable screen (`?view=research&sub=congress`). The candidate basket reads up to200
recent purchases from each chamber, requires primary House/Senate filing links and explicit
stock descriptions, excludes ambiguous/fund/option instruments, and deduplicates records.
Names rank by distinct disclosed buyers, newest disclosure and ticker. Review up to10 names using explicit stock checkboxes; the first10 are selected by default. Editing the draft basket saves its exact reviewed symbols and rechecks them server-side. A read
that reaches its cap remains visibly bounded; these are neither exact holdings nor guaranteed winners.
Loading a basket creates a draft in Strategies. Saving rechecks the server feed and retains the
selected symbols, filings, source coverage and read time in immutable owner-scoped evidence.
A price backtest of today's selected names is not a point-in-time Congress-following backtest;
the source read supplies no exact collector first-seen timestamp. This limitation is retained
in saved runs. No account is assigned or armed by loading/saving a basket.

Two fixed version2 models complement the existing version1 models: monthly defensive trend
holds each configured slot only above its10-month average of completed month-end closes;
quarterly rotation selects up to3 qualifying names by63-session relative return against BIL,
with one-third slots. Failed/vacant slots go to BIL. Initial allocation uses the last completed
month; later rebalances use the first session of each new month, with next-session-close fills.
Weekly monitoring is not an automatic protective exit. Both are cash-funded at100% exposure;
session-count/borrowing knobs cannot silently alter these fixed rules. Full warmup and BIL
history/quotes are mandatory. Planning receipts distinguish evidence coverage from the monthly
decision date. Provider daily-price backtests exclude distributions and cannot reproduce a
separate adjusted-total-return study exactly. Neither model adds live brokerage execution.

Account pages also compare the assigned strategy with six fixed moving-stop trails,
allocation alone, SPY, DIA and cash. Training selects a trail before later evaluation;
the later period carries forward positions, cash and stop ratchets. These whole-share,
next-open daily simulations do not reconstruct current legacy holdings, continuous intraday
broker ratchets, or order-replacement behavior. Historical study end dates are explicit;
conflicting prices inside the requested history refuse the study. Candles after that end
cannot enter or invalidate it, and the latest completed session remains separately visible.

Monthly live reviews and monitoring read through the completed-month decision cutoff used
by their next-session rule. They retain the latest assessment date and independently refresh
quotes, holdings, funding, orders and native authority. A current-month candle is not an
input to the prior-month signal. Daily models continue to require their latest daily inputs.
Aggregate automatic-trading status counts only accounts with fresh effective native authority.
Research, monitoring and saved proposals do not activate broker trading or protection.

Open **Strategies** for all reported holdings, confirmed account categories, combined holding
concentration, and saved research strategies/backtests. Real account capital excludes paper.
Outside statement snapshots preserve the established category and review strategy when refreshed.
Missing account sources and stale statements remain partial; unknown money stays unknown.

Allocation, trend and momentum research retain the exact daily prices/configuration, modeled
costs and financing, SPY price comparison, drawdown and assumptions. These start from cash;
they are separate from the native paper engine and do not establish actual account performance.
Research-envelope approval changes no broker holding, borrowing, live limit or automation.

**Buy/sell planning previews** derives quantities from a completed owned study, current
holdings, completed-session targets and timestamped Schwab trade prices. The default keeps
holdings outside the strategy. Whole-account scope shows their proposed sales explicitly;
sales of unmanaged holdings need a separate acknowledgement. Targets reserve modeled costs.

Cash/retirement buys require measured settled or withdrawable cash and do not assume sale
proceeds are already settled. Taxable margin previews use measured provider buying power,
debit and maintenance facts; the compatibility cash fallback cannot establish borrowing
capacity. Missing facts, stale quotes, changed holdings or a changed signal session block
approval. Kernel `4c073e8b` and later retain allowlisted broker balance facts as measured numbers
or null. Earlier kernels or absent provider measurements leave the affected previews blocked. Outside statements cannot establish
current broker funding authority.

Account cards show broker buying power, debit and current maintenance separately from
withdrawable, available-for-trading, unsettled and settled cash. A compatibility cash fallback
is never displayed as measured native buying power. Missing facts stay unknown; withdrawable
cash is not relabeled settled cash. A retirement account cannot borrow merely because its
broker mechanics say MARGIN or its provider buying power is positive.

Planning caps ($5,000 / 100 shares per action and 100% gross exposure) require explicit
acknowledgement of exact exceptions. Exceptions never override account/broker blockers.
Planning approval retains an immutable receipt and places no order, authorizes no borrowing,
applies no strategy and changes no live limit. Instrument eligibility, tax lots and broker
pretrade maintenance remain unverified; no executable order is offered. Recent listings keep
heavy price/account evidence separate; an exact preview retrieves and fingerprints its receipt.

**Futures research →** opens the existing saved Futures studies, walk-forward results and
forward research calls. The existing `?view=strategies&sub=tuning` and `?tab=tuning` bookmarks
remain valid. **Portfolio review** returns to the portfolio screen. Opening either view changes
no schedule or account. Native Futures studies use Schwab directly and, when enabled, run at
02:15 New York Tuesday through Saturday; the legacy equity optimizer is not offered there.

The native exact-ticket rail above is separate from legacy live automation; older kernels remain read-only. Legacy Strategy Lab operations
refuse explicitly instead of returning placeholder success. The engine application, Studio,
and legacy optimizer sections below describe the legacy runtime unless explicitly marked native.
Owner-signed-in account/provider coverage and product eligibility require separate acceptance.

## Native Schwab reads (1.33.1)

On the new Rust kernel, Accounts reads every current caller-visible Schwab login through
kernel-held credentials. It shows real balances, masked account identifiers and holdings as
view-only, alongside the existing native paper book. Failed account reads remain explicit;
unknown daily changes are not reported as zero. No live book is created or armed by discovery.
Version 1.33.2 also labels how many accounts contribute to the combined daily change.

Research and watchlists read Schwab quotes with provider timestamps. Charts receive actual
Schwab OHLCV candles, including aggregated hourly bars, and symbol search uses the same bounded
read adapter. A disconnected caller keeps the World archive fallback, labelled as stored data.
Movers retain the explicitly labelled World archive; no whole-market Schwab screener is claimed.
Version 1.33.3 distinguishes missing archive prices from insufficient daily history for volatility.
Schwab product permissions and renewed connection validity are still required at execution.
Annual financial summaries come separately from public SEC financial statements (1.33.14);
company news separately uses your optional Finnhub connection (1.33.15). Real-money order
execution remains outside the native read adapter.

Paper Reports benchmark (1.33.16): the native World archive only holds SPY prices from the
2026-10-12 cutover onward, so a 1M/3M/1Y comparison has no starting close there. In that case
`/performance` measures SPY from your Schwab daily closes over the same days, and the screen
says so. With no Schwab connection, or no close on or before the period start, the Reports
summary shows "S&P unavailable" with the reason, not a flat +0.00%.

Congress disclosures (1.33.17): the Research list and the watchlist CONGRESS column read the
kernel's congressional feed (`feeds.recent` / `feeds.latest`). The chamber and party filters ask
the server for matching trades (`feeds.congress_trades`), so a Senate choice lists Senate filings,
not just whatever was among the newest 50; with none matching the panel says so.

Day P&L on Schwab accounts (1.33.18): each account card shows the change today as the sum of
Schwab's own per-position day P&L (kernel `trading.accounts`), zero for a cash-only account, and
"n/a" only when a position does not report it. The headline total adds each measured account day
change (1.33.19).

Algorithms scan (1.33.20): `migrations/003-native-predictions.sql` declares the prediction ledger
the scan records into; without it the native kernel refused every scanned symbol and the scan
showed an empty table. Recommendations and the scan run on the deterministic engine the kernel
bridge now carries.

Buy a stock on the paper book (1.33.22): on the native kernel the ticket's Review and Place are answered by
the native paper engine (`routes/paper/manual.js`): a market order is priced at the kernel's latest price,
checked against the book's own share and dollar limits and its cash or holding, and filled once during the
regular session. Limit, stop, timed and protected orders say they are not available on the paper book yet.
The ticket's Look up on that book (1.33.24) shows the same stored price the order is priced at.
The Trading concierge (1.33.25) reads the book's holdings and cash through route tools (`trading_positions`, `trading_account`), so "what does my paper account hold" is answered with the holding and the cash.
The Futures study (1.33.29, Strategies → Tuning) runs on the native kernel over your Schwab connection: Save keeps your study, Run once builds ES/CL from dated contracts (30-minute bars combined into hours, daily or weekly for the higher timeframe), optimizes walk-forward windows with the platform's staged optimizer and records the run with its out-of-sample figures. Research only. Save / enable switches on your own nightly schedule (02:15 New York, Tuesday to Saturday, 1.33.31); Pause, Resume and Stop switch it in the kernel. Review this study (1.33.32) asks the futures-research-analyst for a research-only review that must cite the run's exact evidence and may only propose bounded grid changes. Forward research calls (1.33.34, off by default) freeze a long/short bias from each run's locked strategy over the live contract and grade it later by directional ticks; the Schwab check reads the live contracts, and capture, catch-up and archive import are not needed on the native kernel.

The source's native bridge route tests, caller/isolation/withdrawal guards, and desktop/phone
holdings tests cover these contracts. Installation and genuine provider acceptance are separate
and remain required before declaring the user's connected account verified.

## What this package is

- The four route surfaces the kernel used to hard-mount, byte-identical bodies:
  - `/api/trading` (`service-or-oidc`) — surface + book reads, signal → decision →
    order flow, `POST /trigger` (its route-level live-approval gate ships verbatim:
    live tickets park in `backlog`; paper auto-approves), algo + tuning routes.
  - `/api/trading/autopilot` (`service-or-oidc`) — the operator switch over the
    kernel-resident advisor schedules (the loops themselves stay kernel).
  - `/api/trading/lab` (`service-or-oidc`) — the ADR-092 Strategy Lab (backtests,
    forward walks, regressions, ADR-095 apply/revert with its confirm guard) plus
    the **Strategy Studio** conversational endpoints (`POST /draft`, `POST /studio`).
  - `/api/trading-charts` (`public`, self-guarded) — the vendored chart lib
    (public MIT asset from `tools/vendor/`) + `GET /bars` (callerSub 401).
- `tools/trading.html` + `tools/vendor/lightweight-charts.js` (the surface).
- Registrar COPIES of the three personas (trading-analyst, trading-research-analyst,
  weather-analyst) — the kernel registry entries + ai-lab personas stay framework-resident.
- The five `trading_*` cli tools over the KERNEL-resident `scripts/oshal-trade-ops.js`.
- `tests/` — the guards that carved WITH their subjects:
  `trading-performance-fallback.spec.ts` (the /performance SPY-base regression),
  `trading-surface-live-gate.spec.ts` (the surface's live/confirm gates), and
  `trading-strategy-studio-refine.spec.ts` (the Studio refine-in-place contract).

## Using the legacy surface (ADR-136)

The surface (`tools/trading.html` + `tools/ui/*.js`, served at `/api/trading/`) has four top-level
views — **Accounts · Strategies · Research · Reports** — in the header nav, plus one account-detail
screen reached by clicking a tile. There is no ten-tab bar and no "Accounts & books" tab; every tab
the surface used to carry lives in exactly one of the five screens below.

The cockpit's bottom status bar (bots / tickets / cost / queue depth) is hidden while this app is
focused: the manifest sets `ribbon.hideStatusBar: true` (1.9.1) because that bar is swarm-operator
telemetry, not trading state. A plain `/cockpit/` still shows it.

- **Accounts (landing).** One tile per account: equity, day P&L, the strategy it runs (or
  "Production baseline" if none is set), a TRADING / VIEW-ONLY pill, and Start/Stop for a live
  account. Above the tiles: a consolidated total value and day change across every account. Below:
  a cross-account open-positions rollup (which account each position is held in) and the discovered
  Schwab accounts roster with **Discover accounts**. Click a tile to open that account; Paper is one
  tile like any other, labelled "Paper (reference book)".
- **Account detail** (a tile, or the header's account switcher/`← All accounts`). Holds only that
  account's concerns: KPI strip; **Buy a stock**; open positions; **Allocation** and **Exits**
  (1.11.0, below); the focus pane (chart, signal model, order ticket — opens when you click a
  position); and the account's own Trade journal + Performance sub-tabs. The header shows the account's strategy line with an inline **Set** /
  **Reset** control next to it — changing strategy never requires leaving the account.
- **Strategies.** The **Account strategies** roster is the first sub-tab — one row per account, what
  it runs, and Set/Reset — because this is where you choose what each account trades. Every account
  always runs exactly one strategy: a saved one from the Strategy Library, or the Production
  baseline by default. Strategy Lab, Strategy Studio, and Tuning follow as the remaining sub-tabs
  (design/backtest/apply and the conversational Studio described below).
- **Research** (market-wide, not account-scoped). Recommendations, Algorithms, and Capture &
  signals. A signal or decision made from here files against the account currently selected in the
  header's account switcher.
- **Reports.** Performance and Trade journal, each with its own account selector so you can flip
  accounts without leaving Reports. Cross-account positions live on the Accounts landing page, not
  here.

Deep links: `?view=accounts|strategies|research|reports` for the four top-level views, and
`?view=account&book=<ref>&sub=journal|perf` for a specific account's journal or performance sub-tab.
Legacy `?tab=` links (`journal`, `perf`, `lab`, `studio`, `tuning`, `accounts`, `reco`, `algos`,
`capture`, `summary`) still resolve — they map onto the view above that now holds that content.

### The two cost bases, both on the screen (1.17.0)

A US brokerage reports the **wash-sale-adjusted** average. Close a name at a loss, re-buy it inside
30 days, and the disallowed loss is folded into the replacement shares overnight — so the venue's
average is a price the engine never paid, and a stop measured from it reads 5-18% under water on a
position that is flat or up. The engine already refuses that stop: it replays its own filled orders
for the book, and a stop the venue basis wants is vetoed when the engine's own cost says the
position is not past the line.

The card, though, still printed the venue's average and a stop price derived from it, next to a
"Now" column computed off the engine's cost — the divergence was corrected out of sight, and the row
said the opposite of what the engine had decided. Each `GET /exposure` exit-rule row now carries the
other number too:

| field | what it is |
|---|---|
| `avgEntryPrice` | the **venue's** average, wash-sale adjustment included |
| `stopPx` | the stop measured from it — the one the veto suppresses |
| `engineBasisPx` | the **engine's** own average cost, replayed from its own filled orders; `null` when its ledger does not cover the quantity held |
| `engineStopPx` | the stop measured from that — the price the stop actually fires at whenever the venue average is the higher of the two |

The Exits card prints the venue number with the engine's own beneath it in the **Avg** and **Stop**
cells wherever the two differ by a cent or more, counts those rows in the foot and names the
adjustment there. Where the two agree — no wash sale to adjust for — the card adds nothing. Where
the engine has no cost of its own, both fields are `null` and the card says nothing rather than
inventing a second basis; that holding is the **not managed** case above.

### Positions the engine will not trade (1.15.0, ADR-159)

The engine reads the **venue's** positions and manages what it finds there, so a share bought by
hand outside it used to acquire an engine decision measured against a cost the engine never paid.
Since ADR-159 (`docs/adr/159-the-engine-manages-only-what-it-can-account-for.md` in the framework
repo) it withholds instead: a holding its own filled orders cannot account for gets **no order at all** — no
stop, no take-profit, no trailing exit, no rotation or rebalance trim, and no entry that adds to it.
A `TRADING_CORE_SYMBOLS` ring-fence withholds for its own, separate reason.

Both were invisible until 1.15.0: a position could sit with no stop and no exit and look exactly
like one under full management. The positions table, the holdings list, the focus pane and the Exits
card now badge every such row, and say what the badge means under the table:

| badge | what the engine does | what changes it |
|---|---|---|
| **not managed** | no order of any kind — its own filled orders do not cover the quantity held | account for the shares (partial coverage is not coverage) |
| **ring-fenced** | `SYM:0` in `TRADING_CORE_SYMBOLS`: held, never bought, never sold | the environment variable — this one is a setting, not a finding |
| **core hold N%** | no sleeve exit, but the beta core still tops it up and trims it toward N% | the environment variable |
| **not known** | not stated — the engine's own answer for this book could not be read | reload; the order ledger or the protected-lot ledger is unreadable |
| **protected lots** | nothing at all — every share is pinned, so the autopilot never sees the position; each lot works the exits it was opened with | release the lots — a setting, not a finding |

A **marked position is still monitored**: it shows in every list, its market value still counts
toward exposure, capital and drawdown, and its P&L is shown on the venue's basis. Only the orders
are withheld.

**Which quantity the badge is about.** The row prints what the venue reports; the engine's answer is
about the shares the autopilot can act on, and protected lots make those two different numbers. Each
`/ledger` answer therefore carries both — `heldQty` (the row) and `governedQty` (what the autopilot
sees, `0` when the whole position is pinned) — and the explanation under the table opens by saying
which is which, so a row reading 400 beside a sentence about 250 is not left for the reader to
reconcile. A holding pinned in FULL is dropped from the autopilot's view before anything can govern
it, so it reads **protected lots** rather than *not known*: somebody did look, and the answer is
benign.

The answer is the **kernel's**, carried on `GET /ledger` as `governance` (`{SYM: {exitsApply,
ordersApply, reasons[], heldQty, governedQty}}`) and on each `GET /exposure` exit-rule row. The surface never decides
"can the engine account for this?" — that has one definition and it lives with the order paths that
enforce it. A symbol the payload does not answer for reads **not known**, never *managed*: the
surface must not turn "could not look" into "looked and found nothing".

### Allocation and Exits on the account page (1.11.0)

Two cards sit between the positions table and the protected lots, both filled by one
`GET /api/trading/exposure` read. Neither auto-refreshes — the read costs a broker
account + positions + orders round trip.

**Allocation** is the account's asset-kind and sector mix.

- *Sectors are the engine's own.* The buckets come from the kernel's `sectorOf()` map — the same
  map the **per-sector sizing cap** enforces — so the mix you read is the mix the engine sizes
  against. This package defines no sector taxonomy of its own, and the surface never guesses one:
  a held name the engine does not classify is grouped under **other**, called out in red in the
  card's footnote, and shown with no cap headroom. (A card that invented a sector for a real
  portfolio would be worse than no card.)
- *Stock vs ETF comes from Alpaca.* The kind column is the Alpaca US-equity asset directory
  (`etp` attribute). That is Alpaca's answer even for a Schwab book, and it is **not** venue data.
  Without the Alpaca paper keys the directory is empty, and those shares read **kind unknown**
  rather than being defaulted to "stock".
- *Headroom is the engine's rule, not a lookalike.* Per sector: `maxSectorPct% × equity − what
  that sector already holds`, over the **protected-lot-subtracted** positions, exactly as
  `sizeEntry` computes `sectorRoom` — including its equity-or-cash fallback, so a cash-only book
  reads the headroom the engine would actually size against rather than zero. On a capped live book
  the cap is measured against the capped equity the engine sizes from (`capAccount`), and the
  footnote says so; percent-of-equity columns stay on the account's real equity. A sector the operator has leaned (`TRADING_SECTOR_TILT`)
  carries a `tilt ×N` pill. Protected shares are shown as `pinned N` on the name, never folded
  into the sector's value.
- The footnote also reports how many of the engine's universe names the sector map classifies —
  generated from the running engine, not typed here.

**Exits** answers "what is protecting this account right now", in two clearly separated sections.

- **Working at the venue** comes first, and it is the venue's own order record (`listOrders` over
  the last `TRADING_EXPOSURE_ORDERS_DAYS`, filtered to the kernel's non-terminal statuses): these
  orders are actually resting at the broker. Origin is claimed only where the order proves it —
  an exit order id the protected-lot ledger recorded, or the kernel's `lot-` request-id
  convention; everything else reads **unattributed** rather than being attributed by guess. If the
  broker order read fails the section says the list is **unknown, not empty** — an empty table
  here would read as "nothing is protecting this account", which is a different and dangerous claim.
- **Autopilot exit rules** comes second and is labelled as rules. Each held name's stop,
  take-profit, trailing stop (armed/not, priced off the peak **rolled forward the way the engine
  rolls it** — `nextPeaks(positions, storedPeaks)`, what `computeExits` computes before it evaluates
  a trailing stop, so a winner at a new high is not priced off a stale high) and cap trim are
  computed by
  calling the engine's own `exitsToRun` / `trailingExits` / `rebalanceTrims` on that position, so
  the panel cannot disagree with the engine's arithmetic; a row whose rule would fire on this
  snapshot carries the engine's own reason. The **cap trim** is measured against the capped
  **equity** — what the dispatch hands `rebalanceTrims` — deliberately not against the sector
  denominator above: `sizeEntry`'s equity-or-cash fallback is that rule's own, and reusing it here
  would trim a zero-equity book on a base the engine never trims on. These are **not** orders resting at the venue —
  nothing here protects the position while the engine is not running. Two exemptions are rendered
  explicitly rather than hidden: a `TRADING_CORE_SYMBOLS` **core hold** (the dispatch filters every
  exit for a core symbol, so a stop shown on one would never fire), and any non-regular session —
  off-hours the engine runs **only** the close-anchored dip rule, so the whole block is marked not
  in force, as it is under `TRADING_HALT` and when the venue clock is unreachable.

`GET /api/trading/exposure?book=<ref>` — book-scoped (query-first, `?mode=` still aliases),
`callerSub` 401-gated, 503 `broker_not_configured` when that book's broker is not connected, 502 on
a failed account/positions read (an empty book and a failed read must never look alike). Read-only:
it places no order, constructs no order-placing adapter, and does not persist the trailing peaks it
reads. Answers `basis`, `policy`, `engine` (session, whether the rules run now, core holds, the
engine's universe size and how much of it the sector map classifies), `sources`, `mix`, `exits`
`{ working, rules }` and a `sections` map naming any side read that came back unavailable.

*A degraded read is said, never painted as fact.* Six side reads can fail independently, and each
one costs the cards something different, so the cards repeat the `sections` map instead of quietly
rendering the fallback: a red **Degraded** line names what could not be read **and what that costs
the figures below** (a section the payload gains later is surfaced by both cards rather than dropped
by both). One case is stronger than a warning — **a failed protected-lot read withholds the exit
rules table entirely.** Its fallback is a no-op subtraction, so every stop, take-profit and trim
would be drawn over shares the autopilot may be forbidden to sell, under a foot claiming they were
excluded; the engine's own answer to that read failing is to skip the fire, and the card's is to
show no rules. **The payload withholds them too** — `exits.rules` comes back `null`, not a computed
list — so a non-browser consumer that reads `rules` without checking `sections` cannot be handed
stops drawn over ring-fenced shares either. (`null` is the shape `exits.working` already uses for a
venue read that failed: unknown, not empty.) A failed peaks read is also called out where the
trailing prices are, because they are then anchored at average cost rather than at the position's
real high.

New env, both with safe defaults: `TRADING_EXPOSURE_ORDERS_DAYS` (venue order lookback, default 90)
and `TRADING_EXPOSURE_WORKING_MAX` (row ceiling, default 200).

### The advisor scans the engine's universe, not a copy of it (1.11.0)

Arming the advisor (`POST /api/trading/autopilot`) used to write the engine's `DEFAULT_UNIVERSE`
into every leg's `taskData`. That froze a copy of the list at the moment of arming: a swarm armed
months ago kept scanning the names as they stood that day and never saw a universe expansion.
It no longer does. `taskData` carries `universe` **only when the operator pinned one** — and the
dispatch, research and assess legs each fall through to the engine's `DEFAULT_UNIVERSE` when the key
is absent, so an un-pinned advisor tracks the engine on every fire.

- `GET /api/trading/autopilot` reports `universeSource` (`default` | `pinned`), `universeCount` (what
  this schedule will actually scan) and `defaultUniverseCount` (how big the engine's list is now), so
  the difference is read rather than inferred.
- A pinned list is deduplicated and upper-cased. Over the ceiling it is **refused with HTTP 400**
  (`universe_too_large`, and nothing is scheduled) rather than silently truncated — the old code cut
  a longer list at a literal 150 and never told the operator which names it dropped.
- New env: `TRADING_UNIVERSE_MAX_PIN`, the pin ceiling. Its default is the engine's own universe
  size, so the ceiling tracks the engine instead of a number typed here.

**An advisor already armed keeps whatever it was armed with.** The pin lives in the stored schedule
row; it changes on the operator's next deliberate disable/enable, not on deploy. Do not re-POST the
autopilot as part of shipping this — re-arming is the operator's own action.

### Surface posture under strict CSP (1.10.3, ADR-136 D2 tail)

The surface carries no inline `<script>` blocks, no inline event-handler attributes and no
`javascript:` URLs, `eval`, `new Function` or string timers, and it installs no handler as a
string at runtime (`setAttribute('onclick', ...)`, `el.onclick = '...'`). Every action is a
delegated listener on the view's own host (`#acctCtxBar`, `#acctHead`, `#rosterHost`,
`#labApplied`, `#discoverBtn`) keyed on `data-act`: only ids ride the markup, and every label,
book id and trading-state flag is resolved from `BOOKS`/`BOOK` at click time — so a row painted
before a state change can no longer send a stale flag. It is written against the kernel's strict
policy: `script-src 'self'` with no `unsafe-inline`, while `style-src` keeps `unsafe-inline`,
which is what the surface's inline `<style>` block and `style=""` attributes rely on.

Every `async load*` in `tools/ui` captures the render token — and, for sub-tab loaders, the
sub-tab generation stamped on `#tabbody` — before its first `await` and bails after it, before
it paints. A slow answer for the account or sub-tab you just left can no longer paint over the
one you chose.

Guards: `tests/trading-html-syntax.spec.ts` (no inline block, no handler attribute in either
spelling, no string-installed handler, the pinned set of external scripts the shell loads, and
the kernel policy read from `strict-csp` rather than described) and
`tests/trading-ui-loader-guards.spec.ts` (every loader discovered from source, classified, and
proven to capture before its first await and bail before it paints).

Note on posture, because it is easy to get backwards: `OSHAL_STRICT_CSP=on` selects enforce, but
`OSHAL_CSP_REPORT_ONLY=on` overrides it, and `OSHAL_CSP=off` overrides both. A deployment that
sets the first two serves a `Content-Security-Policy-Report-Only:` header — so confirming
behaviour under enforcement means unsetting the report-only pin and checking the header name
changed, not setting an enforce flag that is already on.

### Buy a stock (direct trades, ADR-136 D3)

**Buy a stock** on an account's detail page opens a 3-step ticket:

1. **Pick the stock** — type a ticker or a company name into the searchable dropdown (1.9.0,
   `GET /api/trading/symbols/search` over the market-wide asset directory: exact symbol first, then
   symbol prefix, then name) and look it up (`GET /api/trading/quote`). The last price re-polls every
   5 s with a Refresh button and an as-of time; on an Alpaca-backed book with the ADR-143 stream
   armed, prints replace the poll while they are fresh (a `live · IEX` pill names the feed) and the
   line greys to `stale · last IEX print <time>` once no print has arrived for
   `TRADING_STREAM_STALE_SEC`, at which point the poll resumes; the chart and signal model open
   alongside while you size the order, and the line under the price shows what is available to spend
   (buying power, else cash) or, for a sell, what you hold.
2. **Size & price rule** — shares, a dollar amount, or a percent of available funds (1.8.1; whole
   shares, rounded down; a sell is capped at what you hold, and a one-click *Sell all* is offered), and
   a plain-word price rule that maps onto the same order types the broker already runs:
   - *Buy now at market* → `market`
   - *Only if it drops to a price* → `limit`
   - *Only once it breaks above a price* → `stop`
   - *Break above, but not more than* → `stop_limit`
   - *Protect with a trailing stop* (sell-side only) → `trailing_stop`
   Time in force is **Today only (day)** or **Until cancelled (GTC)**. A *limit* rule may be marked
   eligible for pre/post-market (1.8.1, `extendedHours` — never a market order).
3. **Confirm** — names the account and shows the order in one sentence plus the estimated total. A
   live account requires an explicit confirm before anything is sent.

**Protect these shares** (1.8.0, ADR-138 D3): a BUY may carry exit rules — take-profit (percent *or*
price), a stop (percent *or* price) *or* a trailing stop (percent), and a time stop (days). The server
mints a **protected lot** against the decision; once the entry fills, the trading leg places the exits
at the venue as GTC orders (take-profit LIMIT; STOP or TRAILING_STOP), and a fill cancels its sibling.
Protected shares are ring-fenced from the autopilot: rotation, trims and protective exits see the
symbol's quantity minus its pinned shares, so only the lot's own rules ever sell them. The account
page's **Protected lots** card lists them (rules in the same words the ticket used, the exit prices
actually placed, status) with **Release**, which cancels the working exits and hands the shares back
to the account's strategy.

**When** (1.9.2, minute precision in 1.10.1, ADR-136 D4): step 2 also asks *Now* or *At a time (ET)*.
A timed order is minted now but placed later by the trading leg at the chosen Eastern time — a trading
day that is not an exchange holiday (the server refuses one **by name**), at **its own minute**
anywhere in **7:00 AM–7:59 PM ET**, within the server's horizon (`TRADING_DATED_MAX_DAYS`). The 1.9.2
5-minute grid is gone: the leg now ticks every minute, so 9:37 means 9:37 (within the scheduler's
15-second poll). Outside the regular session (9:30 AM–4:00 PM) the venues take only a **limit** rule
marked **eligible for extended hours** as a **day** order, and the ticket says so before you send it —
a pre/post-market market order is refused, not quietly retyped. That extended-hours dated order places
whatever `TRADING_EXTENDED_HOURS` is set to: that flag gates the autopilot's own extended-hours
behaviour and its market→limit conversion, not an order you scheduled yourself. There is no Place step:
the review is the commitment, so a live account confirms *before* the mint. The account page's **Timed
orders** card lists pending ones with Cancel; once fired the order is an ordinary Trade-journal entry.
A window missed by more than the grace (`TRADING_DATED_LATE_MINUTES`) expires unfired rather than
placing a stale order. Protection rules may ride along; the lot's unfilled-entry release then counts
from the fire time. The accepted window is *derived from the leg's own cron* (`TRADING_EVENTS_CRON`) —
widen the cron and the window widens with it; there is no second setting to keep in step.

Direct trades do **not** follow the account's strategy — there is no signal generation involved —
but they pass through the identical guardrails, live gate, submission-reservation arbiter, and
disabled-book refusal as every strategy-originated order; there is one order path, not two.


**Cash accounts and settlement** (1.10.0, ADR-134 D8): a cash account (the IRA) settles sales T+n
business days later (`TRADING_SETTLEMENT_DAYS`, default 1). On such an account the ticket shows
*Settled to spend* and sizes a percent order against settled cash; a buy that would be funded by
unsettled sale proceeds is refused before the confirm step (422 `settlement_blocked`, naming the day
the proceeds settle) — or, when that account is set to *warn only*, allowed with a warning. Selling a
stock that was bought while proceeds were still unsettled shows a good-faith-violation advisory, never
a block. Margin accounts and paper are unchanged. The fleet default is
`TRADING_CASH_SETTLEMENT_POLICY` (refuse | warn | off) and each cash account's header carries an
*Unsettled buys* control (server default / refuse / warn only) — only the server env can turn the
guard off. The engine re-checks at execution, so the autopilot meets the same wall.

Where the settled figure comes from is **on the surface** (1.19.1): brokers that report their own
settled/unsettled split (Schwab) are used directly, and a broker that reports none — Alpaca exposes
no settled figure at all — leaves oshal deriving the split from *this book's own order ledger*. That
is a weaker number, because a sale made outside oshal is not in the ledger and therefore is not
counted as unsettled, so the ticket says so in words (*"Worked out from this account's own oshal
order history — your broker reports no settled figure, so a sale made outside oshal is not counted
here"*) and labels the order-summary row **Settled cash (from oshal history)**. A venue-reported
figure renders exactly as before. Nothing is reconciled against a venue activities feed: the label
is the honest statement of what the number is, not a claim that it matches the broker's books.

### Research a stock, watchlist, market movers (1.8.0–1.9.0, ADR-138)

The **Research** view's first sub-tab, *Research a stock*, puts one symbol on one screen
(`GET /api/trading/research/:symbol`): the latest quote, EDGAR fundamentals, the last week of news,
the recent 10-K / 10-Q / 8-K filings with 8-K items decoded, and the earnings cadence (the next
expected date from the world calendar when it has one, otherwise an estimate from the filing
cadence, labelled as such), plus **Buy** (opens the ticket pre-filled on the selected account) and
**Watch**. The per-user **watchlist** (`GET`/`POST /api/trading/watchlist`,
`DELETE /api/trading/watchlist/:symbol`) is yours alone (owner row-level security) and feeds the
*bounded* movers board described below — the Alpaca screener board does not read it at all.
*Market movers* (`GET /api/trading/reports/movers?kind=winners|losers|volatile|active`)
has **two sources and names the one it used** (1.17.0, ADR-143 D5). With an Alpaca key configured,
*winners*, *losers* and *most active* come from the vendor's REST screener over the whole US-equity
board, labelled "Alpaca screener" and stamped with the **vendor's own** `last_updated` rather than a
freshness claim of oshal's; the board states the filters that ran (a $5 minimum price —
`TRADING_MOVERS_MIN_PRICE` — against the price the vendor sent, and the active tradable asset
directory), and most-active rows carry the vendor's volume with **no** price, which the note says
rather than back-filling one. *Most volatile* has no screener board and stays on the bounded
computation. Every screener failure — no key, a non-200, an unusable body, an empty board — falls
through to that bounded report: the platform universe **plus your watchlist** ranked from
end-of-last-session daily bars on the free IEX feed, said plainly on the surface. The board degrades;
it never blanks. The other Research sub-tabs — *Recommendations*,
*Algorithms*, *Capture & signals* — are the pre-existing research tools moved under this view.

The watchlist also carries an optional `congress` block sourced only from the World service's
`quiver-congress` metric points. It includes the available buy/sell/net values, the source
`disclosureDate` (the STOCK Act report day) and `observedAt` (when the world collector read it)
beside the symbol; the Trading caller's owner scope still controls which symbols are returned.
Missing, disabled, non-feed or unobserved rows render as unavailable, and the request body cannot
supply congressional holdings.

Under the watchlist, **Congress disclosures** lists the names the disclosure feed reported in the
last 90 days (`GET /api/trading/reports/congress`), newest first, each with "disclosed" and its
report day. **Add to watchlist** is the owner's explicit choice and posts only the symbol through the
existing `POST /watchlist`; the congressional figures are read from the feed again every time the
watchlist loads, never stored in it.

### Event playbooks — the Anthropic IPO plan (1.7.0, ADR-136 D6)

An **event playbook** is a plan on one account that fires on a market event instead of a signal.
v1 is the IPO playbook: the Strategy Studio recognises an IPO request (issuer, "get in as early as
possible", take-profit and stop percentages, size as a percent of the account or in dollars, a time
stop, an entry deadline) and designs a plan against the IPO research findings, saving it as a draft
and returning a **dry run** (the orders it would place at example IPO prices) rather than a backtest,
since an unlisted stock has no history. Arming is confirm-gated. Once armed, the trading leg watches
EDGAR for the public S-1/F-1 and then the pricing prospectus (424B4 — IPO price and ticker parsed;
you may also enter both), waits for the first trade in a regular session, enters with a day LIMIT at
IPO price × (1 + the premium cap), and on a fill places the take-profit LIMIT and stop as GTC orders;
one filling cancels the other, and a time stop sells at market. Plans live under **Strategies →
Event playbooks** and on the account page (arm / disarm / delete). Routes: `GET`/`POST
/api/trading/events/plans`, `GET`/`PATCH`/`DELETE /api/trading/events/plans/:id`, `POST
/api/trading/events/plans/:id/arm` (428 without confirm) and `/disarm`. Not automated, by design: the
Schwab Conditional Offer to Purchase and its post-pricing confirmation are manual steps the dry run
lists; a reminder sequence for them is in the BACKLOG.

### Each position's exit plan, and the paper-to-live parity knobs (1.32.0, ADR-052 addendum)

While per-position exit plans are armed for an account, every position the engine buys carries its own
plan. Plans are armed by `TRADING_EXIT_PLANS` on the server, or by an applied strategy's `exitPlanSessions`.
Each plan stores:

- the entry price;
- the stop, take-profit and trailing dials of the posture in force at the buy;
- an expiry in market sessions.

The engine then exits that position on the plan's stored terms. A later posture change does not
re-price the position.

- **The plan pill.** The positions table shows a **plan** pill beside the governance badge, with the
  stop and the expiry. Hover it for the entry, take-profit, trailing arm and giveback, and the posture.
  A position without a pill has no plan and runs on the account's global exit rules.
- **Amending plans.** Amending is the deliberate action that changes a plan's terms:
  `POST /api/trading/position-plans/amend`, confirm-gated. The new terms are priced from each plan's
  original entry. The caller and the note are recorded on the new plan. From 1.33.0 the account page
  has a control for it (below).
- **The three parity knobs.** They are `marketGapFilterPct`, `exitPlanSessions` and
  `yieldSleeveFloatPct`. They reach an account only through the per-account strategy apply or the mix
  editor, and both are confirm-gated. Both store the knobs through the framework's own normalization:
  - a number is clamped;
  - `0` turns the feature off for that account;
  - junk or absent means inherit the server's setting.

  A mix edit that does not name a knob keeps the applied strategy's value.
- **Framework support for the sleeve.** Only a framework that ships the idle-cash yield sleeve (ADR-052
  addendum P6) keeps `yieldSleeveFloatPct`. An older framework stores it as absent, which means inherit.
- **The live account.** Applying any of these to the live account does not arm live trading. The
  framework still requires `TRADING_LIVE_ENABLED` and `TRADING_AUTOPILOT_LIVE`.

### The Exit plans card, the knob reference and the sleeve badge (1.33.0, ADR-052 addendum)

- **The Exit plans card.** While the account has open plans, an **Exit plans** card sits under the
  positions table. Choose new dials (a posture), a new life in sessions, or both; optionally name the
  symbols and add a note; then press **Amend plans…**. The first request goes without a confirmation,
  and the server refuses it (428) before it reads anything, so nothing changes; the card shows that
  refusal. A confirmation then names the plans, the account and the new terms. Only **OK** sends the
  amend with the confirmation. **Cancel** leaves every plan as it was. A new life is a whole number
  of sessions, 1 or more: the card refuses 0, a negative or a fraction before it sends anything.
- **The knob reference and the Lab editor.** `GET /api/trading/lab/knobs` (the Strategy Lab's
  *Knobs & formulas* panel) documents `marketGapFilterPct`, `exitPlanSessions` and
  `yieldSleeveFloatPct`: each is OFF by default, `0` is an explicit off, a blank inherits the
  server's arm for the account's kind (off unless armed), and a Lab walk runs off unless the knob is
  set. The *New variation* form has a field for each; a blank field saves as inherit.
- **The yield sleeve's fund.** On an account where the idle-cash yield sleeve is armed, the engine
  treats its fund (SGOV unless the server names another) as parked cash and never runs a stop,
  take-profit, trailing exit or trim on it. The positions table now says so with a **yield sleeve**
  badge, in the same style as a ring-fence, and prints the engine's sentence under the table in the
  fund's own block. The fund is not counted among the positions the engine will not trade, because
  the sleeve trades it. The Exits card marks the fund's rules inactive. This needs a framework that
  ships `armedYieldSleeve`; on an older one the badge and the card read as before.
- **Test Lab.** The package declares its first Test Lab catalog (`tests/test-lab.yaml`): the
  readiness smoke and the ADR-052 addendum parity suites.

### API added in 1.32.0 (exit plans and the parity knobs, ADR-052 addendum)

- `GET /api/trading/position-plans?book=<ref>&status=open|closed|superseded|amended|all&limit=N` answers
  `{ book, plans[], armed: { sessions, source } }`.
  - The default status is `open`.
  - `armed` is the account's plan life, from the same rule the autopilot reads, and its `source`
    (`strategy`, `env` or `off`).
- `POST /api/trading/position-plans/amend` takes
  `{ confirm: true, posture?, sessions?, symbols?, note? }` and answers `{ book, amended[] }`.
  - `posture` takes a posture's stop, take-profit and trailing dials.
  - `sessions` is a new life, from 1 to 252, counted from each plan's original stamp.
  - `symbols` limits the amend to those names.
  - It answers 428 `confirm_required` without the flag, before anything is read.
  - It answers 400 with `posture_invalid`, `sessions_invalid`, `symbols_invalid`, `nothing_to_amend` or
    `unknown_book`.
- `POST /api/trading/accounts/books/:bookId/strategy` and `POST /api/trading/accounts/books/:bookId/mix`
  carry the three parity knobs, normalized as above. Both are still 428 without `confirm: true`.

### Arming an account is a deliberate, gated act (1.20.0)

Turning an account **on** and letting the autopilot **fire for it** are two different acts, and
until 1.20.0 only the first one existed on this surface. The engine has always resolved exactly one
account per schedule, from that schedule's own record, so enabling a second account never widened
what the autopilot traded — but nothing said so, and nothing stood between a schedule written by
hand and an account full of positions the engine never bought.

A **second** account (not the two built-in paper/live books) now carries an arming acknowledgement.
Until it is recorded, an autopilot leg for that account fires **nothing**: no rotation buys, no
pinned-lot exits. The **Arm autopilot...** button on the account page records it, and the confirm it
shows is the contract:

- **It BUYS.** Rotation deploys the account's idle cash into the engine's own picks, on its own schedule.
- **A position you bought by hand is not sold, trimmed or topped up by rotation, and gets no engine
  stop** — the engine manages only what its own filled orders account for. It stays visible, marked
  unmanaged. (This is the ADR-159 rule; before it, a hand-picked name *was* rotation-sold.)
- **A pinned lot still places real GTC sell orders at the venue** for the shares its own entry bought.
- Everything held there still counts toward exposure, the capital cap and the drawdown breaker.

Withdrawing it from the same button stops the leg entirely and touches nothing already at the venue.
The gate itself is enforced in the framework's schedule dispatch, so a leg armed out of band hits the
same wall.

### API added in 1.20.0 (the arming acknowledgement)

- `POST /api/trading/accounts/books/:bookId/arm-ack` — records the acknowledgement. Body:
  `{ acknowledge?: true, note?, confirm: true }`; 428 `confirm_required` without the flag, 404
  `unknown_book`. `{ acknowledge: false }` **withdraws** it and needs no confirm — it can only ever
  stop a leg. Answers `{ book }`.
- `GET /api/trading/accounts` — every `books[]` row gains `armAckRequired` (whether this account
  carries the gate at all), `armAckAt` and `armAckBy`.

### Earnings rules — react to what a company actually filed (1.19.0, ADR-136 D5)

An **earnings rule** is a standing instruction on one account and one **held** name: *when this
company reports, read what it filed and act*. The engine has owned the state machine since
2026-09-06 — the held-names-only EDGAR watch for an 8-K carrying **item 2.02**, the accountable
analyst's read of the company's own filed numbers, and the mapped order through the single order path
— but it could only be reached by calling the module. 1.19.0 is the operator's half: the account page
gains an **Earnings rules** card that arms, lists and cancels one.

Arming asks for the name (picked from what the account holds), what to do on a **beat**, a **miss**
and an **in-line** print, the size (percent of the position, a share count, or a dollar amount), an
optional expected print date, and the date the rule stops. It is confirm-gated — a fired rule places
a real order. The card then shows each rule's status, the last thing the engine recorded on its
timeline, a link to the filing it locked on to, and a Cancel while the rule is still active; a rule
that ended `fired_short` is marked **TRUNCATED**, which is the engine's own word for shares having
moved without the intent completing.

Two things the card states rather than implies. **Beat and miss are judged against the company's own
filed numbers** — the prior-year period and its own prior guidance — never Street consensus, because
oshal ingests no consensus feed; the sentence comes from the server on every response. And the
**watcher's posture** is printed whenever it is off: an armed rule is stored and inert while either
`TRADING_EVENT_PLANS` or `TRADING_EARNINGS_RULES` (default `false`) is off, and the card says which.
On a **view-only** account the warning is precise rather than comfortable: a rule that decides to BUY
is refused by the engine (409 `book_disabled`, because a rule's decisions are authored by
`event-rule`, not by the operator) and the rule ends there, while a rule that decides to SELL still
runs.

Arming ensures the per-user `trading-events` leg **before** the rule is stored, on the same
create-or-replace the timed orders use — a rule armed without that leg would never be looked at
again, so a missing scheduler answers 503 and stores nothing.

### API added in 1.19.0 (earnings rules, ADR-136 D5)

- `GET /api/trading/events/rules` — the selected book's rules, newest first, plus `enabled` (both
  executor gates folded into one), `note` (why not, when it is false), `limits`
  (`{ maxDays, windowBeforeDays, windowAfterDays }`) and `basis` (the beat/miss sentence).
- `POST /api/trading/events/rules` — arms one. Body: `{ confirm: true, rule: { symbol, onBeat,
  onMiss, onInline, sizing: { mode, value }, expectedAt?, expiresAt } }`. 428 `confirm_required`
  without the flag, 400 for a rule that holds on every outcome or carries a bad expiry/size, 409
  `rule_exists` when this book already has an active rule for that symbol, 503
  `scheduler_unavailable` before anything is stored. 201 answers `{ rule, scheduled, enabled, note,
  basis, warning }`.
- `POST /api/trading/events/rules/:id/cancel` — disarms an active rule (409 `rule_not_active` once it
  is terminal; terminal rows stay in the list as history).

### API added in 1.6.0

- `GET /api/trading/quote?symbol=` — latest price for the selected account's book (Alpaca for paper,
  Schwab for a live account); 503 if market data isn't connected for that book.
- `POST /api/trading/decisions/manual` — mints the operator-authored decision the ticket then
  executes with the existing `POST /api/trading/orders`. Body: `symbol`, `side` (`buy`/`sell`),
  exactly one of `qty` or `notional`, `orderType` (`market`/`limit`/`stop`/`stop_limit`/
  `trailing_stop`), the matching `limitPrice`/`stopPrice`/`trailPercent`/`trailPrice`,
  `timeInForce` (`day`/`gtc`), optional `rationale`, and `book`/`mode` (also accepted as query
  params, query wins). Returns `decisionId`, `refPrice`, `estNotional`, and `requiresConfirm`.
- Static UI modules at `/api/trading/ui/*` (`app.js`, `ticket.js`, `shared-positions.js`,
  `view-accounts.js`, `view-account.js`, `view-strategies.js`, `view-research.js`,
  `view-reports.js`) — same-origin, auth-gated the same way as the rest of the surface.

### API added in 1.7.0–1.9.0

- 1.7.0 — the event-playbook routes listed above; the Studio's event mode answers a plan + dry run.
- 1.7.1 — `POST /api/trading/strategies/:id/backtest` accepts `startCash` (the Studio passes the
  selected account's equity), so a $500K account and a $20K account no longer backtest identically;
  the headline metric is `alphaVsSpyPct` (total return minus SPY over the same window).
- 1.8.0 — `GET /api/trading/research/:symbol`; the watchlist routes; `GET /api/trading/lots` and
  `POST /api/trading/lots/:id/release` (428 without `confirm`); `POST /api/trading/decisions/manual`
  accepts `protect` (the exit-rule set) and `extendedHours`.
- 1.8.1 — the ticket options above (buy on any account regardless of the autopilot flag, % / $ /
  shares sizing, available funds, 5-second quote poll).
- 1.9.0 — `GET /api/trading/symbols/search?q=&limit=` (limit capped at 25) and
  `GET /api/trading/reports/movers?kind=`.
- 1.30.0 — `GET /api/trading/reports/congress?limit=` (default 25, capped at 100): `{ status: 'ok' |
  'unavailable', source: 'quiver-congress', windowDays: 90, rows: [{ symbol, buys, sells, net,
  sentiment, notional, disclosureDate, observedAt, source }], note }`.

### API added in 1.9.2 (timed orders, ADR-136 D4)

- `POST /api/trading/decisions/manual` accepts `fireAtEt: { date: 'YYYY-MM-DD', time: 'HH:MM' }`
  (Eastern wall-clock). The response then carries `dated` (the kernel row plus `fireAtWords`) and the
  caller must **not** call `POST /orders` — the trading leg places it at that time. 400
  `fire_at_invalid` says why a time is refused; 503 `scheduler_unavailable` is answered *before*
  anything is written when the leg cannot be armed.
- `GET /api/trading/dated` — the selected book's timed orders, soonest first.
- `POST /api/trading/dated/:id/cancel` — cancels a pending one (409 `not_pending` once it has fired).


### API added in 1.10.0 (cash settlement, ADR-134 D8)

- `GET /api/trading/account` also answers `settlement` — `{ accountType, policy, cash, settledCash,
  unsettledCash, settlesOn { iso, words }, source, settlementDays }`.
- `POST /api/trading/decisions/manual` answers 422 `settlement_blocked` `{ message, settlesOn,
  settlement }` for a buy funded by unsettled proceeds under *refuse*; it carries `settlement` and may
  carry `warning` (a settlement warning, the good-faith advisory, or the scheduler warning — merged
  with " · ").
- `GET /api/trading/accounts` — each entry in `books[]` carries `accountType` and `settlementPolicy`.
- `PATCH /api/trading/accounts/books/:bookId` accepts `settlementPolicy`: `'refuse'` | `'warn'` |
  `null` (400 `settlement_policy_invalid` otherwise).

### API changed in 1.10.1 (timed orders at minute precision, ADR-136 D4 follow-up)

- `POST /api/trading/decisions/manual` — `fireAtEt.time` is now accepted at **any minute** from
  `07:00` to `19:59` ET (the 5-minute grid is gone). The route passes the order shape to the kernel's
  `validateFireAt`/`createDatedOrder`, which is what makes a pre/post-market time possible at all: the
  kernel **fails closed** without it, so a caller that omits `orderType`/`extendedHours`/`timeInForce`
  gets 400 `fire_at_invalid` for every time outside 9:30–4:00.
- 400 `fire_at_invalid` now also names an **exchange holiday** ("The market is closed on Mon Sep 7,
  2026 (Labor Day).") and states the pre/post rule verbatim when a non-conforming order is scheduled
  outside the regular session.
- Scheduling a protected or timed order **re-creates** a `trading-events` leg still on a retired
  cron/timezone (create-or-replace keeps its id, status and execution count), so an existing user
  migrates onto the every-minute cadence without re-arming anything.
- New refusal path for an existing user: because a stale-but-active leg no longer short-circuits, a
  **timed** order now runs that create-or-replace before anything is written — so a scheduler that is
  absent answers 503 `scheduler_unavailable` and a create that fails answers 502, where 1.10.0 would
  have accepted the order onto the retired cadence. Refusing is the honest answer: nothing is at the
  venue yet, and a timed order with no leg would never fire. (A **protected** order is unchanged — its
  leg is armed best-effort *after* the order, and a scheduler failure there is a warning, never a
  refusal, because that order has already gone to the venue.)

### API changed in 1.17.0 (whole-market movers, ADR-143 D5)

- `GET /api/trading/reports/movers` — unchanged request, richer answer. `source` is now either
  `Alpaca screener` or `oshal universe + your watchlist`, and the screener payload adds
  `lastUpdated` (the vendor's own stamp, verbatim, null when it sent none) and `filter`
  (`{ minPrice, assetDirectory }` — what actually ran). `universeCount` appears only on the bounded
  board, because a whole-market board has no scanned-universe count to report.
- No new route, no new permission, and nothing in the request changes: a caller that ignores the new
  fields keeps working, and `kind=volatile` behaves exactly as before.

## Strategy Studio (conversational design + refine-in-place)

The **Strategy Studio** tab is a chat (typed or spoken) with the trading-analyst bot.
A message becomes a research-grounded design: the analyst cites the curated corpus in
`src-routes/trading-strategy-research.ts` (invented citations are dropped at parse),
drafts a `StrategyConfig`, saves it to the caller's Strategy Lab as a candidate, runs
a real ~2-year backtest, and narrates the result (shown + spoken via `/api/voice`).

Follow-up messages **refine the SAME strategy in place** (the workflow-assistant
contract): the current config feeds back into the prompt, only what was asked
changes, and the store resets the forward walk + baseline on the config change.
An unmappable or ambiguous ask returns `{ needsInput, message }` — a clarifying
question in the chat — never an error. Blends are refused conversationally (their
components are embedded snapshots; rebuild them in the Lab). Prompt + parse live in
`src-routes/trading-strategy-studio-prompt.ts`.

Going live stays human-gated: the studio result's **Apply live…** button runs the
same percent-of-profile prompt + `confirm:true` gate as the Lab's Apply, and refining
a strategy that is currently applied never touches the live override (it keeps its
embedded snapshot until re-applied — the response says so explicitly).

## The bot's book facts (1.16.0, ADR-090 specialist context)

A protected bot-node run is **tool-less** — the worker gets no tools and no workspace — so the
accountable `trading-analyst` cannot fetch its own numbers. `createTradingRoutes` therefore
registers a **specialist-context reader** with the kernel (`uses: specialist-context`, so a
framework that predates the channel refuses this package rather than installing the bot blind).
Before every signed dispatch the controller runs that reader under the **ticket owner's** own
authority and appends a closed set of scalar facts to the prompt.

What it reports, **one book per key** and never summed across books
(`src-routes/trading-book-facts.ts`). The keys are fixed slots — `paper`, then `live`, `live2`,
`live3`, `live4` — filled in `listBooks` order, which puts the legacy `live` book (the engine's
book) first:

| key | meaning |
|---|---|
| `<slot>.present` | whether a book occupies this slot at all |
| `<slot>.equity_today` | that book's equity **recorded today (ET)**, or `null` |
| `<slot>.equity_recorded_today` | whether THAT book has today's snapshot |
| `<slot>.equity_prior_close` | that book's prior session's recorded close |
| `<slot>.day_change` / `<slot>.day_change_pct` | derived only when both ends are that book's real figures |
| `<slot>.realized_today_net/_trades/_wins/_losses` | that book's closes today, on the ENGINE's own cost |
| `books.live` / `books.paper` | how many books of each kind the owner actually has |
| `books.unreported` | books no slot could take — non-zero means the bot is not seeing everything |
| `facts.complete` | false when the budget, a store failure, or an unreported book cut the read short |

Four rules it does not bend:

- **One book per key.** The operator has THREE live books. Grouping them behind a single freshness
  gate is what cost him the answer on 2026-09-15: the engine book had a recorded equity of
  42,758.05 while its two sibling accounts had not been snapshotted since the previous session, and
  a figure that reported only when EVERY member was fresh reported nothing at all. A stale sibling
  now costs that sibling's keys and nothing else. A live slot is never filled by a paper book, so
  paper money can never be read as real.
- **It never calls the venue.** The registry's deadline is 2000 ms and it *throws* on expiry, while
  the obvious helper (`tradableSessionDetailed()`) spends up to 8000 ms on the venue clock. Equity
  comes from the recorded daily-equity series the autopilot and the ledger reads already write. A
  closed market, or a venue unreachable all session, means no snapshot today — which reads `null`
  with `equity_recorded_today: false`, never a stale figure and never `0`.
- **It works to its own 1200 ms budget, enforced by a race**, and returns whatever is known with
  `facts.complete: false` rather than letting a wedged query take the dispatch down.
- **It never throws.** A refused read is a dead ticket and a silent thread; unknown facts are not.

The slot set is fixed because the kernel takes the fact keys ONCE, at route-mount time, for every
owner at once, and then refuses any read whose keys are not exactly that set. A key therefore
cannot carry an owner's own book ref (`b-6690e236`) even though the kernel's key grammar would
accept one — the declaration is made long before any owner's books are known. Four live slots
covers the operator's three accounts with one spare; a fifth is counted in `books.unreported` and
drops `facts.complete` rather than being silently dropped.

Today's realized comes from `realizedReport()` in `src-routes/trading-realized.ts` — the same
function `GET /realized` serves, so the surface and the bot cannot disagree about the same day.

**Operational dependency:** the kernel authorizes the read as
`{ app: intelligent-trades, kind: tools, operation: trading_book_facts }`. This package has no
authorization catalog, so under `OSHAL_APPLICATION_AUTHORIZATION_MODE=enforce` that decision needs
an `@app-admin` assignment for the ticket's owner (Users → Access). Without it the read is denied
and the dispatch fails closed — the same provisioning every catalog-less package needs.

Guard: `tests/trading-specialist-context.spec.ts` (real registry, real mounter, real manifest).

```bash
OSHAL_FRAMEWORK=<oshal-checkout> node <oshal-checkout>/node_modules/vitest/vitest.mjs run   --config vitest.config.mjs tests/trading-specialist-context.spec.ts
```

## The bot's market facts (1.18.0, the other half of the same channel)

The book half above answers "how did **we** do". It could not answer "how did the **market** do",
and that gap had a visible cost: asked for today's market performance, the accountable bot reported
the operator's equity to the cent and, in the same answer, said *"the worker couldn't access
real-time index or market-mover data."*

Nothing was broken. The paper key entitles the vendor's screener, the screener ships in the
framework, and `GET /reports/movers` has used it since 1.17.0. The bot simply could not reach any
of it — **a tool-less worker cannot call a route**, and the fact set, which is the only thing it
*can* see, carried no market number at all. 1.18.0 declares them
(`src-routes/trading-market-facts.ts`):

| key | meaning |
|---|---|
| `market.spy_change_pct` / `market.qqq_change_pct` / `market.dia_change_pct` | each index proxy's day change, from its own two daily closes |
| `market.top_gainer_pct` | the best percent on the whole-market screener board, after the shipped price and asset-directory filters |
| `market.top_loser_pct` | the worst percent on the same board |
| `market.screener_available` | whether the whole-market board answered at all |
| `market.age_seconds` | how old the figures are — `0` when freshly read, the real age when served from cache |
| `market.complete` | true only when all three proxies priced AND the screener answered |

Both halves are registered as ONE declaration (`TRADING_SPECIALIST_FACT_KEYS`, 62 of the kernel's
64-key cap) and read **in parallel**, so the market numbers cost no additional wall-clock time
against the registry's 2000 ms deadline.

**Scalars only, so no symbols.** The kernel's `SpecialistFact` is `number | boolean | null` by
design — the channel carries no raw content. A *named* mover ("NVDA +7.2%") is a string and cannot
cross it. What crosses is the shape of the session: direction from the three proxies, dispersion
from the board's extremes. The bot is never told which ticker produced them and must not imply it.
Naming movers to the bot would mean widening the kernel's fact type, which is a framework decision,
not a package one.

Three rules, for the same reason the book half has its own:

- **No key, no network.** `marketDataConfigured()` is checked first, so a deployment with no market
  credential spends nothing and reaches nothing — it reads all-null immediately.
- **Cache first, and stale beats nothing.** A good read is held for 60 s. A refresh that misses the
  budget is still answered from the last good snapshot with its **real age** on `market.age_seconds`,
  so a cached number is never passed off as live. Past 15 minutes the snapshot is dropped: at that
  age "unknown" is honest and "stale" is a lie about the session. Measured from the box, the vendor
  answers in 56-85 ms warm and **1324 ms on a cold connection** — which is why the refresh that
  loses the race is not abandoned, but left to fill the cache for the next dispatch.
- **It never throws, and never fabricates.** A failed leg costs its own figures and sets
  `market.complete: false`. A field the vendor did not send stays `null`; a flat session reads `0`
  because it *is* zero.

Guard: `tests/trading-market-facts.spec.ts` — the screener half over a REAL `node:http` vendor on
127.0.0.1 via `ALPACA_SCREENER_BASE_URL`, plus the no-key, budget, cache-age and never-fabricate
cases. The declaration itself is proven through the real registry in
`tests/trading-specialist-context.spec.ts`.

```bash
OSHAL_FRAMEWORK=<oshal-checkout> node scripts/run-trading-specs.mjs
```

## What stays in the OSHAL framework (ADR-093)

The ENGINE and the autopilot: `src/features/trading` (broker adapters, market data,
algorithms, sizing, risk policies), every `src/app/trading-*.ts` module —
`trading-engine.ts` (`placeDecisionOrder` with the env-level `live_blocked` gate:
`TRADING_LIVE_ENABLED` + explicit confirm — kernel-guarded by
`tests/unit/risky-write-guards.spec.ts`), `trading-schema.ts`, the 8
dispatch/reconcile loops, the strategy-lab sim/ops/store, config overrides,
strategy params, the equity/rotation/peaks stores — plus
`trading-routes-helpers.ts`, the bot containers + registries, migrations
034/035/072, all `TRADING_*` env, the schedule pins, `strategy-log.md`, the
watchdog + daily-recap CLIs, and the default ribbon tile.

## Build

The **Schwab forward-bar controls** on Strategies → Tuning use the signed-in operator's existing
connector. Probe checks dated ES/CL quotes and OHLCV samples separately and returns only
status/count/coverage. Manual capture and explicit enable collect closed dated-contract 30-minute
bars into a forced-RLS, owner-private table; stop removes the capture schedule but retains bars.
The enabled collector runs hourly or half-hourly without placing orders or starting a study. The
operator plans a separate one-time historical backfill. Kibot is a future data-streaming discussion,
not a prerequisite. A quote or equity candle is never treated as a Futures bar. Recent Schwab ES/CL
bars and one-shot private storage were verified on the installed connection. A short canary
dispatched twice successfully on the installed scheduler, then returned to hourly. Signed-in
console click-through, committed-image promotion, historical depth, gap integrity and
research-source admission remain separate acceptance checks.
The current configurable research schedule still uses its existing archive source.

Strategies → Tuning configures bounded, paper-only ADR-116 permutation studies through
`/api/trading/autopilot/futures`; UTC cron, roots,
timeframes, Kibot source/container path, rolling-or-fixed end policy, walk-forward split, source-date
lag and per-window OOS trade-count floors, and reviewed stage-grid axes are editable
without environment-file changes. Run/pause/resume/stop are separate from the stock advisor; stopping
the latter does not delete Futures. A run returns an ID promptly and its expandable, owner-scoped
report settles in the console ledger. No route here places an order or promotes a study. The current
worker is deterministic. Completed runs offer an interactive, tool-less Futures research reviewer
through the owner's hosted provider. Reviews explain the evidence and may propose validated stage
grids; loading a proposal changes only the form until Save is chosen. The reviewed study is restored
with its proposal, so a grid is not accidentally applied to unrelated controls. Review failures and
retries are durable and do not change the study's outcome. Source-date lag defaults to 7 days against
the resolved study end (1–366 configurable); coarse bar-start timeframes may need a larger limit.
This is not real-time quote freshness. The sample floor defaults to 10 trades in every OOS window
(1–100,000 configurable). Deficient windows remain explicitly insufficient and reviewable, while
meeting the floor does not claim statistical confidence. Old runs without receipts are unassessed.
Proposals preserve these operator-owned gates. Requires framework migrations 159/160 and its
matching bound-workflow implementation before installing this package. Install the optional
`futures-research` companion, enable `futures-research-worker` in Bots, and explicitly select
**Queue research-bot review after new evidence** in the Tuning form to use scheduled reasoning.
This defaults off, uses the owner's configured hosted provider, and incurs provider cost. New
historical or settled forward evidence gets an owner/run/attempt-bound workflow ticket; failed
studies and identical settled evidence do not. Pending calls alone do not trigger another review.
Current schedule opt-in and operator access are checked again before dispatch. Queued state and
ticket identity are shown beside the run; proposals still require explicit Save. Installation
alone does not enroll users, and the equities workflow is unchanged.
The separate default-off forward-call controls select dated contracts, archive zone,
horizon, freshness, outcome tolerance and bounded replay history. Requires migration 161
and `futures-forward-receipts` in the matching framework. The locked strategy replays raw
same-contract bars; actual database issuance, frozen inputs and later directional outcomes
are distinct from historical OOS or real trade P&L. Missing/revised data stays unscored;
abstentions are not accuracy successes. The console lists receipts and loads full frozen
inputs on demand. Pausing the loop pauses forward work. No automated rolling, order
placement, proposal adoption or probability claim is added. With the matching framework, reviews
freeze the latest 25 graded and 25 other owner receipts for the configured roots, separately from
historical evidence. The console shows supplied/available counts, distinct contract/model/study/
horizon cohorts and frozen citations; the bot must cite the exact forward context. Overlapping
horizons are not independent. Flat/unscored calls are not wins, and pooled strategy accuracy is
not claimed. Completed reviews replay their original context; a later run can review newly settled
outcomes even when historical OOS is unchanged. Identical settled evidence is visibly skipped;
an explicit review can still be requested. Outcome-informed grids are exploratory and need a new
untouched holdout; Save remains the adoption boundary. Deployed nightly/provider-cost receipts,
matured real forward evidence and paper-book acceptance remain open. The full as-built/remaining split is in the framework's
`docs/apps/trading/futures-research-loop.md`.

Trading 1.26.1 corrects the interactive reviewer's manifest declaration: omitting `container`
registers it inline; explicitly naming `oshal-api` is rejected by the kernel. The dedicated
scheduled worker remains in the optional companion package. `futures-research-review.spec.ts`
now passes the shipped manifest through the actual kernel reader and runtime mapper, not just
a YAML parser. This guard reproduced the installed 1.26.0 load refusal before the correction;
it does not claim provider execution or installed nightly acceptance.

Trading 1.27.0 displays each market's optimizer computation receipt: computed this run, report
reused from an exact owned run, or unassessed when an older framework/run has no receipt. Expand
the evidence to see input/report fingerprints. With the matching framework, reuse rereads the
archive and checks current source freshness before skipping optimization; changed consumed data,
settings or completed windows recompute. Reuse expires on API restart/deployment. A longer
incomplete tail can refresh source dates/counts without repeating historical optimization.
Forward settlement and review of newly matured outcomes still run. Reuse is not a passing sample
or promotion decision, and no new opt-in, schedule write or provider request comes from rendering
it. The review console suite exercises the actual loop handler with fixture HTTP results and
escaped source-run IDs; the framework supplies real-file and private-worker/JSONB reuse guards.

Local console guards: `OSHAL_FRAMEWORK=<framework-checkout> npx vitest run --no-file-parallelism`
from `trading/`. `futures-predictions.spec.ts` crosses the real router with a fixture ledger
and actual browser handlers; `trading-surface-expansion.spec.ts` exercises normalized schedule
creation. The framework's prediction suites supply real CSV, worker and private PostgreSQL
companions. Local tests do not establish deployed nightly or market performance acceptance.

Trading 1.28.0 adds a default-off **Notify me when stale, empty or unconfigured source data
blocks a run** checkbox in Tuning. Save explicitly to apply it. With matching framework migration
163, each such failed run (nightly or Run once) can attempt one owner notification using the
existing Notifications topic `futures-source`, falling back to the user's default routing.
Quiet hours and mutes still apply; skipped messages are not deferred. Each run displays its
source evidence and disabled/pending/claimed/delivered/skipped/failed/unknown receipt. A claim
is not proof of delivery. Timeouts or interrupted receipt writes remain uncertain and are never
automatically resent. A subsequent failed run has its own attempt; there is no cross-run deduplication.
Neither the checkbox nor displaying a receipt changes source freshness limits, starts provider
review, imports bars or approves trading. Local tests use real worker/files and private PostgreSQL
with fixture notification transports; installed channel delivery requires separate acceptance.

Trading 1.26.0 also provides **Import Futures archives into the shared bar store** in Tuning.
It requires `futures-archive-import` and owner migration 162 after the shared-bar migration 096.
Use the form's roots, absolute server directory, volume floor and UTC date range; explicitly choose
the archive clock and 1Hour/1Day sources. Preview records an owned bounded manifest without shared
bar writes. Inspect coverage and the fingerprint, type `IMPORT SHARED FUTURES BARS`, then select
the exact ready receipt to import. Source re-reading must match; conflicts roll back every insert,
and identical repeats preserve existing rows. Legacy source/clock tags are not silently replaced.
Raw unadjusted front-month data becomes true UTC bar opens; daily files represent local calendar
days, not settlement. Model coverage is not complete-vendor or underlying-minute proof. Limits:
eight roots, ten years, one million output bars, 128 MiB/file, one active ten-minute worker.
Refresh shows the owner's latest twenty receipts. No study Save, provider request, order or nightly
archive refresh is implicit. `futures-archive-import.spec.ts` tests mounted routes with a service
fixture and actual browser handlers; core supplies real-file/worker/private-database companions.
Installed archive import and repeat receipts remain separate acceptance work.

Trading 1.29.3 adds owner-gated Schwab Futures probe and private ES/CL capture controls in
Strategies → Tuning. The route only brokers the signed-in owner's connection; bounded hourly or
half-hour collection, explicit stop and coverage status are separate from research scheduling and
orders. The installed one-shot and short scheduler canary are recorded in the framework Futures
runbook. Normal deployment and the signed-in capture-status check were subsequently completed
with Trading 1.29.5, as recorded below.

Trading 1.29.4 adds active ES/CL session-model diagnostics to that private capture status. Each
current contract reports observed/expected closed 30-minute buckets, missing and trailing buckets,
gap runs, and out-of-session rows over at most five days, starting at its first captured bar.
Closed-market hours do not create gaps; an unobserved contract has no denominator. This is a
forward-source health estimate, not complete historical coverage or permission to run a study.
The route returns no OHLCV rows or connector credential. The matching framework build was
installed with Trading 1.29.5.

Trading 1.29.5 adds an explicit preview-and-confirm catch-up for the currently active dated ES/CL
contracts. The operator selects at most 14 UTC dates within 180 days; the preview names the
contracts and maximum provider requests, and a changed preview is refused before a token lookup.
Closed bars enter the same owner-private immutable store. This cannot rebuild expired front-month
contracts or a roll-adjusted multi-year archive, and it never starts a study or places an order.
The matching framework image was installed on 2026-09-26; the owner signed in and verified
capture status, stored counts, coverage and the preview controls. The browser's own catch-up
confirmation was not used; the approved bounded catch-up ran in the API container.

Trading 1.29.6 adds **Schwab private captured bars** to the bounded Futures research source
selector. The matching framework worker reads only the signed-in owner's stored dated ES/CL
30-minute bars, converts them to exchange wall time after checking true-UTC session coverage,
and resamples to 1Hour or 1Day. A missing or malformed session bucket or a roll without
overlapping outgoing/incoming bars refuses the
study before optimization; the optional source notification reports the refusal. No container
archive directory is used. This does not turn today's current-contract capture into a complete
front-month history: a one-time historical source/import path and enough in-sample/OOS windows
are still needed. Forward prediction calls remain file-only and off for this source. Saving a
schedule never places an order or promotes a strategy. Local PostgreSQL/worker tests and the
actual console form prove the source boundary; an installed real-source nightly study is not
yet accepted.

Trading 1.31.0 completes the client half of ADR-143's display-only market stream (D3 staleness,
D9 wiring). `tools/ui/quote-stream.js` keeps hello's `feed` and `staleAfterSec`; a one-second sweep
greys every `[data-stream-symbol]` cell whose last print is older than that and rewrites the ticket
as-of to `stale · last <FEED> print <time>`; the feed pill is built from hello's feed name and shown
only while a print is fresh; a silent stream hands the ticket back to its 5 s poll so a price never
freezes unlabelled. The ticket's price and the positions table's Last / Mkt value / Total $ / Total %
cells carry `data-stream-symbol` (Today $/% stay the broker's values, said in the table foot); a
symbol looked up inside the ticket and a closed ticket both re-sync the stream instead of stopping it.
`GET /stream` now subscribes the kernel to hello's accepted list only, so a dropped tail no longer
takes listener slots while the browser is told it is polling. Guards: the loopback relay spec grows
the ADR-named cases (JSON 400 before any SSE header, book beats mode, the exact five-key print frame,
a Schwab book held open across heartbeats, the cap-derived dropped tail, and a source/twin import
allowlist), and a new `tests/trading-quote-stream-client.spec.ts` runs the shipped script in a
`node:vm` sandbox with a fake EventSource. Still separate acceptance work: the operator arming
`TRADING_STREAM_ENABLED` and a dated regular-hours paper-ticket print/reconnect observation.

Trading 1.30.0 adds the **Congress disclosures** list on the Research stock tab and its route,
`GET /reports/congress`, over core's bounded `recentFeedMetricPoints` read. Every date shown is
the disclosure (ReportDate) day, printed as that calendar day in every timezone. Rows without a
recorded `observedAt` are never shown; core wrote those before it keyed the series on the report
day. A core without the read answers `unavailable`. Install this after the core change that adds
`recentFeedMetricPoints` and `observed_at` is deployed.

Trading 1.29.7 declares `uses: world-data` for the research route's existing shared-world-index
reader. This is a manifest compatibility floor only: a core without the declared kernel skill
refuses the package before mount. The World application surface remains optional; no order, capture,
strategy or schedule behavior changes in this release.

Trading 1.29.2 adds the owner-scoped watchlist projection for dated congressional disclosures. The
projection reads the shared World metric head in one bounded query, retains the Quiver source and
disclosure timestamp, and renders the result beside each watchlist symbol. This is a read-only
source/package slice; a live TSDB receipt is still required before the political-trades backlog item
can close.

Trading 1.29.1 adds a rendered-console acceptance guard for the Futures research loop. The guard
executes the shipped Strategies → Tuning renderer, checks that roots, UTC cadence, walk-forward
and permutation controls, research-bot review, source alerts, forward prediction/outcome settings,
archive controls and pause/resume/stop actions are all present, then invokes Save against a captured
owner-scoped route seam. It proves the operator surface is wired without inventing market evidence;
it does not establish an installed schedule, archive import, provider review, nightly result or
matured forward outcome. Futures remains open for those real receipts.

Trading 1.29.0 adds the Phase 2 half of ADR-143's display-only market stream. The kernel owns the
single default-off Alpaca IEX websocket; this package exposes only an owner-authenticated,
same-origin `GET /api/trading/stream?book=&symbols=` SSE relay. The hello frame names the feed,
staleness threshold, accepted ticket-first symbols and dropped tail. Print frames are allowlisted to
`symbol`, `price`, `size`, `asOf` and `feed`; no venue URL, key or token reaches the browser. Schwab
books and disabled/entitlement-blocked streams stay on the ordinary quote poll while the SSE
connection remains held with heartbeat comments, so the surface never blanks. `GET /quote` now
returns the venue trade timestamp and uses `asOf: null` only when the provider has no stamped trade.
The ticket and positions table patch on prints and fall back to polling when the stream is not
active. Local package guards cross a real loopback HTTP/SSE server; deployment, operator arming and
a dated regular-hours paper-ticket print/reconnect observation remain separate acceptance work.

```bash
node scripts/oshal-app.js build trading --framework <oshal-checkout>
node scripts/oshal-app.js validate trading
```

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **64 / 256 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| trade-decision | trade decision | T2 | none | template | not yet measured | none recorded |
| strategy-draft | strategy draft | T2 | none | disable | not yet measured | none recorded |
| strategy-studio | strategy studio turn | T3 | none | disable | not yet measured | none recorded |
| futures-study-review | futures study review | T3 | none | disable | not yet measured | none recorded |
| earnings-release-read | earnings release | T1 | none | disable | not yet measured | none recorded |
| trading-decision-ticket | trading decision ticket | T4 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->

Native execution-history evidence (1.33.4): the authenticated read-only
`GET /api/trading/reconciliation/history` takes an opaque `accountId`, its `connection`,
and RFC3339 `from`/`to` timestamps (at most 55 days). The kernel resolves the exact
current caller's account and returns normalized fills plus explicit unsupported records.
Failed reads and ambiguous history cannot certify a clean ledger. This endpoint does
not place orders, arm accounts or apply historical corrections.

Execution file (1.62.11): `GET /api/trading/reconciliation/history/export` (the receipt) and
`GET /api/trading/reconciliation/history/download` (the file) take the same `accountId` and
`connection`, one exact window (`from`/`to` as ISO timestamps, at most a year) and the
account's shown `digits` for the file name, and the `sha256` digest of the exact CSV the
person reviewed on the page. Both later reads hash their actual bytes and refuse content
changes, including fills whose new values have the same count and byte length. The
receipt includes the digest and binds it into the final download link. Both read that window through the same
account-bound history read in 55-day chunks, verify it as the history page does and build
its 15 CSV columns; they answer the signed-in caller only, with `Cache-Control: no-store`, and
a failed, foreign or inconsistent read makes no file. The page saves the file from this link
(a page inside the cockpit frame saves no Blob download). The saved report works the same way:
`GET /api/trading/paper/reports/:reportId/export` and `/download`.

History status (1.33.5): a completed or failed history read replaces the loading sentence.
The October 14 reconciliation appended only venue-proven missing closes and preserved
original rejected records. The current ledger is mirrored into native owner scope; remaining
historical exceptions are documented in `BACKLOG.md`. No live orders or arming were performed.


Native historical reconciliation (1.33.6): open an owned Schwab account and choose
**Reconcile ledger**. The preview resolves recovered historical books against a fresh
Schwab account binding, reads the last year of equity executions, and checks current
holdings both before and after the history read. It shows matching symbols, proved
missing historical closes, and review exceptions. An account without filled engine
history is identified separately; its manual holdings are not enrolled.

To record proposed closes, review the details, select the acknowledgement and choose
**Record verified closes**. Apply refetches venue evidence, requires the same preview
fingerprint, witnesses the native ledger in an atomic transaction and records a paired
historical decision and close. Changed evidence or ledger rows require another preview.
The native correction leaves original rejected rows, historical exceptions and book
arming unchanged. It never places a broker order. These corrections affect the native
ledger; legacy automation has a separate ledger. Real broker order execution on the
native kernel remains unavailable. A lost apply response requires a new preview;
deterministic identities and ledger replay prevent booking the same close twice.

The required native Schwab gate includes the pure planner, shipped route workflow and
desktop/phone contracts. Test Lab lists those cases. A separate kernel PostgreSQL
integration case checks paired native writes, rollback, caller isolation and concurrent
snapshot refusal. Synthetic provider evidence is labelled fixture data in these tests;
it does not replace original-session installed acceptance.

Jarvis stock data (1.33.7): ask Jarvis or the Trading analyst for a stock quote,
company research, or price history. The analyst uses the Trading module's declared
`trading_symbol_search`, `trading_stock_info`, and `trading_stock_chart` API tools;
symbol search currently matches ticker prefixes, not company names. These reads use the caller's own
connected market-data source and require Trading access. They cannot place orders.
Research reports the quote source, exchange timestamp and delay note, alongside
explicit reasons for unavailable sections. Native annual financial summaries use public SEC statements (1.33.14); company news uses the caller’s optional Finnhub connection (1.33.15). Missing values are never a successful zero result.
Chart intervals are 5Min, 15Min, 1Hour, 1Day (default), and 1Week.
The Test Lab case `native-jarvis-stock-tools` checks declarations and persona rules;
the native kernel's `jarvis_trading_data` integration exercises real Jarvis HTTP,
actual Trading process routes and per-caller normalized provider fixtures. The
scripted model and provider data are test seams, not a live Schwab acceptance run.

Source-suite loading (1.33.8): `OSHAL_FRAMEWORK=<framework checkout> node
scripts/run-trading-specs.mjs` now resolves the actual shipped JavaScript archive
and paper helpers. All 34 suites load, exposing 501 cases instead of 287. The
book-facts TypeScript import now matches its existing compiled peer. The full
source gate remains red on four separately tracked T7/T10 cases; loading the
suites is not a claim that those remaining checks pass.

Selected-book readiness (1.33.9): the status explanation now comes from the same
account-bound broker reader used to check the selected book. It no longer asks an
unbound default reader for the reason, which could describe a different login.
The existing Test Lab rail-guard case includes an actual-router regression for
this behavior; no broker data read or order is needed to report readiness.
The full source run now executes 502 cases: 499 pass, with three T10 guard/fixture
failures still open. The native shipped-handler checks and strict compilation are
separate from that remaining legacy-source gate.

Source gate restored (1.33.10): all 34 suites pass all 502 cases with no skips.
This supersedes the remaining T7/T10 failures recorded in 1.33.8 and 1.33.9 above.
The Futures source case checks the shipped reviewer/persona and legacy inline
bot mapping. Whole native manifest admission is tested by the Rust kernel's
`jarvis_trading_data` and `home_summaries` integration tests, rather than the old
TypeScript schedule parser. Signed-in live-provider acceptance remains separate.

Company-name lookup (1.33.11): Jarvis can call `trading_company_search` with a name
such as NVIDIA before requesting a quote. The authenticated
`GET /api/trading/companies/search?q=NVIDIA` route reads the existing [SEC company
directory](https://www.sec.gov/files/company_tickers.json), returns at most 25 real
matches and labels the source, cache fetch time and age. Cache fetch time is not
the company's filing time. Ambiguous names require the person to choose a company.
A directory entry does not prove broker tradability, a current quote, or financial
fundamentals; those remain separate reads. A failed or malformed directory is a
503 unavailable result, never a successful empty search. No accounts or orders
are read or written by this lookup.

The `native-company-directory` Test Lab registration includes actual shipped
route tests with explicit SEC fixtures. Stock-tool metadata names its YAML
runtime dependency and runs in a package-only layout. Native Test Lab catalog
registration is separate from sealed suite execution, which remains tracked in T1.
The mandatory Store native Trading glob includes these directory, Research and
native paper UI cases, with no live DB or broker orders involved.

Native Test Lab execution: all maintained suites are registered in `tests/test-lab.yaml`.
The kernel's **Run suite** action executes supported package Node/browser tests in a
separate pinned container and retains the operator's measured results and source
provenance. Readiness is a separate action. Unsupported runners or missing fixtures
remain pending; skipped cases are partial. See `BACKLOG.md` T1 for remaining scope.

Jarvis model selection and local-account proof (2026-10-15): kernel `6ccfcb1`
adds provider-independent defaults for exact package/bot pairs running inline, with
caller choice and unrelated fleet/worker routing preserved. The actual local Codex
account received the declared stock tools and completed the native Jarvis → Trading
integration with synthetic market data. This proves that tested instruction/tool path,
not live brokerage acceptance or universal model reliability. Managed CLI sign-in
remains a local experiment: [OpenAI's authentication guidance](https://learn.chatgpt.com/docs/app-server#auth-endpoints)
excludes hosted services from that mechanism. Shared OSHAL needs a suitable API provider
or registered Sign in with ChatGPT integration before activation. Production selection
is unchanged; signed-in live-data conversation acceptance remains T14.

Annual financial summaries (1.33.14): Research reads the SEC's public standard US-GAAP
and IFRS revenue/net-income concepts through existing admitted egress. It displays annual
reporting dates, currency, filing date, retrieval time and an exact source link. Revenue,
net income, growth and margin keep their individual missing reasons. Ratios require the
same annual context and currency; growth also needs an adjacent prior-year comparison
in the same filing/concept. Comparative filing `fy` is not presented as the period's
fiscal-year label. Newer annual periods outrank old revenue tags. Custom/unsupported
facts, conflicting values, failed sources and missing concepts stay unavailable.

This public statement read needs no new key or broker connection. Quotes and charts
still require their own market-data access. The component and route tests use synthetic
financial data; a separate probe verifies the reader against real SEC responses.
Installed 1.33.14 acceptance on 2026-10-15 verified actual NVDA annual figures and SEC
provenance in the original signed-in Chrome session. The installed Test Lab measured
22 summary tests and one desktop/phone browser test, all passing without skips and
with verified cleanup (artifact `3a008cd694df`, before this documentation-only update).
The embedded cases
`native-sec-financial-summary` and `native-sec-financial-browser` exercise these contracts;
the browser case drives the actual financial route and renderer at desktop/phone widths.


Company news (1.33.15): native Research uses your optional Finnhub connection from
Settings → Connections. The kernel places its credential on the declared Finnhub host;
Trading never receives the key. Each request reads the last seven days for one symbol,
returns up to 25 newest matching articles and retains publisher, publication date,
source coverage and retrieval time in the screen and handoff. Finnhub limits this
endpoint to North American companies. Duplicate, invalid, old, future or mismatched
items are excluded and counted. Successful empty results and provider/authorization/
throttling failures are distinct. No cached result bypasses a caller's current connection.
The embedded `native-company-news` and `native-company-news-browser` cases verify the
actual reader/route/renderer with named synthetic data, including desktop/phone layouts
and unsafe links. On 2026-10-15, original signed-in Chrome acceptance displayed actual
Finnhub NVDA headlines with publication/publisher and retrieval/coverage provenance.
The installed Test Lab measured 18 summary checks and one desktop/phone browser check:
all passed without skips and with verified cleanup, artifact `756b740c5e78` before this
documentation-only update. See BACKLOG.md T5 for remaining native market-data scope.
Provider contract: https://finnhub.io/docs/api/company-news and the official client
https://github.com/Finnhub-Stock-API/finnhub-go/blob/master/api/openapi.yaml.

Whole-account transition reviews list eligibility for every action. Explicit stale-quote, timestamp, fractional and reserved-protection exceptions stay with the affected holding; unverified quote sources, unknown orders, authority failures and buy-funding checks remain blocking. Larger reviewed dollar sales run first, one broker request at a time after reconciliation. Deferred positions remain pending and visible; a cycle is not reported complete while they remain.

Account management restores the original owner’s latest exact strategy and broker-stop reviews across reloads and cockpit tabs, including the reviewed capital cap and management scope. Expired or unavailable drafts stay visible with activation disabled and an explicit refresh action. Execution controls use the shared theme tokens and appear before research. A page read never prepares a new mandate, activates authority or submits an order.

### Daily account strategies (model version 3)

The two daily ETF models use separate account rules. `quant-margin-daily` admits only a
confirmed taxable margin account, ranks a fixed six-ETF universe with price momentum
and volatility, and caps gross exposure at 75%. `retirement-defensive-daily` admits a
confirmed retirement registration with a broker CASH account, uses fixed defensive
allocation limits, caps gross exposure at 80%, and waits for settled sale proceeds.
Neither model permits borrowing or shorts. These are separate from the Quant desk's
stock-quality proposal, which remains review-only without point-in-time validation.
That stock proposal requires this owner’s saved taxable registration plus broker
MARGIN. Retirement and unclassified accounts receive no stock targets or implied
all-cash transition; older snapshots must be refreshed before targets are shown.

Configurations are saved as owner-isolated strategy records. Account profiles retain
the assigned strategy; watches, signal risk state, native approvals and reconciled
execution cycles are persisted independently. Deployment defaults do not assign an
account or replace an existing configuration. Account metadata updates that omit a
strategy preserve the saved assignment, and an active assignment cannot be silently
cleared or replaced through a profile update. Changing a version's fixed universe,
algorithm, cadence or account class requires a new model version and new evidence.

Both models reassess each completed exchange session. Closing-price hard/trailing
exits and momentum/trend exclusions can remove a holding; an exited instrument may
qualify again on a later completed session. A protective fill recorded before cycle creation also blocks an old-signal
repurchase. Broker execution or close times determine the exit session; refresh
timestamps do not extend the wait, and an undated fill defers only that symbol.
There is no monthly re-entry lock. Native
intraday protection has separate authority and is not simulated by a close-only replay.
Whole-share orders retain fractional residuals and include their value in exposure.
A stale quote for an unrelated residual does not authorize dropping its value or block
independently eligible actions.

The shipped daily decision function serves replay and scheduled execution. Replays
use next-session close execution proxies, 25bps per side including modeled slippage,
zero cash yield, price-return benchmarks, a chronological second-half diagnostic,
and a doubled-cost replay. Live limit fills and intraday protection can differ. A
live daily strategy must have 252 evaluated sessions, 126 second-half sessions,
positive net full/second-half returns at ordinary and doubled costs, Sharpe at least
0.5, and drawdown no greater than 15% for margin or 10% for retirement. The exact
approved capital is replayed again before review and execution. A new daily approval
review requires a study ending at the latest completed exchange session; existing
approvals do not acquire a deployment-triggered revalidation requirement. A completed simulation
with failed validation cannot start a live watch or activate a mandate.

Daily terms require the matching native account-class/cadence support. A monthly
native approval cannot substitute, and every order requires the immediately preceding
verified exchange session. An older native release refuses daily activation explicitly.
An interactive, exact account review remains the activation path; saving a preset or
running a backtest submits no broker order. Existing monthly strategies remain supported.

`tests/native-daily-strategies.test.js` exercises the actual HTTP routes with named
synthetic SQL and native-broker fixtures, including wrong-account/retirement refusal,
failed evidence, exact capital, acknowledged fills, durable cycles, source compatibility
and fractional residuals. The full native suite additionally needs an explicitly
disposable `OSHAL_TEST_POSTGRES` fixture. No test targets a live brokerage account.
