'use strict';

const MIN_GRADED_FOR_CALIBRATION = 30;
const EPS = 1e-6;
const round = (v, d = 4) => (Number.isFinite(v) ? Number(v.toFixed(d)) : null);

/** Normalize one prediction row into { prob: [0,1], outcome: 0|1, horizon, symbol } or null if ungraded/invalid. */
function normalizeGradedRow(row) {
  if (!row || typeof row !== 'object') return null;
  const rawProb = row.probability ?? row.prob ?? row.confidence;
  let prob = Number(rawProb);
  if (!Number.isFinite(prob)) return null;
  if (prob > 1 && prob <= 100) prob /= 100;
  if (prob < 0 || prob > 1) return null;
  let outcome = null;
  if (row.outcome === true || row.outcome === 1 || row.correct === true || row.correct === 1 || row.status === 'correct') outcome = 1;
  else if (row.outcome === false || row.outcome === 0 || row.correct === false || row.correct === 0 || row.status === 'incorrect') outcome = 0;
  if (outcome === null) return null;
  return { prob, outcome, symbol: row.symbol || null, horizon: row.horizon || row.horizon_days || null };
}

/**
 * Evaluate probabilistic calibration across graded directional/event predictions.
 * Enforces the Kalshi-aligned statistical floor (gradedCount >= 30 && brierScore < baselineBrier).
 */
function evaluateCalibration(predictions) {
  const rows = (Array.isArray(predictions) ? predictions : []).map(normalizeGradedRow).filter(Boolean);
  const n = rows.length;
  if (!n) {
    return {
      gradedCount: 0,
      minRequired: MIN_GRADED_FOR_CALIBRATION,
      calibrated: false,
      verdict: 'insufficient_sample',
      brierScore: null,
      baselineBrier: null,
      brierSkillScore: null,
      logLoss: null,
      hitRatePct: null,
      expectedCalibrationError: null,
      buckets: [],
    };
  }
  const baseRate = rows.reduce((s, r) => s + r.outcome, 0) / n;
  const baselineBrier = baseRate * (1 - baseRate);
  let brierSum = 0, logLossSum = 0, hits = 0;
  const bins = Array.from({ length: 10 }, (_, idx) => ({
    bucket: `${idx * 10}-${(idx + 1) * 10}%`,
    low: idx / 10,
    high: (idx + 1) / 10,
    count: 0,
    probSum: 0,
    outcomeSum: 0,
  }));

  for (const r of rows) {
    brierSum += (r.prob - r.outcome) ** 2;
    const clamped = Math.min(1 - EPS, Math.max(EPS, r.prob));
    logLossSum += -(r.outcome * Math.log(clamped) + (1 - r.outcome) * Math.log(1 - clamped));
    if ((r.prob >= 0.5 && r.outcome === 1) || (r.prob < 0.5 && r.outcome === 0)) hits += 1;
    const binIdx = Math.min(9, Math.floor(r.prob * 10));
    bins[binIdx].count += 1;
    bins[binIdx].probSum += r.prob;
    bins[binIdx].outcomeSum += r.outcome;
  }

  const brierScore = brierSum / n;
  const brierSkillScore = baselineBrier > 0 ? 1 - brierScore / baselineBrier : null;
  let ece = 0;
  const buckets = bins.filter((b) => b.count > 0).map((b) => {
    const avgPredicted = b.probSum / b.count;
    const actualRate = b.outcomeSum / b.count;
    ece += (b.count / n) * Math.abs(avgPredicted - actualRate);
    return {
      bucket: b.bucket,
      count: b.count,
      avgPredictedPct: round(avgPredicted * 100, 1),
      actualRatePct: round(actualRate * 100, 1),
      gapPct: round((actualRate - avgPredicted) * 100, 1),
    };
  });

  const meetsFloor = n >= MIN_GRADED_FOR_CALIBRATION;
  const beatsBaseline = brierScore < baselineBrier;
  const calibrated = meetsFloor && beatsBaseline;
  const verdict = !meetsFloor ? 'insufficient_sample' : beatsBaseline ? 'calibrated_edge' : 'uncalibrated_no_edge';

  return {
    gradedCount: n,
    minRequired: MIN_GRADED_FOR_CALIBRATION,
    calibrated,
    verdict,
    baseRatePct: round(baseRate * 100, 2),
    hitRatePct: round((hits / n) * 100, 2),
    brierScore: round(brierScore, 4),
    baselineBrier: round(baselineBrier, 4),
    brierSkillScore: round(brierSkillScore, 4),
    logLoss: round(logLossSum / n, 4),
    expectedCalibrationError: round(ece, 4),
    buckets,
  };
}

module.exports = { evaluateCalibration, normalizeGradedRow, MIN_GRADED_FOR_CALIBRATION };
