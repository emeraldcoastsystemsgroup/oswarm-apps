'use strict';

/* ── Live Portfolio Risk & Kernel Circuit Breakers (Account View) ───────── */
async function loadLiveRiskCard(token, acct) {
  const host = $('liveRiskCard');
  if (!host) return;
  try {
    const qs = acct && acct.accountId && acct.connectionKey
      ? '?accountId=' + encodeURIComponent(acct.accountId) + '&connectionKey=' + encodeURIComponent(acct.connectionKey)
      : '';
    const j = await api('/portfolio/risk' + qs);
    if (stale(token)) return;
    if (!j || !j.risk || j.risk.status === 'no_positions' || j.status === 'no_accounts') {
      host.innerHTML = '';
      return;
    }
    const r = j.risk, b = j.breakers || {};
    const brPill = b.available
      ? (b.halted ? '<span class="pill err">CIRCUIT BREAKER HALTED</span>' : '<span class="pill ok">breakers clear</span>')
      : '<span class="pill">breakers n/a</span>';
    const capacity = b.available && b.ticketCapacity
      ? ` · Live ticket ledger: ${esc(b.ticketCapacity.accountRows)}/${esc(b.ticketCapacity.limit)}${b.ticketCapacity.archivalRecommended ? ' (archival recommended)' : ''}`
      : '';
    if (r.status !== 'ok') {
      host.innerHTML = '<div class="panel"><h2>Portfolio risk &amp; circuit breakers ' + brPill + '</h2>' +
        '<div class="sub">Gross exposure: <b>' + esc(r.grossExposurePct) + '%</b> · HHI concentration: <b>' + esc(r.concentration && r.concentration.hhi) + '</b> (effective holdings: ' + esc(r.concentration && r.concentration.effectiveHoldings) + '). Need ≥ 20 aligned daily sessions for VaR/Beta (' + esc(r.alignedSessions || 0) + ' available).' + capacity + '</div></div>';
      return;
    }
    const v = r.var || {}, c = r.concentration || {};
    const kpis = [
      ['1d VaR (95%)', '-' + esc(v.historical95Pct) + '%', money(v.historical95Usd)],
      ['1d CVaR (95%)', '-' + esc(v.cvar95Pct) + '%', money(v.cvar95Usd)],
      ['SPY Beta', r.spyBeta != null ? esc(r.spyBeta) : '—', 'Vol ' + esc(r.annualVolatilityPct) + '%'],
      ['Concentration', 'HHI ' + esc(c.hhi), 'Eff. bets ' + esc(c.effectiveBets)],
      ['Cornish-Fisher', v.cornishFisher95Pct != null ? '-' + esc(v.cornishFisher95Pct) + '%' : '—', v.studentT95Pct != null ? 't-VaR -' + esc(v.studentT95Pct) + '%' : ''],
    ].map(([l, val, sub]) => '<div class="kpi"><div class="n">' + val + '</div><div class="l">' + esc(l) + '</div><div class="s">' + esc(sub) + '</div></div>').join('');
    const stressRows = (r.stressScenarios || []).map((s) =>
      '<tr><td>Market ' + esc(s.marketShockPct) + '%</td><td class="num neg">' + esc(s.estimatedPortfolioPct) + '%</td><td class="num neg">' + money(s.estimatedDollarImpact) + '</td></tr>'
    ).join('');
    const rpRows = (r.riskParityDrift || []).slice(0, 6).map((x) =>
      '<tr><td><b>' + esc(x.symbol) + '</b></td><td class="num">' + esc(x.actualPct) + '%</td><td class="num">' + esc(x.riskParityPct) + '%</td><td class="num">' + (x.driftPct > 0 ? '+' : '') + esc(x.driftPct) + '%</td><td class="num">' + esc(x.riskContributionPct) + '%</td></tr>'
    ).join('');
    host.innerHTML = '<div class="panel"><h2>Portfolio risk &amp; live circuit breakers ' + brPill + '</h2>' +
      '<div class="kpis">' + kpis + '</div>' +
      (rpRows ? '<div class="sub" style="margin-bottom:6px">Risk-Parity drift (aligned ' + esc(r.alignedSessions) + ' sessions through ' + esc(r.window && r.window.end) + ')' + capacity + '</div><div style="overflow-x:auto"><table><thead><tr><th>Symbol</th><th class="num">Actual</th><th class="num">Risk Parity</th><th class="num">Drift</th><th class="num">Risk Share</th></tr></thead><tbody>' + rpRows + '</tbody></table></div>' : '') +
      (stressRows ? '<div class="sub" style="margin:10px 0 6px">Beta-scaled market shock stress tests</div><div style="overflow-x:auto"><table><thead><tr><th>Scenario</th><th class="num">Est. Return</th><th class="num">Est. P&amp;L Impact</th></tr></thead><tbody>' + stressRows + '</tbody></table></div>' : '') +
      '</div>';
  } catch { host.innerHTML = ''; }
}

/* ── QuantStats Tearsheet, Execution Slippage & Calibration (Reports View) ─ */
async function loadQuantTearsheetTab() {
  const token = RENDER_TOKEN, gen = tabGen();
  const host = $('tabbody');
  if (!host) return;
  host.innerHTML = '<div class="panel">' + spinner('Loading QuantStats tearsheet, slippage and calibration…') + '</div>';
  try {
    const [ts, sl, cal] = await Promise.all([
      api('/portfolio/tearsheet').catch(() => ({ available: false, reason: 'Tearsheet unavailable.' })),
      api('/reconciliation/slippage').catch(() => ({ slippage: null })),
      api('/predictions/calibration').catch(() => ({ calibration: null })),
    ]);
    if (stale(token) || tabStale(gen)) return;
    host.innerHTML = renderTearsheetCard(ts) + renderSlippageCard(sl && sl.slippage) + renderCalibrationCard(cal && cal.calibration);
  } catch (e) {
    if (!stale(token) && !tabStale(gen)) host.innerHTML = '<div class="panel err">' + esc(e.message) + '</div>';
  }
}

function renderTearsheetCard(ts) {
  const sheet = ts && ts.tearsheet;
  if (!sheet || !sheet.available) {
    return '<div class="panel"><h2>QuantStats strategy tearsheet</h2><div class="sub">' + esc((ts && ts.reason) || (sheet && sheet.reason) || 'Run a portfolio backtest to compute a full tearsheet.') + '</div></div>';
  }
  const m = sheet.metrics || {};
  const tiles = [
    ['Total Return', esc(m.totalReturnPct) + '%', 'CAGR ' + esc(m.cagrPct) + '%'],
    ['Excess Sharpe', m.sharpe != null ? esc(m.sharpe) : '—', 'RF ' + esc(sheet.riskFreeAnnualPct) + '%'],
    ['Sortino / Calmar', (m.sortino != null ? esc(m.sortino) : '—') + ' / ' + (m.calmar != null ? esc(m.calmar) : '—'), 'Omega ' + (m.omega != null ? esc(m.omega) : '—')],
    ['Max Drawdown', esc(m.maxDrawdownPct) + '%', 'Ulcer ' + esc(m.ulcerIndex)],
    ['Profit Factor', m.profitFactor != null ? esc(m.profitFactor) : '—', 'Payoff ' + (m.payoffRatio != null ? esc(m.payoffRatio) : '—')],
    ['Win Rate', esc(m.winRatePct) + '%', 'Beta ' + (m.beta != null ? esc(m.beta) : '—')],
  ].map(([l, v, s]) => '<div class="kpi"><div class="n">' + v + '</div><div class="l">' + esc(l) + '</div><div class="s">' + esc(s) + '</div></div>').join('');
  const months = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
  const hmRows = (sheet.monthlyReturns || []).map((yr) =>
    '<tr><td><b>' + esc(yr.year) + '</b></td>' + months.map((mo) => {
      const val = yr.months && yr.months[mo];
      return '<td class="num ' + (val > 0 ? 'pos' : val < 0 ? 'neg' : '') + '">' + (val != null ? esc(val) + '%' : '—') + '</td>';
    }).join('') + '<td class="num"><b>' + esc(yr.ytdPct) + '%</b></td></tr>'
  ).join('');
  const ddRows = (sheet.topDrawdowns || []).map((d) =>
    '<tr><td>' + esc(d.peakDate) + '</td><td>' + esc(d.troughDate) + '</td><td>' + esc(d.recoveryDate || 'Open') + '</td><td class="num neg">' + esc(d.depthPct) + '%</td><td class="num">' + esc(d.durationSessions) + 'd</td></tr>'
  ).join('');
  return '<div class="panel"><h2>QuantStats tearsheet' + (ts.strategyName ? ' — ' + esc(ts.strategyName) : '') + '</h2>' +
    '<div class="sub" style="margin-bottom:8px">Window ' + esc(sheet.window.start) + ' to ' + esc(sheet.window.end) + ' (' + esc(sheet.sessions) + ' sessions) · Risk-free basis: ' + esc(sheet.riskFreeSource) + '</div>' +
    '<div class="kpis">' + tiles + '</div>' +
    (hmRows ? '<div class="sub" style="margin:8px 0 4px">Monthly returns heatmap</div><div style="overflow-x:auto"><table><thead><tr><th>Year</th><th>Jan</th><th>Feb</th><th>Mar</th><th>Apr</th><th>May</th><th>Jun</th><th>Jul</th><th>Aug</th><th>Sep</th><th>Oct</th><th>Nov</th><th>Dec</th><th class="num">YTD</th></tr></thead><tbody>' + hmRows + '</tbody></table></div>' : '') +
    (ddRows ? '<div class="sub" style="margin:10px 0 4px">Top drawdown episodes</div><div style="overflow-x:auto"><table><thead><tr><th>Peak</th><th>Trough</th><th>Recovery</th><th class="num">Depth</th><th class="num">Duration</th></tr></thead><tbody>' + ddRows + '</tbody></table></div>' : '') +
    '</div>';
}

function renderSlippageCard(s) {
  if (!s || !s.submittedCount) {
    return '<div class="panel"><h2>Execution slippage &amp; fill quality</h2><div class="sub">No recorded orders yet to measure implementation shortfall.</div></div>';
  }
  const rows = (s.bySymbol || []).slice(0, 8).map((r) =>
    '<tr><td><b>' + esc(r.symbol) + '</b></td><td class="num">' + esc(r.orders) + '</td><td class="num">' + money(r.notionalUsd) + '</td><td class="num">' + (r.avgSlippageBps != null ? esc(r.avgSlippageBps) + ' bps' : '—') + '</td></tr>'
  ).join('');
  return '<div class="panel"><h2>Execution slippage &amp; fill quality</h2>' +
    '<div class="kpis">' +
    '<div class="kpi"><div class="n">' + (s.weightedAvgSlippageBps != null ? esc(s.weightedAvgSlippageBps) + ' bps' : '—') + '</div><div class="l">Weighted Slippage</div><div class="s">Median ' + (s.medianSlippageBps != null ? esc(s.medianSlippageBps) + ' bps' : '—') + '</div></div>' +
    '<div class="kpi"><div class="n">' + (s.fillRatePct != null ? esc(s.fillRatePct) + '%' : '—') + '</div><div class="l">Fill Rate</div><div class="s">' + esc(s.filledCount) + ' / ' + esc(s.submittedCount) + ' orders</div></div>' +
    '<div class="kpi"><div class="n">' + (s.p95SlippageBps != null ? esc(s.p95SlippageBps) + ' bps' : '—') + '</div><div class="l">95th Pct Slippage</div><div class="s">Rejected: ' + esc(s.rejectedCount) + '</div></div>' +
    '</div>' +
    (rows ? '<div style="overflow-x:auto"><table><thead><tr><th>Symbol</th><th class="num">Fills</th><th class="num">Notional</th><th class="num">Avg Slippage</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '') +
    '</div>';
}

function renderCalibrationCard(c) {
  if (!c || !c.gradedCount) {
    return '<div class="panel"><h2>Prediction calibration scorecard</h2><div class="sub">0 graded predictions recorded yet. At least 30 graded forecasts are required to establish statistical calibration.</div></div>';
  }
  const badge = c.calibrated ? '<span class="pill ok">CALIBRATED EDGE</span>' : '<span class="pill">' + esc(c.verdict) + '</span>';
  const rows = (c.buckets || []).map((b) =>
    '<tr><td>' + esc(b.bucket) + '</td><td class="num">' + esc(b.count) + '</td><td class="num">' + esc(b.avgPredictedPct) + '%</td><td class="num">' + esc(b.actualRatePct) + '%</td><td class="num">' + (b.gapPct > 0 ? '+' : '') + esc(b.gapPct) + '%</td></tr>'
  ).join('');
  return '<div class="panel"><h2>Prediction calibration scorecard ' + badge + '</h2>' +
    '<div class="kpis">' +
    '<div class="kpi"><div class="n">' + esc(c.brierScore) + '</div><div class="l">Brier Score</div><div class="s">Baseline ' + esc(c.baselineBrier) + '</div></div>' +
    '<div class="kpi"><div class="n">' + (c.brierSkillScore != null ? esc(c.brierSkillScore) : '—') + '</div><div class="l">Brier Skill (BSS)</div><div class="s">ECE ' + esc(c.expectedCalibrationError) + '</div></div>' +
    '<div class="kpi"><div class="n">' + esc(c.hitRatePct) + '%</div><div class="l">Hit Rate</div><div class="s">' + esc(c.gradedCount) + ' / ' + esc(c.minRequired) + ' floor</div></div>' +
    '</div>' +
    (rows ? '<div style="overflow-x:auto"><table><thead><tr><th>Predicted Bucket</th><th class="num">Count</th><th class="num">Avg Prob</th><th class="num">Actual Hit</th><th class="num">Gap</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '') +
    '</div>';
}

/* ── Single-Stock 3-Statement Financials & 5-Lens Committee (Research View) ─ */
async function loadStockQuantPanels(sym, token, gen) {
  const stHost = $('rsStatementsHost'), cmHost = $('rsCommitteeHost');
  if (cmHost) {
    cmHost.innerHTML = '<div class="panel"><h2>Adversarial research committee (5-lens Bull vs. Bear)</h2>' +
      '<div class="sub" style="margin-bottom:8px">Synthesizes point-in-time Fundamentals, Technicals, Sentiment/Alt-Data, Macro, and Risk sizing. Research only — places zero orders.</div>' +
      '<button class="btn primary" id="rsRunCommittee" type="button">Run 5-Lens Committee for ' + esc(sym) + '</button>' +
      '<div id="rsCommitteeOut" style="margin-top:10px"></div></div>';
    const btn = $('rsRunCommittee');
    if (btn) btn.onclick = () => runStockCommittee(sym, btn);
  }
  if (!stHost) return;
  stHost.innerHTML = '<div class="panel">' + spinner('Loading point-in-time SEC 3-statement financials…') + '</div>';
  try {
    const j = await api('/research/' + encodeURIComponent(sym) + '/statements');
    if (stale(token) || tabStale(gen) || RS_SYM !== sym) return;
    const annual = Array.isArray(j.annual) ? j.annual.slice(0, 4) : [];
    const r = j.ratios || {};
    const ratioLine = r.periodEnd
      ? 'Gross ' + (r.grossMarginPct != null ? esc(r.grossMarginPct) + '%' : '—') +
        ' · Op ' + (r.operatingMarginPct != null ? esc(r.operatingMarginPct) + '%' : '—') +
        ' · Net ' + (r.netMarginPct != null ? esc(r.netMarginPct) + '%' : '—') +
        ' · FCF Margin ' + (r.fcfMarginPct != null ? esc(r.fcfMarginPct) + '%' : '—') +
        ' · ROE ' + (r.roePct != null ? esc(r.roePct) + '%' : '—') +
        ' · D/E ' + (r.debtToEquity != null ? esc(r.debtToEquity) + 'x' : '—') +
        ' · Current ' + (r.currentRatio != null ? esc(r.currentRatio) + 'x' : '—')
      : 'No complete annual filing ratios available.';
    const rows = annual.map((p) =>
      '<tr><td>' + esc(p.periodEnd) + '</td><td>' + esc(p.filedAsOf || '—') + '</td><td class="num">' + rsBig(p.income.revenue) + '</td><td class="num">' + rsBig(p.income.operatingIncome) + '</td><td class="num">' + rsBig(p.income.netIncome) + '</td><td class="num">' + rsBig(p.cashflow.freeCashFlow) + '</td><td class="num">' + rsBig(p.balance.cash) + '</td><td class="num">' + rsBig(p.balance.longTermDebt) + '</td></tr>'
    ).join('');
    stHost.innerHTML = '<div class="panel"><h2>SEC EDGAR 3-Statement Financials (Point-in-Time ≤ ' + esc(j.asOfDate) + ')</h2>' +
      '<div class="sub" style="margin-bottom:8px">' + ratioLine + '</div>' +
      (rows ? '<div style="overflow-x:auto"><table><thead><tr><th>Period End</th><th>Filed</th><th class="num">Revenue</th><th class="num">Op Income</th><th class="num">Net Income</th><th class="num">Free Cash Flow</th><th class="num">Cash</th><th class="num">LT Debt</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="foot">No annual XBRL statements found.</div>') +
      '</div>';
  } catch (e) {
    if (!stale(token) && !tabStale(gen) && RS_SYM === sym) {
      stHost.innerHTML = '<div class="panel"><h2>SEC EDGAR 3-Statement Financials</h2><div class="foot">Unavailable — ' + esc(e.message) + '</div></div>';
    }
  }
}

async function runStockCommittee(sym, btn) {
  const out = $('rsCommitteeOut');
  if (!out) return;
  btn.disabled = true;
  out.innerHTML = spinner('Synthesizing 5-lens Bull vs. Bear memos…');
  try {
    const res = await api('/research/' + encodeURIComponent(sym) + '/committee', jbody('POST', {}));
    const c = res && res.committee;
    if (!c) { out.innerHTML = '<div class="err">Committee returned no memo.</div>'; return; }
    const bull = (c.bullMemo && c.bullMemo.points || []).map((p) => '<li>' + esc(p) + '</li>').join('') || '<li>No bull catalysts recorded.</li>';
    const bear = (c.bearMemo && c.bearMemo.points || []).map((p) => '<li>' + esc(p) + '</li>').join('') || '<li>No bear risks recorded.</li>';
    out.innerHTML = '<div style="margin-bottom:8px"><span class="pill">' + esc(c.stance) + '</span> <span class="sub">Net score ' + esc(c.netScore) + ' · ' + esc(c.activeLenses) + '/5 lenses active · As of ' + esc(c.asOfDate) + '</span></div>' +
      '<div class="research-grid"><div class="panel"><h2>Bull case (' + esc(c.bullMemo.pointCount) + ')</h2><ul>' + bull + '</ul></div>' +
      '<div class="panel"><h2>Bear case (' + esc(c.bearMemo.pointCount) + ')</h2><ul>' + bear + '</ul></div></div>' +
      '<div class="foot">' + esc(c.caveat) + (c.citations && c.citations.length ? ' Sources: ' + esc(c.citations.join(', ')) : '') + '</div>';
  } catch (e) {
    out.innerHTML = '<div class="err">' + esc(e.message) + '</div>';
  } finally {
    btn.disabled = false;
  }
}
