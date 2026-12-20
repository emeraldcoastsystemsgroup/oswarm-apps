'use strict';

const ALPHA_PRESETS = Object.freeze({
  'defensive-8-wide': { assetClass: 'equities', interval: '1d', momLookback: 63, topN: 8, entryZ: 0.15, exitZ: -0.35, stopAtrMult: 3.2, stopMode: 'close', rebalanceEvery: 10, costBps: 7, windowBars: 150, absMomGate: false, defensiveAllocFrac: 0, volTargetAnnual: 0.14 },
  'quality-trend-7': { assetClass: 'equities', interval: '1d', momLookback: 42, topN: 7, entryZ: 0.15, exitZ: -0.35, stopAtrMult: 0, stopMode: 'close', rebalanceEvery: 10, costBps: 7, windowBars: 150, absMomGate: true, defensiveAllocFrac: 0.55, volTargetAnnual: 0.15 },
  'news-dip-bounce-5': { assetClass: 'equities', interval: '1d', momLookback: 42, topN: 5, entryZ: 0.10, exitZ: -0.30, stopAtrMult: 0, stopMode: 'close', rebalanceEvery: 3, costBps: 7, windowBars: 150, absMomGate: false, defensiveAllocFrac: 0.20, volTargetAnnual: 0.24 },
  'dual-mom-def-6': { assetClass: 'equities', interval: '1d', momLookback: 63, topN: 6, entryZ: 0.20, exitZ: -0.35, stopAtrMult: 3.5, stopMode: 'close', rebalanceEvery: 10, costBps: 7, windowBars: 150, absMomGate: true, defensiveAllocFrac: 0.60, volTargetAnnual: 0.16 },
  'intraday-15m-trend': { assetClass: 'equities', interval: '15m', momLookback: 16, topN: 4, entryZ: 0.25, exitZ: -0.25, stopAtrMult: 0, stopMode: 'close', rebalanceEvery: 4, costBps: 5, windowBars: 90, absMomGate: false, defensiveAllocFrac: 0, volTargetAnnual: 0.20 },
  'futures-cta-fade': { assetClass: 'futures', futuresPreset: 'cta-trend-plus-fade', interval: '1d', momLookback: 42, topN: 12, entryZ: 0.15, exitZ: -0.15, stopAtrMult: 2.5, stopMode: 'close', rebalanceEvery: 3, costBps: 3, windowBars: 150, absMomGate: false, defensiveAllocFrac: 0, volTargetAnnual: 0.14 },
  'futures-cta-slow': { assetClass: 'futures', futuresPreset: 'cta-pure-slow-63-126', interval: '1d', momLookback: 63, topN: 12, entryZ: 0.25, exitZ: -0.25, stopAtrMult: 2.5, stopMode: 'close', rebalanceEvery: 10, costBps: 3, windowBars: 150, absMomGate: false, defensiveAllocFrac: 0, volTargetAnnual: 0.15 },
});

let ALPHA_PLAY_TIMER = null;
let ALPHA_SIM_STATE = null;
let ALPHA_LAST_TUNE = null;

function stopAlphaPlayback() {
  if (ALPHA_PLAY_TIMER) { clearInterval(ALPHA_PLAY_TIMER); ALPHA_PLAY_TIMER = null; }
  const btn = $('alphaPlayBtn');
  if (btn) btn.textContent = 'Play';
}

function alphaVal(id, fb) {
  const el = $(id);
  return el ? el.value : fb;
}

function fmtSigned(v, suffix) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return (n >= 0 ? '+' : '') + esc(n) + (suffix || '');
}

function readAlphaForm() {
  const rawSyms = String(alphaVal('alphaSymbols', '')).trim();
  const presetKey = alphaVal('alphaPreset', 'defensive-8-wide');
  const preset = ALPHA_PRESETS[presetKey] || {};
  const assetClass = alphaVal('alphaAssetClass', 'equities');
  return {
    assetClass,
    futuresPreset: preset.futuresPreset || 'cta-trend-plus-fade',
    interval: alphaVal('alphaInterval', '1d'),
    includePrePost: Boolean($('alphaPrePost') && $('alphaPrePost').checked),
    symbols: rawSyms || undefined,
    windowBars: Number(alphaVal('alphaWindowBars', 150)),
    costBps: Number(alphaVal('alphaCostBps', assetClass === 'futures' ? 3 : 7)),
    params: {
      futuresPreset: preset.futuresPreset || 'cta-trend-plus-fade',
      momLookback: Number(alphaVal('alphaMomLookback', 63)),
      topN: Number(alphaVal('alphaTopN', 8)),
      entryZ: Number(alphaVal('alphaEntryZ', 0.15)),
      exitZ: Number(alphaVal('alphaExitZ', -0.35)),
      stopAtrMult: Number(alphaVal('alphaStopAtr', 3.2)),
      stopMode: alphaVal('alphaStopMode', 'close'),
      rebalanceEvery: Number(alphaVal('alphaRebal', 10)),
      absMomGate: Boolean($('alphaAbsMom') && $('alphaAbsMom').checked),
      defensiveAllocFrac: Number(alphaVal('alphaDefFrac', 0)),
      volTargetAnnual: Number(alphaVal('alphaVolTarget', 0.14)),
      costBps: Number(alphaVal('alphaCostBps', assetClass === 'futures' ? 3 : 7)),
    },
  };
}

function applyAlphaPreset(preset) {
  if (!preset) return;
  const set = (id, v) => { const el = $(id); if (el && v !== undefined && v !== null) el.value = String(v); };
  set('alphaAssetClass', preset.assetClass || 'equities');
  set('alphaInterval', preset.interval || '1d');
  set('alphaMomLookback', preset.momLookback);
  set('alphaTopN', preset.topN);
  set('alphaEntryZ', preset.entryZ);
  set('alphaExitZ', preset.exitZ);
  set('alphaStopAtr', preset.stopAtrMult);
  set('alphaStopMode', preset.stopMode || 'close');
  set('alphaRebal', preset.rebalanceEvery);
  set('alphaCostBps', preset.costBps);
  set('alphaWindowBars', preset.windowBars || 150);
  set('alphaDefFrac', preset.defensiveAllocFrac != null ? preset.defensiveAllocFrac : 0);
  set('alphaVolTarget', preset.volTargetAnnual != null ? preset.volTargetAnnual : 0.14);
  if ($('alphaAbsMom')) $('alphaAbsMom').checked = Boolean(preset.absMomGate);
}

async function refreshSessionBanner() {
  const host = $('alphaSessionBanner');
  if (!host) return;
  try {
    const s = await api('/portfolio/session');
    const eq = s.equities || {}, fut = s.futures || {};
    const eqCls = eq.open ? 'pos' : 'sub';
    const futCls = fut.open ? 'pos' : 'sub';
    host.innerHTML =
      '<div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);margin-bottom:10px;font-size:12px">' +
      '<span><b>Market Clock:</b> ' + esc(s.dateEt) + ' ' + esc(s.timeEt) + '</span>' +
      '<span><b>US Equities (18-24h):</b> <span class="' + eqCls + '">' + esc(eq.phase) + '</span>' + (eq.estSlippageBps != null ? ' (~' + esc(eq.estSlippageBps) + ' bps · max spread ' + esc(eq.maxSpreadPct) + '%)' : '') + '</span>' +
      '<span><b>CME Globex (23h):</b> <span class="' + futCls + '">' + esc(fut.phase) + '</span>' + (fut.estSlippageBps != null ? ' (~' + esc(fut.estSlippageBps) + ' bps)' : '') + '</span>' +
      '<span class="pill">Venue: ' + esc(s.preferredExecutionVenue) + '</span>' +
      '</div>';
  } catch {
    host.innerHTML = '';
  }
}

/** Render the Multi-Market Alpha Tuner, Strategy of Strategies & Rolling-Ticker Lab sub-tab inside Reports. */
function loadAlphaTunerTab() {
  stopAlphaPlayback();
  const host = $('tabbody');
  if (!host) return;
  const selStyle = 'width:100%;min-height:38px;padding:6px 8px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--text)';
  const field = (id, label, val, attrs) =>
    '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)"><span>' + esc(label) + '</span>' +
    '<input id="' + esc(id) + '" value="' + esc(val) + '" ' + (attrs || '') + ' style="' + selStyle + '"></label>';
  host.innerHTML =
    '<div class="panel">' +
    '<h2>Multi-market strategy of strategies, blind alpha tuner &amp; rolling ticker <span class="pill">RESEARCH ONLY · 0 LIVE ORDERS</span></h2>' +
    '<div class="sub" style="margin-bottom:8px">Flexes across S&amp;P 500 (SPY), Dow Jones (DIA), Nasdaq-100 (QQQ), Russell 2000 (IWM), 12 Long/Short CME Globex Futures, and live 5-Lens Committee / SEC 3-Statement internal assessments with strict zero-lookahead causality.</div>' +
    '<div id="alphaSessionBanner"></div>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:8px;margin-bottom:10px">' +
    '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)"><span>Asset class</span>' +
    '<select id="alphaAssetClass" style="' + selStyle + '">' +
    '<option value="equities">US Equities (Stocks + 4 Indices)</option>' +
    '<option value="futures">CME Futures (12 Contracts L/S)</option></select></label>' +
    '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)"><span>Strategy preset</span>' +
    '<select id="alphaPreset" style="' + selStyle + '">' +
    '<option value="defensive-8-wide">Stocks: Defensive 8-Wide</option>' +
    '<option value="quality-trend-7">Stocks: Quality Trend 7</option>' +
    '<option value="news-dip-bounce-5">Stocks: 5d News-Dip Reversion</option>' +
    '<option value="dual-mom-def-6">Stocks: Dual-Momentum 6</option>' +
    '<option value="intraday-15m-trend">Intraday 15m Trend 4</option>' +
    '<option value="futures-cta-fade">CME Futures: Trend + 5d Fade (L/S)</option>' +
    '<option value="futures-cta-slow">CME Futures: Slow Macro Trend (L/S)</option>' +
    '</select></label>' +
    '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)"><span>Bar interval</span>' +
    '<select id="alphaInterval" style="' + selStyle + '">' +
    '<option value="1d">1d (Daily Swing)</option><option value="15m">15m (This Week Intraday)</option></select></label>' +
    field('alphaMomLookback', 'Mom Lookback', '63', 'type="number" min="6" max="126"') +
    field('alphaTopN', 'Top N', '8', 'type="number" min="1" max="15"') +
    field('alphaEntryZ', 'Entry Z', '0.15', 'type="number" step="0.05" min="-1" max="2"') +
    field('alphaExitZ', 'Exit Z', '-0.35', 'type="number" step="0.05" min="-2" max="1"') +
    field('alphaStopAtr', 'ATR Stop (0=off)', '3.2', 'type="number" step="0.2" min="0" max="8"') +
    '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)"><span>Stop Mode</span>' +
    '<select id="alphaStopMode" style="' + selStyle + '">' +
    '<option value="close">Close-confirmed (next open)</option><option value="intraday">Intraday bar low</option></select></label>' +
    field('alphaRebal', 'Rebalance (bars)', '10', 'type="number" min="1" max="30"') +
    field('alphaCostBps', 'Slippage (bps)', '7', 'type="number" min="0" max="50"') +
    field('alphaVolTarget', 'Vol Target (ann)', '0.14', 'type="number" step="0.01" min="0.06" max="0.45"') +
    field('alphaDefFrac', 'Def Sleeve (0-1)', '0', 'type="number" step="0.05" min="0" max="1"') +
    field('alphaWindowBars', 'Sim Bars', '150', 'type="number" min="5" max="450"') +
    '</div>' +
    '<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:10px">' +
    '<input id="alphaSymbols" placeholder="Optional custom tickers (default: SPY, DIA, QQQ, IWM + 27 stocks or 12 CME futures)" style="flex:1;min-width:220px;min-height:38px;padding:6px 10px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--text)">' +
    '<label style="display:inline-flex;align-items:center;gap:6px;font-size:13px"><input type="checkbox" id="alphaAbsMom"> Dual-momentum gate (&gt;0)</label>' +
    '<label style="display:inline-flex;align-items:center;gap:6px;font-size:13px"><input type="checkbox" id="alphaPrePost"> Extended Hours (16-23h)</label>' +
    '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
    '<button class="btn primary" id="alphaRunMetaBtn" type="button" style="min-height:44px">Run Strategy of Strategies (All Markets + Futures)</button>' +
    '<button class="btn" id="alphaRunTuneBtn" type="button" style="min-height:44px">Run Blind Walk-Forward Tuner</button>' +
    '<button class="btn" id="alphaRunSimBtn" type="button" style="min-height:44px">Run Rolling-Ticker Simulation</button>' +
    '</div>' +
    '<div id="alphaStatus" class="sub" role="status" style="margin-top:8px"></div>' +
    '</div>' +
    '<div id="alphaMetaOut"></div><div id="alphaTuneOut"></div><div id="alphaSimOut"></div>';

  $('alphaPreset').addEventListener('change', (e) => applyAlphaPreset(ALPHA_PRESETS[e.target.value]));
  $('alphaRunMetaBtn').addEventListener('click', runAlphaMetaStrategy);
  $('alphaRunTuneBtn').addEventListener('click', runAlphaBlindTune);
  $('alphaRunSimBtn').addEventListener('click', runAlphaRollingSim);
  refreshSessionBanner();
}

async function runAlphaMetaStrategy() {
  const out = $('alphaMetaOut'), status = $('alphaStatus'), btn = $('alphaRunMetaBtn');
  if (!out) return;
  btn.disabled = true;
  status.textContent = 'Running Multi-Market Strategy of Strategies across SPY/DIA/QQQ/IWM, 12 CME Futures & live internal assessments…';
  out.innerHTML = '<div class="panel">' + spinner('Evaluating 4-index breadth, dynamic sleeve risk-parity weights, 12 L/S CME futures, and internal committee vetting…') + '</div>';
  try {
    const form = readAlphaForm();
    const res = await api('/portfolio/meta-strategy', jbody('POST', {
      symbols: form.assetClass === 'equities' ? form.symbols : undefined,
      includeFutures: true, includeInternalAssessments: true,
    }));
    out.innerHTML = renderMetaStrategyResults(res);
    status.textContent = 'Strategy of Strategies ready (' + esc(res.latestRegime.regimeLabel) + ' · 4-index breadth ' + esc(res.latestRegime.breadthPct) + '% · ' + (res.activeSleeves || []).length + ' sleeves).';
  } catch (e) {
    out.innerHTML = '<div class="panel err">' + esc(e.message) + '</div>';
    status.textContent = 'Strategy of Strategies failed.';
  } finally {
    btn.disabled = false;
  }
}

function renderMetaStrategyResults(res) {
  const reg = res.latestRegime || {}, w = res.currentSleeveWeightsPct || {};
  const ds = res.dataSource || {};
  const sleeveKpis = Object.entries(w).map(([k, v]) =>
    '<div class="kpi"><div class="n">' + esc(v) + '%</div><div class="l">' + esc(k) + '</div><div class="s">' + (k.includes('futures') ? 'CME 23h L/S Futures' : 'US Equity Sleeve') + '</div></div>'
  ).join('');
  const idxRows = (reg.indices || []).map((idx) => {
    const c5 = idx.cone5d ? '$' + esc(idx.cone5d.p10) + '–$' + esc(idx.cone5d.p90) : '—';
    return '<tr><td><b>' + esc(idx.symbol) + '</b></td><td>' + esc(idx.label) + '</td><td class="num">$' + esc(idx.close) + '</td><td class="' + (idx.aboveTrend ? 'pos' : 'neg') + '">' + (idx.aboveTrend ? 'Above SMA' : 'Below SMA') + '</td><td class="num">' + esc(idx.volAnnPct) + '% (' + esc(idx.volShock) + 'x)</td><td class="num">' + c5 + '</td><td class="num ' + ((idx.ret3wPct || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtSigned(idx.ret3wPct, '%') + '</td><td class="num ' + ((idx.ret3mPct || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtSigned(idx.ret3mPct, '%') + '</td><td class="num ' + ((idx.ret1yPct || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtSigned(idx.ret1yPct, '%') + '</td></tr>';
  }).join('');
  const macroRows = (res.globalMacroPulse || []).map((m) =>
    '<tr><td><b>' + esc(m.symbol) + '</b></td><td>' + esc(m.label) + '</td><td class="num">$' + esc(m.close) + '</td><td class="' + (m.aboveTrend ? 'pos' : 'neg') + '">' + (m.aboveTrend ? 'Above SMA' : 'Below SMA') + '</td><td class="num">' + esc(m.volAnnPct) + '%</td><td class="num ' + ((m.ret3wPct || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtSigned(m.ret3wPct, '%') + '</td><td class="num ' + ((m.ret3mPct || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtSigned(m.ret3mPct, '%') + '</td><td class="num ' + ((m.ret1yPct || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtSigned(m.ret1yPct, '%') + '</td></tr>'
  ).join('');
  const scRows = (res.scorecard || []).map((s, i) =>
    '<tr' + (i === 0 ? ' style="font-weight:600"' : '') + '><td>' + esc(s.name) + '</td><td class="num ' + ((s.ret3wPct || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtSigned(s.ret3wPct, '%') + '</td><td class="num ' + ((s.ret3mPct || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtSigned(s.ret3mPct, '%') + '</td><td class="num ' + ((s.oos7mPct || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtSigned(s.oos7mPct, '%') + '</td><td class="num ' + ((s.ret1yPct || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtSigned(s.ret1yPct, '%') + '</td><td class="num">' + esc(s.sharpe1y ?? '—') + '</td><td class="num neg">' + esc(s.maxDd1yPct ?? '—') + '%</td></tr>'
  ).join('');
  const pickRows = (res.vettedStockPicks || []).map((p) => {
    const actCls = p.assessmentAction === 'VETOED' ? 'neg' : p.assessmentAction === 'BOOSTED' ? 'pos' : '';
    const c5 = p.cone5d ? '$' + esc(p.cone5d.p10) + '–$' + esc(p.cone5d.p90) : '—';
    return '<tr><td><b>' + esc(p.symbol) + '</b></td><td class="num">' + (p.price != null ? '$' + esc(p.price) : '—') + '</td><td class="num">' + c5 + '</td><td class="num">' + esc(p.weightPct) + '%</td><td class="' + actCls + '"><b>' + esc(p.assessmentAction) + '</b></td><td class="num">' + esc(p.adjustedWeightPct) + '%</td><td>' + esc(p.committeeStance || '—') + (p.committeeNetScore != null ? ' (' + esc(p.committeeNetScore) + ')' : '') + '</td><td class="sub">' + esc(p.rationale) + '</td></tr>';
  }).join('');
  const futRows = (res.futuresPicks || []).map((f) => {
    const dCls = f.direction === 'LONG' ? 'pos' : f.direction === 'SHORT' ? 'neg' : 'sub';
    return '<tr><td><b>' + esc(f.symbol) + '</b></td><td>' + esc(f.label) + '</td><td class="num">' + esc(f.close) + '</td><td class="' + dCls + '"><b>' + esc(f.direction) + '</b></td><td class="num">' + fmtSigned(f.targetWeightPct, '%') + '</td><td class="num">' + esc(f.annVolPct) + '%</td><td class="num">' + esc(f.atr14) + '</td><td class="num">' + (f.suggestedStop != null ? esc(f.suggestedStop) : '—') + '</td></tr>';
  }).join('');
  const sa = res.shadowAudit || null;
  const shadowHtml = sa
    ? '<div class="sub" style="margin:12px 0 4px">Shadow Comparison vs Connected Account &amp; Extended-Hours Readiness</div>' +
      '<div style="padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);font-size:12px">' +
      '<div><b>Account:</b> ' + (sa.accountLinked ? esc(sa.accountLabel) + ' (' + money(sa.accountEquityUsd) + ' · ' + esc(sa.currentHoldingsCount) + ' holdings · overlap: ' + esc((sa.overlapSymbols || []).join(', ') || 'none') + ')' : 'No live broker account linked') + ' · <b>Preferred Venue:</b> ' + esc(sa.preferredVenue) + '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">' + (sa.extendedHoursChecklist || []).map((g) => '<span class="pill">' + esc(g.gate) + ': ' + esc(g.status) + '</span>').join('') + '</div></div>'
    : '';

  return '<div class="panel" id="alphaMetaPanel">' +
    '<h2>Strategy of Strategies: <span class="pill">' + esc(reg.regimeLabel) + '</span> <span class="pill">4-Index Breadth ' + esc(reg.breadthPct) + '%</span> <span class="pill">Vol Shock ' + esc(reg.volShock) + 'x</span></h2>' +
    '<div class="sub" style="margin-bottom:8px">Window: ' + esc(res.window.start) + ' &rarr; ' + esc(res.window.end) + ' (' + esc(res.window.bars) + ' sessions) · Internal Assessments: ' + esc(ds.assessments) + ' (' + esc(ds.liveAssessedCount) + ' vetted)</div>' +
    '<div class="kpis">' + sleeveKpis + '</div>' +
    '<div class="sub" style="margin:8px 0 4px">Multi-Market US Index Regime (S&amp;P 500, Dow Jones, Nasdaq-100, Russell 2000 + 5d p10-p90 Cones)</div>' +
    '<div style="overflow-x:auto"><table><thead><tr><th>Index</th><th>Market</th><th class="num">Close</th><th>100d Trend</th><th class="num">Vol (Shock)</th><th class="num">5d p10-p90</th><th class="num">3W</th><th class="num">3M</th><th class="num">1Y</th></tr></thead><tbody>' + idxRows + '</tbody></table></div>' +
    (macroRows ? '<div class="sub" style="margin:12px 0 4px">Global Cross-Asset Macro Pulse (International, Emerging, Dollar &amp; Listed Crypto ETF)</div><div style="overflow-x:auto"><table><thead><tr><th>ETF</th><th>Market</th><th class="num">Close</th><th>100d Trend</th><th class="num">Ann Vol</th><th class="num">3W</th><th class="num">3M</th><th class="num">1Y</th></tr></thead><tbody>' + macroRows + '</tbody></table></div>' : '') +
    '<div class="sub" style="margin:12px 0 4px">Multi-Horizon Head-to-Head Scorecard (3 Weeks, 3 Months, 7M Blind OOS, 1 Year)</div>' +
    '<div style="overflow-x:auto"><table><thead><tr><th>Strategy / Sleeve</th><th class="num">3W</th><th class="num">3M</th><th class="num">7M OOS</th><th class="num">1Y</th><th class="num">1Y Sharpe</th><th class="num">1Y MaxDD</th></tr></thead><tbody>' + scRows + '</tbody></table></div>' +
    '<div class="sub" style="margin:12px 0 4px">Next-Session Stock Picks Vetted by Internal 5-Lens Committee &amp; SEC 3-Statement Quality</div>' +
    '<div style="overflow-x:auto"><table><thead><tr><th>Symbol</th><th class="num">Close</th><th class="num">5d p10-p90</th><th class="num">Raw Wt</th><th>Assessment</th><th class="num">Adj Wt</th><th>Committee</th><th>Rationale</th></tr></thead><tbody>' + (pickRows || '<tr><td colspan="8" class="sub">No active equity entries under current defensive regime.</td></tr>') + '</tbody></table></div>' +
    (futRows ? '<div class="sub" style="margin:12px 0 4px">Next-Session 12-Contract CME Globex Futures Signals (23h Long/Short CTA)</div>' +
      '<div style="overflow-x:auto"><table><thead><tr><th>Contract</th><th>Market</th><th class="num">Close</th><th>Direction</th><th class="num">Target Wt</th><th class="num">Ann Vol</th><th class="num">ATR14</th><th class="num">2.5x ATR Stop</th></tr></thead><tbody>' + futRows + '</tbody></table></div>' : '') +
    shadowHtml +
    '</div>';
}

async function runAlphaBlindTune() {
  const out = $('alphaTuneOut'), status = $('alphaStatus'), btn = $('alphaRunTuneBtn');
  if (!out) return;
  btn.disabled = true;
  status.textContent = 'Running blind multi-fold walk-forward grid & CSCV overfitting audit…';
  out.innerHTML = '<div class="panel">' + spinner('Evaluating threshold grid strictly In-Sample, auditing CSCV PBO + DSR, and testing untouched Blind OOS…') + '</div>';
  try {
    const form = readAlphaForm();
    const res = await api('/portfolio/alpha-tune', jbody('POST', { symbols: form.symbols, costBps: form.costBps }));
    ALPHA_LAST_TUNE = res;
    out.innerHTML = renderBlindTuneResults(res);
    const loadBtn = $('alphaLoadWinnerBtn');
    if (loadBtn && res.selectedBlindWinner && res.selectedBlindWinner.params) {
      loadBtn.addEventListener('click', () => {
        applyAlphaPreset({ ...res.selectedBlindWinner.params, assetClass: 'equities', interval: '1d', windowBars: 150 });
        status.textContent = 'Loaded blind winner (' + res.selectedBlindWinner.name + ') into Rolling-Ticker controls.';
      });
    }
    status.textContent = 'Blind walk-forward complete: ' + res.trialsEvaluated + ' configs evaluated (' + res.splits.inSample.start + ' -> ' + res.splits.blindOutOfSample.end + ').';
  } catch (e) {
    out.innerHTML = '<div class="panel err">' + esc(e.message) + '</div>';
    status.textContent = 'Blind tuner failed.';
  } finally {
    btn.disabled = false;
  }
}

function renderBlindTuneResults(res) {
  const w = res.selectedBlindWinner || {}, oos = w.blindOosMetrics || {}, isM = w.inSampleMetrics || {};
  const ens = (res.blindEnsembleTop3 && res.blindEnsembleTop3.metrics) || {};
  const oa = res.overfittingAudit || {}, cal = w.blindOosCalibration || {};
  const kpis = [
    ['Blind #1 Return', esc(oos.totalReturnPct) + '%', 'SPY ' + esc(oos.benchmarkReturnPct) + '% (Excess ' + fmtSigned(oos.excessReturnPct, '%') + ')'],
    ['Top-3 Ensemble', ens.totalReturnPct != null ? esc(ens.totalReturnPct) + '%' : '—', 'Excess ' + fmtSigned(ens.excessReturnPct, '%') + ' · Sharpe ' + esc(ens.sharpe)],
    ['Blind Sharpe / DD', esc(oos.sharpe) + ' / ' + esc(oos.maxDrawdownPct) + '%', 'IS Sharpe ' + esc(isM.sharpe) + ' · Trades ' + esc(oos.tradeCount)],
    ['Deflated Sharpe', oa.deflatedSharpeProb != null ? esc(Math.round(oa.deflatedSharpeProb * 1000) / 10) + '%' : '—', 'P(OOS Loss) ' + (oa.probOosLoss != null ? esc(Math.round(oa.probOosLoss * 1000) / 10) + '%' : '—')],
    ['Blind Brier / ECE', cal.brierScore != null ? esc(cal.brierScore) : '—', 'Base ' + esc(cal.baselineBrier) + ' · ECE ' + esc(cal.expectedCalibrationError)],
  ].map(([l, v, s]) => '<div class="kpi"><div class="n">' + v + '</div><div class="l">' + esc(l) + '</div><div class="s">' + esc(s) + '</div></div>').join('');

  const lbRows = (res.blindLeaderboard || []).map((r) =>
    '<tr><td>#' + esc(r.isRank) + '</td><td><b>' + esc(r.name) + '</b></td><td class="num">' + esc(r.isReturnPct) + '%</td><td class="num">' + esc(r.isSharpe) + '</td><td class="num ' + (r.oosReturnPct >= 0 ? 'pos' : 'neg') + '"><b>' + esc(r.oosReturnPct) + '%</b></td><td class="num ' + (r.oosExcessPct >= 0 ? 'pos' : 'neg') + '">' + fmtSigned(r.oosExcessPct, '%') + '</td><td class="num">' + esc(r.oosSharpe) + '</td><td class="num neg">' + esc(r.oosMaxDdPct) + '%</td><td class="num">' + esc(r.oosRankIc ?? '—') + '</td><td class="num">' + esc(r.oosBrier) + '</td></tr>'
  ).join('');

  const f = res.nextSessionForecast || {};
  const pickRows = (f.recommendedTargets || []).map((p) => {
    const meta = (f.topRanked || []).find((x) => x.symbol === p.symbol) || {};
    const px = p.price != null ? p.price : meta.price;
    return '<tr><td><b>' + esc(p.symbol) + '</b></td><td class="num">' + (px != null ? '$' + esc(px) : '—') + '</td><td class="num">' + esc(p.score) + '</td><td class="num">' + esc(Math.round((p.probUp || 0) * 1000) / 10) + '%</td><td class="num">' + esc(Math.round((p.weight || 0) * 1000) / 10) + '%</td><td class="num">' + (meta.rsi14 != null ? esc(meta.rsi14) : '—') + '</td><td class="num">' + (p.atr14 != null ? '$' + esc(p.atr14) : '—') + '</td></tr>';
  }).join('');

  return '<div class="panel"><h2>Blind walk-forward winner: ' + esc(w.name) + ' <span class="pill">CSCV PBO ' + esc(oa.cscvPbo) + '</span></h2>' +
    '<div class="sub" style="margin-bottom:8px">In-Sample: ' + esc(res.splits.inSample.start) + ' &rarr; ' + esc(res.splits.inSample.end) + ' (' + esc(res.splits.inSample.bars) + ' bars) · Blind OOS: ' + esc(res.splits.blindOutOfSample.start) + ' &rarr; ' + esc(res.splits.blindOutOfSample.end) + ' (' + esc(res.splits.blindOutOfSample.bars) + ' bars) · <button class="btn sm" id="alphaLoadWinnerBtn" type="button">Load Winner into Rolling Ticker</button></div>' +
    '<div class="kpis">' + kpis + '</div>' +
    '<div class="sub" style="margin:6px 0 4px">Top-5 IS candidates audited strictly blind on untouched OOS holdout</div>' +
    '<div style="overflow-x:auto"><table><thead><tr><th>IS</th><th>Config</th><th class="num">IS Ret</th><th class="num">IS Sharpe</th><th class="num">Blind OOS</th><th class="num">vs SPY</th><th class="num">OOS Sharpe</th><th class="num">MaxDD</th><th class="num">Rank-IC</th><th class="num">Brier</th></tr></thead><tbody>' + lbRows + '</tbody></table></div>' +
    '<div class="sub" style="margin:12px 0 4px">Next-session forward stock picks as of ' + esc(f.asOf) + ' (Regime scale ' + esc(Math.round((f.regimeScale || 0) * 100)) + '% · SPY Vol ' + esc(f.benchAnnVolPct) + '% · SPY Trend ' + (f.benchAboveTrend ? 'Above SMA' : 'Below SMA') + ')</div>' +
    '<div style="overflow-x:auto"><table><thead><tr><th>Symbol</th><th class="num">Close</th><th class="num">Alpha Z</th><th class="num">Calibrated P(Beat)</th><th class="num">Target Wt</th><th class="num">RSI14</th><th class="num">ATR14</th></tr></thead><tbody>' + (pickRows || '<tr><td colspan="7" class="sub">100% cash / defensive standby</td></tr>') + '</tbody></table></div>' +
    '</div>';
}

async function runAlphaRollingSim() {
  stopAlphaPlayback();
  const out = $('alphaSimOut'), status = $('alphaStatus'), btn = $('alphaRunSimBtn');
  if (!out) return;
  btn.disabled = true;
  const form = readAlphaForm();
  status.textContent = 'Simulating causal rolling ticker (' + form.assetClass + ', ' + form.interval + (form.includePrePost ? ', extended hours' : '') + ')…';
  out.innerHTML = '<div class="panel">' + spinner('Running bar-by-bar rolling-ticker simulation…') + '</div>';
  try {
    const res = await api('/portfolio/rolling-sim', jbody('POST', form));
    ALPHA_SIM_STATE = { res, cursor: Math.max(0, (res.curve || []).length - 1) };
    renderRollingSimShell(out, res);
    paintRollingFrame(ALPHA_SIM_STATE.cursor);
    status.textContent = 'Rolling simulation ready (' + (res.curve || []).length + ' bars, ' + (res.trades || []).length + ' trades, ' + res.assetClass + ' ' + res.interval + ').';
  } catch (e) {
    out.innerHTML = '<div class="panel err">' + esc(e.message) + '</div>';
    status.textContent = 'Rolling simulation failed.';
  } finally {
    btn.disabled = false;
  }
}

function buildEquitySvg(curve, cursorIdx, benchLabel) {
  if (!curve || curve.length < 2) return '';
  const vals = curve.flatMap((c) => [c.equity, c.benchmark]).filter(Number.isFinite);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = Math.max(hi - lo, 1);
  const W = 720, H = 190, pad = 16;
  const pt = (i, v) => (pad + (i / (curve.length - 1)) * (W - pad * 2)).toFixed(1) + ',' + (H - pad - ((v - lo) / span) * (H - pad * 2)).toFixed(1);
  const eqPath = curve.slice(0, cursorIdx + 1).map((c, i) => pt(i, c.equity)).join(' ');
  const bmPath = curve.slice(0, cursorIdx + 1).map((c, i) => pt(i, c.benchmark)).join(' ');
  const cx = (pad + (cursorIdx / (curve.length - 1)) * (W - pad * 2)).toFixed(1);
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;max-height:200px;display:block;background:var(--panel2);border-radius:10px;border:1px solid var(--line)" role="img" aria-label="Rolling ticker equity versus ' + esc(benchLabel || 'SPY') + ' benchmark">' +
    '<polyline fill="none" stroke="var(--muted)" stroke-width="1.75" stroke-dasharray="4 3" points="' + bmPath + '" />' +
    '<polyline fill="none" stroke="var(--buy)" stroke-width="2.5" points="' + eqPath + '" />' +
    '<line x1="' + cx + '" y1="' + pad + '" x2="' + cx + '" y2="' + (H - pad) + '" stroke="var(--accent)" stroke-width="1.2" />' +
    '</svg>';
}

function renderRollingSimShell(out, res) {
  const maxIdx = Math.max(0, (res.curve || []).length - 1);
  const modeTag = res.assetClass === 'futures' ? 'CME Futures L/S' : 'US Equities';
  out.innerHTML = '<div class="panel">' +
    '<h2>Rolling-ticker active simulation (' + esc(modeTag) + ' · ' + esc(res.interval) + (res.includePrePost ? ' · Ext Hrs' : '') + ': ' + esc(res.window.start) + ' &rarr; ' + esc(res.window.end) + ')</h2>' +
    '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:10px">' +
    '<button class="btn sm" id="alphaResetBtn" type="button">Reset</button>' +
    '<button class="btn sm" id="alphaPrevBtn" type="button">Step -1</button>' +
    '<button class="btn primary sm" id="alphaPlayBtn" type="button">Play</button>' +
    '<button class="btn sm" id="alphaNextBtn" type="button">Step +1</button>' +
    '<button class="btn sm" id="alphaEndBtn" type="button">Jump End</button>' +
    '<input type="range" id="alphaSlider" min="0" max="' + maxIdx + '" value="' + maxIdx + '" style="flex:1;min-width:140px">' +
    '<span id="alphaBarLabel" class="sub" style="min-width:130px;text-align:right"></span>' +
    '</div>' +
    '<div id="alphaLiveKpis" class="kpis"></div>' +
    '<div id="alphaChartHost" style="margin-bottom:10px"></div>' +
    '<div id="alphaTradeHost"></div>' +
    '</div>';

  $('alphaResetBtn').addEventListener('click', () => { stopAlphaPlayback(); paintRollingFrame(0); });
  $('alphaPrevBtn').addEventListener('click', () => { stopAlphaPlayback(); paintRollingFrame(Math.max(0, ALPHA_SIM_STATE.cursor - 1)); });
  $('alphaNextBtn').addEventListener('click', () => { stopAlphaPlayback(); paintRollingFrame(Math.min(maxIdx, ALPHA_SIM_STATE.cursor + 1)); });
  $('alphaEndBtn').addEventListener('click', () => { stopAlphaPlayback(); paintRollingFrame(maxIdx); });
  $('alphaSlider').addEventListener('input', (e) => { stopAlphaPlayback(); paintRollingFrame(Number(e.target.value)); });
  $('alphaPlayBtn').addEventListener('click', () => {
    if (ALPHA_PLAY_TIMER) { stopAlphaPlayback(); return; }
    if (ALPHA_SIM_STATE.cursor >= maxIdx) paintRollingFrame(0);
    $('alphaPlayBtn').textContent = 'Pause';
    ALPHA_PLAY_TIMER = setInterval(() => {
      if (!ALPHA_SIM_STATE || ALPHA_SIM_STATE.cursor >= maxIdx) { stopAlphaPlayback(); return; }
      paintRollingFrame(ALPHA_SIM_STATE.cursor + 1);
    }, 120);
  });
}

function paintRollingFrame(idx) {
  if (!ALPHA_SIM_STATE || !ALPHA_SIM_STATE.res) return;
  const res = ALPHA_SIM_STATE.res, curve = res.curve || [];
  if (!curve.length) return;
  const isFut = res.assetClass === 'futures';
  const bmSym = res.benchmark || (isFut ? 'ES=F' : 'SPY');
  ALPHA_SIM_STATE.cursor = Math.max(0, Math.min(curve.length - 1, idx));
  const c = curve[ALPHA_SIM_STATE.cursor], startCap = (res.params && res.params.startingCapital) || 100000;
  const stratRet = ((c.equity / startCap - 1) * 100).toFixed(2);
  const benchRet = ((c.benchmark / startCap - 1) * 100).toFixed(2);
  const excess = (Number(stratRet) - Number(benchRet)).toFixed(2);
  const tradesSoFar = (res.trades || []).filter((t) => t.date <= c.date);
  const slider = $('alphaSlider'), lbl = $('alphaBarLabel'), kpis = $('alphaLiveKpis'), chart = $('alphaChartHost'), th = $('alphaTradeHost');
  if (slider) slider.value = String(ALPHA_SIM_STATE.cursor);
  if (lbl) lbl.textContent = c.date + ' (' + (ALPHA_SIM_STATE.cursor + 1) + '/' + curve.length + ')';
  if (kpis) {
    const sub1 = isFut ? 'Gross ' + esc(c.grossLev) + 'x · Net ' + esc(c.netLev) + 'x' : 'Cash ' + money(c.cash);
    kpis.innerHTML = [
      ['Equity', money(c.equity), sub1],
      ['Strategy Return', fmtSigned(stratRet, '%'), esc(bmSym) + ' ' + fmtSigned(benchRet, '%')],
      ['Active Excess', fmtSigned(excess, '%'), 'Positions ' + esc(c.positionsCount)],
      ['Window Sharpe / DD', esc(res.metrics.sharpe) + ' / ' + esc(res.metrics.maxDrawdownPct) + '%', 'Trades ' + esc(tradesSoFar.length) + ' · Fees ' + money(res.metrics.totalFeesUsd)],
    ].map(([l, v, s]) => '<div class="kpi"><div class="n">' + v + '</div><div class="l">' + esc(l) + '</div><div class="s">' + esc(s) + '</div></div>').join('');
  }
  if (chart) chart.innerHTML = buildEquitySvg(curve, ALPHA_SIM_STATE.cursor, bmSym);
  if (th) {
    const recent = tradesSoFar.slice(-15).reverse().map((t) => {
      const buyLike = t.side === 'buy' || t.side === 'buy_long' || t.side === 'cover';
      const detail = isFut
        ? esc(Math.round((t.fromWeight || 0) * 100)) + '% &rarr; ' + esc(Math.round((t.toWeight || 0) * 100)) + '% (sig ' + esc(t.signal) + ')'
        : esc(t.reason);
      const qtyCol = isFut ? esc(t.label || t.symbol) : esc(t.qty);
      const pnlCol = isFut ? money(-(t.fee || 0)) : (t.realizedPnl != null ? money(t.realizedPnl) : '—');
      return '<tr><td>' + esc(t.date) + '</td><td>' + esc(t.signalDate) + '</td><td><b>' + esc(t.symbol) + '</b></td><td class="' + (buyLike ? 'pos' : 'neg') + '">' + esc(String(t.side || '').toUpperCase()) + '</td><td>' + detail + '</td><td class="num">' + qtyCol + '</td><td class="num">' + esc(t.price) + '</td><td class="num">' + pnlCol + '</td></tr>';
    }).join('');
    th.innerHTML = '<div class="sub" style="margin:6px 0 4px">Executed rolling-ticker fills through ' + esc(c.date) + ' (latest 15 of ' + esc(tradesSoFar.length) + ')</div>' +
      '<div style="overflow-x:auto"><table><thead><tr><th>Fill Bar</th><th>Signal Bar</th><th>Symbol</th><th>Side</th><th>' + (isFut ? 'Target Weight Shift' : 'Reason') + '</th><th class="num">' + (isFut ? 'Contract' : 'Qty') + '</th><th class="num">Fill Px</th><th class="num">' + (isFut ? 'Est Fee' : 'Realized P&amp;L') + '</th></tr></thead><tbody>' +
      (recent || '<tr><td colspan="8" class="sub">No fills yet at this bar. Step forward or click Play.</td></tr>') + '</tbody></table></div>';
  }
}
