'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROUTES = path.join(__dirname, '..', 'routes');
const cal = require(path.join(ROUTES, 'quant', 'market-calendar.js'));
const { buildTearsheet } = require(path.join(ROUTES, 'quant', 'tearsheet.js'));
const { evaluateLivePortfolioRisk } = require(path.join(ROUTES, 'quant', 'live-risk.js'));
const { analyzeExecutionSlippage } = require(path.join(ROUTES, 'quant', 'slippage.js'));
const { extractStatementsFromFacts } = require(path.join(ROUTES, 'trading-edgar-statements.js'));
const { ToolRegistry, assembleResearchBundle } = require(path.join(ROUTES, 'research', 'tools-registry.js'));
const { runAdversarialCommittee } = require(path.join(ROUTES, 'research', 'desk-debate.js'));
const { evaluateCalibration } = require(path.join(ROUTES, 'research', 'calibration.js'));
const { reviewPrompt, parseReview } = require(path.join(ROUTES, 'futures', 'review.js'));

function syntheticBars(startPrice, dailyReturns) {
  const out = [];
  let px = startPrice;
  const startMs = Date.parse('2026-01-02T00:00:00Z');
  for (let i = 0; i < dailyReturns.length; i += 1) {
    const date = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
    if (i > 0) px *= 1 + dailyReturns[i];
    out.push({ date, close: Number(px.toFixed(4)) });
  }
  return out;
}

test('algorithmic NYSE market calendar computes accurate holidays beyond 2027', () => {
  const h2025 = cal.nyseHolidaysForYear(2025);
  assert.ok(h2025.has('2025-01-09'), 'Jimmy Carter national day of mourning');
  assert.ok(h2025.has('2025-04-18'), 'Good Friday 2025');
  const h2028 = cal.nyseHolidaysForYear(2028);
  assert.ok(h2028.has('2028-04-14'), 'Good Friday 2028');
  assert.ok(h2028.has('2028-06-19'), 'Juneteenth 2028');
  assert.ok(h2028.has('2028-07-04'), 'Independence Day 2028');
  assert.ok(h2028.has('2028-11-23'), 'Thanksgiving 2028 (4th Thursday)');
  assert.ok(h2028.has('2028-12-25'), 'Christmas 2028');
  const h2030 = cal.nyseHolidaysForYear(2030);
  assert.ok(h2030.has('2030-04-19'), 'Good Friday 2030');
  assert.equal(cal.isNyseTradingDay('2028-07-04'), false);
  assert.equal(cal.isNyseTradingDay('2028-07-05'), true);
  assert.equal(cal.previousNyseSession('2028-07-05'), '2028-07-03');
  assert.ok(cal.nyseSessionDates('2028-01-01', '2028-12-31').length >= 250);
});

test('QuantStats tearsheet computes excess Sharpe, Sortino, drawdowns, heatmap and rolling 63d stats', () => {
  const curve = [];
  let eq = 100_000, bench = 100_000;
  const startMs = Date.parse('2026-01-02T00:00:00Z');
  for (let i = 0; i < 90; i += 1) {
    const date = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
    const r = i >= 30 && i < 40 ? -0.012 : (i % 3 === 0 ? -0.003 : 0.006);
    const rb = i % 4 === 0 ? -0.004 : 0.003;
    if (i > 0) { eq *= 1 + r; bench *= 1 + rb; }
    curve.push({ date, equity: eq, benchmark: bench });
  }
  const sheet = buildTearsheet(curve, { riskFreeAnnual: 0.043, riskFreeSource: 'cached-13w-treasury' });
  assert.equal(sheet.available, true);
  assert.equal(sheet.riskFreeAnnualPct, 4.3);
  assert.ok(typeof sheet.metrics.sharpe === 'number');
  assert.ok(typeof sheet.metrics.sortino === 'number');
  assert.ok(typeof sheet.metrics.calmar === 'number');
  assert.ok(typeof sheet.metrics.omega === 'number');
  assert.ok(typeof sheet.metrics.profitFactor === 'number');
  assert.ok(sheet.metrics.maxDrawdownPct < 0);
  assert.ok(sheet.topDrawdowns.length >= 1);
  assert.ok(sheet.monthlyReturns.length >= 1);
  assert.ok(sheet.rolling63d.length > 0);
  assert.ok(typeof sheet.metrics.beta === 'number');
});

test('evaluateLivePortfolioRisk computes VaR/CVaR, Beta, HHI, Risk-Parity drift and stress tests', () => {
  const n = 70;
  const spyRet = Array.from({ length: n }, (_, i) => (i % 5 === 0 ? -0.018 : i % 3 === 0 ? 0.012 : 0.002));
  const aaplRet = spyRet.map((r, i) => r * 1.2 + (i % 7 === 0 ? -0.006 : 0.002));
  const tltRet = spyRet.map((r, i) => -r * 0.4 + (i % 4 === 0 ? 0.003 : -0.001));
  const series = {
    SPY: syntheticBars(500, spyRet),
    AAPL: syntheticBars(200, aaplRet),
    TLT: syntheticBars(100, tltRet),
  };
  const account = {
    equity: 100_000,
    positions: [{ symbol: 'AAPL', marketValue: 70_000 }, { symbol: 'TLT', marketValue: 30_000 }],
  };
  const risk = evaluateLivePortfolioRisk(account, series);
  assert.equal(risk.status, 'ok');
  assert.equal(risk.grossExposurePct, 100);
  assert.ok(risk.var.historical95Pct > 0);
  assert.ok(risk.var.cvar95Pct >= risk.var.historical95Pct);
  assert.ok(risk.var.cornishFisher95Pct > 0);
  assert.ok(risk.var.studentT95Pct > 0);
  assert.ok(risk.spyBeta > 0.5 && risk.spyBeta < 1.2);
  assert.equal(risk.concentration.hhi, 0.58);
  assert.equal(risk.riskParityDrift.length, 2);
  assert.equal(risk.stressScenarios.length, 3);
  assert.ok(risk.stressScenarios[1].estimatedDollarImpact < 0);
});

test('analyzeExecutionSlippage computes signed implementation shortfall bps and cost drift', () => {
  const orders = [
    { symbol: 'AAPL', side: 'buy', status: 'filled', qty: 100, limitPrice: 200, averageFillPrice: 200.20 }, // +10 bps adverse
    { symbol: 'MSFT', side: 'sell', status: 'filled', qty: 50, limitPrice: 400, averageFillPrice: 399.80 }, // +5 bps adverse
    { symbol: 'NVDA', side: 'buy', status: 'rejected', qty: 10, limitPrice: 120 },
  ];
  const rep = analyzeExecutionSlippage(orders, { assumedBacktestBps: 5 });
  assert.equal(rep.submittedCount, 3);
  assert.equal(rep.filledCount, 2);
  assert.equal(rep.rejectedCount, 1);
  assert.equal(rep.fillRatePct, 66.67);
  assert.equal(rep.weightedAvgSlippageBps, 7.5);
  assert.equal(rep.costDriftBps, 2.5);
  assert.equal(rep.bySymbol.length, 2);
});

test('SEC EDGAR 3-Statement XBRL parser strictly enforces filed <= asOfDate (zero lookahead)', () => {
  const companyFacts = {
    cik: 320193,
    entityName: 'Example Corp',
    facts: {
      'us-gaap': {
        Revenues: {
          units: {
            USD: [
              { start: '2024-01-01', end: '2024-12-31', filed: '2025-02-15', form: '10-K', accn: '0000320193-25-000001', val: 100_000_000 },
              { start: '2025-01-01', end: '2025-12-31', filed: '2026-02-15', form: '10-K', accn: '0000320193-26-000001', val: 120_000_000 },
            ],
          },
        },
        GrossProfit: { units: { USD: [{ start: '2024-01-01', end: '2024-12-31', filed: '2025-02-15', form: '10-K', val: 60_000_000 }] } },
        OperatingIncomeLoss: { units: { USD: [{ start: '2024-01-01', end: '2024-12-31', filed: '2025-02-15', form: '10-K', val: 25_000_000 }] } },
        NetIncomeLoss: { units: { USD: [{ start: '2024-01-01', end: '2024-12-31', filed: '2025-02-15', form: '10-K', val: 20_000_000 }] } },
        NetCashProvidedByUsedInOperatingActivities: { units: { USD: [{ start: '2024-01-01', end: '2024-12-31', filed: '2025-02-15', form: '10-K', val: 30_000_000 }] } },
        PaymentsToAcquirePropertyPlantAndEquipment: { units: { USD: [{ start: '2024-01-01', end: '2024-12-31', filed: '2025-02-15', form: '10-K', val: 5_000_000 }] } },
        StockholdersEquity: { units: { USD: [{ end: '2024-12-31', filed: '2025-02-15', form: '10-K', val: 80_000_000 }] } },
        LongTermDebt: { units: { USD: [{ end: '2024-12-31', filed: '2025-02-15', form: '10-K', val: 40_000_000 }] } },
      },
    },
  };
  // Querying as of 2026-01-15 MUST NOT see the 2025 10-K filed on 2026-02-15!
  const pit = extractStatementsFromFacts(companyFacts, { symbol: 'EXMP', asOfDate: '2026-01-15', marketCap: 400_000_000 });
  assert.equal(pit.annual.length, 1);
  assert.equal(pit.annual[0].periodEnd, '2024-12-31');
  assert.equal(pit.annual[0].cashflow.freeCashFlow, 25_000_000);
  assert.equal(pit.ratios.grossMarginPct, 60);
  assert.equal(pit.ratios.netMarginPct, 20);
  assert.equal(pit.ratios.roePct, 25);
  assert.equal(pit.ratios.debtToEquity, 0.5);
  assert.equal(pit.ratios.peRatio, 20);
  assert.equal(pit.ratios.fcfYieldPct, 6.25);

  // Querying after filing date 2026-02-20 sees BOTH periods and computes 20% YoY revenue growth.
  const after = extractStatementsFromFacts(companyFacts, { symbol: 'EXMP', asOfDate: '2026-02-20' });
  assert.equal(after.annual.length, 2);
  assert.equal(after.ratios.revenueYoYPct, 20);
});

test('ToolRegistry requires asOfDate and runs DCF, ratios, risk, sizing, bundle, and 5-lens committee', async () => {
  const reg = new ToolRegistry();
  await assert.rejects(() => reg.invoke('dcf_valuation', { freeCashFlow: 100, sharesDiluted: 10 }), /asOfDate/i);
  const dcf = await reg.invoke('dcf_valuation', { asOfDate: '2026-09-01', freeCashFlow: 1000, sharesDiluted: 100, growthRate: 0.1, wacc: 0.1, terminalGrowth: 0.025, currentPrice: 120 });
  assert.ok(dcf.data.intrinsicPerShare > 100);
  assert.equal(dcf.data.sensitivity.length, 3);

  const bundle = assembleResearchBundle('NVDA', '2026-09-01', {
    quote: { price: 120 },
    statements: { ratios: { periodEnd: '2025-12-31', filedAsOf: '2026-02-20', revenueYoYPct: 25, netMarginPct: 35, debtToEquity: 0.3, fcfYieldPct: 4.5, peRatio: 30 } },
    technicals: { price: 120, sma50: 112, sma200: 100, rsi14: 58, atr14: 4 },
    insiders: [
      { observedAt: '2026-08-20', side: 'buy' },
      { observedAt: '2026-09-15', side: 'sell' }, // future relative to asOfDate -> filtered out
    ],
    kalshiMarkets: [{ date: '2026-09-01', ticker: 'FED-CUT', title: 'Fed cut in September', yesProbPct: 68 }],
  });
  assert.equal(bundle.altData.openInsider.count, 1, 'future insider row filtered out');
  const committee = runAdversarialCommittee(bundle, { accountEquity: 100_000 });
  assert.equal(committee.researchOnly, true);
  assert.equal(committee.liveExecutionAvailable, false);
  assert.equal(committee.ordersSubmitted, 0);
  assert.equal(committee.stance, 'constructive_bull');
  assert.ok(committee.bullMemo.pointCount >= 4);
  assert.ok(committee.sizingBands.bands.neutral.shares > 0);
});

test('calibration scorecard enforces 30-sample floor and detects calibrated edge', () => {
  const small = evaluateCalibration([{ probability: 0.8, outcome: 1 }, { probability: 0.2, outcome: 0 }]);
  assert.equal(small.calibrated, false);
  assert.equal(small.verdict, 'insufficient_sample');

  const goodRows = [];
  for (let i = 0; i < 36; i += 1) {
    goodRows.push(i % 2 === 0 ? { probability: 0.85, outcome: i % 10 === 0 ? 0 : 1 } : { probability: 0.15, outcome: i % 10 === 1 ? 1 : 0 });
  }
  const good = evaluateCalibration(goodRows);
  assert.equal(good.gradedCount, 36);
  assert.equal(good.calibrated, true);
  assert.equal(good.verdict, 'calibrated_edge');
  assert.ok(good.brierScore < good.baselineBrier);
  assert.ok(good.brierSkillScore > 0);
});

test('futures review keeps forwardAssessment null without forwardEvidence and validates fingerprint when present', () => {
  const runBase = {
    config: { roots: ['ES'], timeframe: '1h', ltfTimeframe: '5m', source: 'schwab', adjust: 'none', start: '2026-01-01', end: '2026-06-01', split: {}, stageGrids: {}, quality: {} },
    markets: [{ root: 'ES', contract: 'ESM6', series: 'live', evidenceFingerprint: 'fp-es-1', bars: 100, chartFrom: '2026-01-01', chartAsOf: '2026-06-01', latestCompleteOosEnd: '2026-06-01', outOfSampleTrades: 20, outOfSampleNet: 500, worstOutOfSampleMaxDD: -100, quality: {}, report: { windows: [] } }],
  };
  assert.throws(
    () => parseReview(JSON.stringify({ summary: 'ok', limitations: ['l1'], evidence: [{ root: 'ES', fingerprint: 'fp-es-1' }], forwardAssessment: { contextFingerprint: 'x', summary: 'y' }, nextStudy: null }), runBase, Date.now()),
    /no forward evidence/i,
  );
  const runWithForward = { ...runBase, forwardEvidence: { contextFingerprint: 'fwd-sha-99', gradedCount: 35, brierScore: 0.16, hitRatePct: 68.5 } };
  assert.match(reviewPrompt(runWithForward), /fwd-sha-99/);
  const parsed = parseReview(
    JSON.stringify({
      summary: 'Walk-forward aligns with forward ledger.',
      limitations: ['Single contract history.'],
      evidence: [{ root: 'ES', fingerprint: 'fp-es-1' }],
      forwardAssessment: { contextFingerprint: 'fwd-sha-99', summary: 'Graded forward Brier 0.16 beats baseline.', confidenceVerdict: 'calibrated' },
      nextStudy: null,
    }),
    runWithForward,
    Date.now(),
  );
  assert.equal(parsed.forwardAssessment.contextFingerprint, 'fwd-sha-99');
  assert.equal(parsed.forwardAssessment.confidenceVerdict, 'calibrated');
});
