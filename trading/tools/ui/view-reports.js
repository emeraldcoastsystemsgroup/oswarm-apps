/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                    | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com   | Replace person-facing OSHAL product references with Open Swarm / plain app names (BRAND-4).
 */
/* trading/ui/view-reports.js — VIEW 'reports' (ADR-136 D1/D2): Performance + Trade journal per account.
 *
 * Classic script; depends on app.js globals (BOOK/MODE/DISP/BOOKS/SUB, esc(), bookLabel(), subTabs(),
 * acctContextBar()/wireAcctContextBar(), stale()). The account is chosen with the shared "Acting on"
 * bar, which re-renders THROUGH navigate() — so the render token bumps, the URL carries the account,
 * and DISP follows. (A silent in-place rewrite of BOOK let an in-flight response for the previous
 * account paint under the new one — the 2026-09-03 review finding this replaces.)
 * loadPerformance()/drawPerformance()/loadJournal()/renderTrade() are account-view globals defined in
 * view-account.js — called here, never redefined. Positions across accounts live on the Accounts page.
 */

/* ── view entry ──────────────────────────────────────────────── */
async function renderReportsView(token) {
  main.innerHTML = '<div class="panel"><h2>Reports</h2>' +
    '<div class="sub">Your Open Swarm briefing and local paper accounts. Performance and the trade journal use the selected account.</div></div>' +
    acctContextBar('reports below are for this account') +
    '<div id="viewTabs"></div>';
  if (stale(token)) return;
  wireAcctContextBar();
  subTabs('viewTabs', [['oshal','Open Swarm report'],['paper','Local paper accounts'],['perf','Performance'],['journal','Trade journal']], SUB || 'oshal', (k) => {
    if(k==='oshal')renderOshalReport();else if(k==='paper')renderLocalPaperAccounts();else if (k === 'perf') loadPerformance(); else loadJournal();
  });
}
