/**
 * clinicalMetrics.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Track B: Pure metric computation functions.
 * Input:  raw ClinicalTestSession document (the per-trial event data).
 * Output: flat clinicalMetrics object — all numbers, no arrays.
 *
 * Pure functions: no DB calls, no Express, fully unit-testable.
 * Scoring rubrics documented in docs/ASSESSMENT_MODULE.md §4.
 * ─────────────────────────────────────────────────────────────────────────────
 */

// ─── Thresholds (keep in sync with frontend constants.js) ────────────────────
const REACH_FAST_THRESHOLD_MS   = 3000;
const REACH_SLOW_THRESHOLD_MS   = 6000;
const REACH_PARTIAL_RATIO       = 0.50;  // 50% of target radius = score 1

const TRANSFER_ARAT_DIVISOR     = 5;     // blocks per ARAT proxy point

const PINCH_CLEAN_THRESHOLD     = 0.04;  // normalised tip distance
const PINCH_PARTIAL_THRESHOLD   = 0.08;
const PINCH_ATTEMPT_THRESHOLD   = 0.15;
const PINCH_FULL_DWELL_MS       = 600;
const PINCH_PARTIAL_DWELL_MS    = 400;

const REACTION_BEST_RT_MS       = 200;
const REACTION_WORST_RT_MS      = 1200;
const REACTION_TRIALS           = 10;
const REACTION_TIME_FLOOR       = 0.5;   // a hit is never worth less than 50% of its points (games paradigm)

const ROM_SHOULDER_THRESHOLDS   = { full: 120, half: 75, low: 30 };  // degrees
const ROM_ELBOW_THRESHOLDS      = { full: 140, half: 90, low: 45 };
const ROM_VERTICAL_THRESHOLDS   = { full: 65,  half: 40, low: 15 };

// ─── MCID (Minimal Clinically Important Difference) thresholds ────────────────
// Source: Beebe & Lang (2009), van der Lee et al. for ARAT, Chen et al. for FMA
const MCID = {
  gross_totalScore:          1.0,  // ARAT Gross: 1 pt
  transfer_blocksTransferred: 5.5, // BBT: 5.5 blocks (Lang et al. 2008)
  pinch_totalScore:          1.0,  // ARAT Pinch: 1 pt
  reaction_reactionScore:    0.5,  // WMFT Proxy: 0.5 pts
  rom_totalScore:            1.0,  // FMA Proximal: ~4° shoulder ≈ 1 pt tier
  clinical_overallScore:     5.0,  // Overall composite: 5 pts
};

exports.MCID = MCID;

// ─── Helpers ─────────────────────────────────────────────────────────────────

// Missing values stay missing. Number(null) is 0, so null and '' must be handled first.
const safeNum = (v, fallback = null) => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const mean = (arr) => {
  const valid = arr.filter(v => Number.isFinite(v));
  return valid.length ? valid.reduce((s, v) => s + v, 0) / valid.length : null;
};

const median = (arr) => {
  const valid = arr.filter(Number.isFinite).sort((a, b) => a - b);
  if (!valid.length) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 0 ? (valid[mid - 1] + valid[mid]) / 2 : valid[mid];
};

const percentile = (arr, p) => {
  const valid = arr.filter(Number.isFinite).sort((a, b) => a - b);
  if (!valid.length) return null;
  return valid[Math.max(0, Math.ceil((p / 100) * valid.length) - 1)];
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Score a single value against a 3-tier threshold rubric.
 * Returns 3/2/1/0.
 */
const scoreByThresholds = (value, thresholds) => {
  if (value === null || value === undefined) return 0;
  if (value >= thresholds.full)  return 3;
  if (value >= thresholds.half)  return 2;
  if (value >= thresholds.low)   return 1;
  return 0;
};

// ─── Test 1: Gross Arm Reach ─────────────────────────────────────────────────

/**
 * Score a single zone's reach attempt.
 * @param {Object} zone - { success, latency_ms, compensationDetected, partialReach }
 * @returns {number} 0–3
 */
const scoreReachZone = (zone) => {
  if (!zone) return 0;
  if (!zone.success) {
    return zone.partialReach ? 1 : 0;
  }
  // ARAT rubric: 3 = reached within the fast threshold with normal posture.
  // 2 = reached but abnormally long (> REACH_FAST_THRESHOLD_MS, up to any time) or with trunk compensation.
  const lat = safeNum(zone.latency_ms, Infinity);
  if (lat <= REACH_FAST_THRESHOLD_MS && !zone.compensationDetected) return 3;
  return 2;
};

/**
 * @param {Object} test1 - test1_grossReach from ClinicalTestSession
 * @returns {Object} gross reach flat metrics
 */
const computeGrossReachMetrics = (test1) => {
  if (!test1 || !test1.zones || !test1.zones.length) return {};

  const zones = test1.zones;
  const findZone = (name) => zones.find(z => z.zone === name) || null;

  const mouth  = findZone('mouth');
  const top    = findZone('top_head');
  const behind = findZone('behind_head');

  const mouthScore  = scoreReachZone(mouth);
  const topScore    = scoreReachZone(top);
  const behindScore = scoreReachZone(behind);
  const total       = mouthScore + topScore + behindScore;

  const latencies = zones.map(z => safeNum(z.latency_ms)).filter(v => v !== null);
  const compTimes = zones.map(z => safeNum(z.completionTime_ms)).filter(v => v !== null);
  const vels      = zones.map(z => safeNum(z.avgVelocity)).filter(v => v !== null);
  const peakVels  = zones.map(z => safeNum(z.peakVelocity)).filter(v => v !== null);
  const smooths   = zones.map(z => safeNum(z.trajectorySmoothness)).filter(v => v !== null);
  const corrects  = zones.map(z => safeNum(z.correctiveMovements, 0));
  const compCount = zones.filter(z => z.compensationDetected).length;

  return {
    gross_mouthScore:           mouthScore,
    gross_topHeadScore:         topScore,
    gross_behindHeadScore:      behindScore,
    gross_totalScore:           total,
    gross_avgLatency_ms:        mean(latencies),
    gross_compensationCount:    compCount,
    gross_avgCompletionTime_ms: safeNum(test1.avgCompletionTime_ms, mean(compTimes)),
    gross_avgVelocity:          safeNum(test1.avgVelocity, mean(vels)),
    gross_peakVelocity:         safeNum(test1.peakVelocity, peakVels.length ? Math.max(...peakVels) : null),
    gross_trajectorySmoothness: safeNum(test1.trajectorySmoothness, mean(smooths)),
    gross_correctiveMovements:  safeNum(test1.totalCorrectiveMovements, corrects.reduce((a, b) => a + b, 0)),
  };
};

// ─── Test 2: Object Transfer ─────────────────────────────────────────────────

/**
 * @param {Object} test2 - test2_objectTransfer from ClinicalTestSession
 * @returns {Object} transfer flat metrics
 */
const computeTransferMetrics = (test2) => {
  // No trials and no count means the test was not performed: produce no scores.
  if (!test2 || (!(test2.trials && test2.trials.length) && test2.blocksTransferred == null)) return {};

  const trials     = test2.trials || [];
  const successes  = trials.filter(t => t.success);
  const blocks     = safeNum(test2.blocksTransferred, successes.length);
  const aratProxy  = Math.min(3, Math.floor(blocks / TRANSFER_ARAT_DIVISOR));

  const pickTimes  = successes.map(t => safeNum(t.pickTime_ms)).filter(v => v !== null);
  const dropTimes  = successes.map(t => safeNum(t.dropTime_ms)).filter(v => v !== null);
  const compTimes  = successes.map(t => safeNum(t.completionTime_ms)).filter(v => v !== null);
  const vels       = successes.map(t => safeNum(t.avgVelocity)).filter(v => v !== null);
  const peakVels   = successes.map(t => safeNum(t.peakVelocity)).filter(v => v !== null);
  const smooths    = successes.map(t => safeNum(t.trajectorySmoothness)).filter(v => v !== null);
  const corrects   = trials.map(t => safeNum(t.correctiveMovements, 0));
  const elbows     = trials.map(t => safeNum(t.elbowAngle)).filter(v => v !== null && v > 0);
  const shoulders  = trials.map(t => safeNum(t.shoulderAngle)).filter(v => v !== null && v > 0);

  const misses     = safeNum(test2.missCount, trials.length - successes.length);
  const penalty    = safeNum(test2.collisionPenalty, Math.round(misses * 0.1 * 100) / 100);
  const score      = safeNum(test2.score, Math.max(0, Math.round((blocks - penalty) * 100) / 100));

  return {
    transfer_blocksTransferred:    blocks,
    transfer_score:                score,
    transfer_collisionPenalty:     penalty,
    transfer_aratProxyScore:       aratProxy,
    transfer_avgPickTime_ms:       mean(pickTimes),
    transfer_avgDropTime_ms:       mean(dropTimes),
    transfer_avgCompletionTime_ms: safeNum(test2.avgCompletionTime_ms, mean(compTimes)),
    transfer_avgVelocity:          safeNum(test2.avgVelocity, mean(vels)),
    transfer_peakVelocity:         safeNum(test2.peakVelocity, peakVels.length ? Math.max(...peakVels) : null),
    transfer_trajectorySmoothness: safeNum(test2.trajectorySmoothness, mean(smooths)),
    transfer_correctiveMovements:  safeNum(test2.totalCorrectiveMovements, corrects.reduce((a, b) => a + b, 0) + misses),
    transfer_missCount:            misses,
    transfer_elbowAngle_mean:      mean(elbows),
    transfer_shoulderAngle_mean:   mean(shoulders),
  };
};

// ─── Test 3: Finger Spread & Pinch ───────────────────────────────────────────

/**
 * Score a single pinch attempt.
 * @param {Object} attempt - { accuracy, dwellActual_ms }
 * @returns {number} 0–3
 */
const scorePinchAttempt = (attempt) => {
  if (!attempt) return 0;
  const acc   = safeNum(attempt.accuracy, 1);
  const dwell = safeNum(attempt.dwellActual_ms, 0);

  // A dwell with no pinch (tips too far apart) is not a pinch: no credit at all.
  // Previously a 400 ms hold alone earned 2 points regardless of accuracy.
  if (acc > PINCH_ATTEMPT_THRESHOLD) return 0;

  if (acc <= PINCH_CLEAN_THRESHOLD && dwell >= PINCH_FULL_DWELL_MS)      return 3;
  if (acc <= PINCH_PARTIAL_THRESHOLD || dwell >= PINCH_PARTIAL_DWELL_MS) return 2;
  return 1;
};

/**
 * @param {Object} test3 - test3_pinch from ClinicalTestSession
 * @returns {Object} pinch flat metrics
 */
const computePinchMetrics = (test3) => {
  // No attempts and no open-hand result means the test was not performed.
  if (!test3 || (!(test3.pinchAttempts && test3.pinchAttempts.length) && test3.handOpenSuccess == null)) return {};

  const attempts    = test3.pinchAttempts || [];
  const findFinger  = (name) => attempts.find(a => a.finger === name);

  // Open hand spread scored as 0 or 3 (binary — can or cannot spread)
  const openAttempt   = findFinger('open');
  const openScore     = openAttempt?.success ? 3 : (test3.handOpenSuccess ? 3 : 0);

  const indexAttempt  = findFinger('index');
  const middleAttempt = findFinger('middle');
  const ringAttempt   = findFinger('ring');
  const pinkyAttempt  = findFinger('pinky');

  const indexScore  = scorePinchAttempt(indexAttempt);
  const middleScore = scorePinchAttempt(middleAttempt);
  const ringScore   = scorePinchAttempt(ringAttempt);
  const pinkyScore  = scorePinchAttempt(pinkyAttempt);

  // Total: open (0/3) + index (0-3) + middle (0-3) + ring (0-3) + pinky (0-3) = max 15
  const total = openScore + indexScore + middleScore + ringScore + pinkyScore;

  const compTimes = attempts.map(a => safeNum(a.completionTime_ms)).filter(v => v !== null);
  const vels      = attempts.map(a => safeNum(a.avgVelocity)).filter(v => v !== null);
  const smooths   = attempts.map(a => safeNum(a.trajectorySmoothness)).filter(v => v !== null);
  const corrects  = attempts.map(a => safeNum(a.correctiveMovements, 0));

  return {
    pinch_handOpenSuccess:      Boolean(test3.handOpenSuccess),
    pinch_handOpenSpread:       safeNum(test3.handOpenSpread),
    pinch_openScore:            openScore,
    pinch_indexScore:           indexScore,
    pinch_middleScore:          middleScore,
    pinch_ringScore:            ringScore,
    pinch_pinkyScore:           pinkyScore,
    pinch_totalScore:           total,  // 0–15 (5 poses × max 3)
    pinch_avgCompletionTime_ms: safeNum(test3.avgCompletionTime_ms, mean(compTimes)),
    pinch_avgVelocity:          safeNum(test3.avgVelocity, mean(vels)),
    pinch_trajectorySmoothness: safeNum(test3.trajectorySmoothness, mean(smooths)),
    pinch_correctiveMovements:  safeNum(test3.totalCorrectiveMovements, corrects.reduce((a, b) => a + b, 0)),
  };
};

// ─── Test 4: Timed Reaction Strike ───────────────────────────────────────────

/**
 * @param {Object} test4 - test4_reactionStrike from ClinicalTestSession
 * @returns {Object} reaction flat metrics
 */
const computeReactionMetrics = (test4) => {
  if (!test4 || !test4.trials || !test4.trials.length) return {};

  const trials    = test4.trials;
  const hits      = trials.filter(t => t.hit);
  const rts       = hits.map(t => safeNum(t.reactionTime_ms)).filter(v => v !== null && v > 0);
  const compTimes = hits.map(t => safeNum(t.completionTime_ms)).filter(v => v !== null);
  const vels      = hits.map(t => safeNum(t.avgVelocity)).filter(v => v !== null);
  const peakVels  = hits.map(t => safeNum(t.peakVelocity)).filter(v => v !== null);
  const jerks     = trials.map(t => safeNum(t.trajectoryJerk)).filter(v => v !== null);
  const smooths   = hits.map(t => safeNum(t.trajectorySmoothness)).filter(v => v !== null);
  const corrects  = trials.map(t => safeNum(t.correctiveMovements, 0));
  const avgJerk   = mean(jerks);
  const smooth    = avgJerk !== null ? clamp(1 / (1 + avgJerk), 0, 1) : null;

  const avgRT     = mean(rts);
  const hitRate   = trials.length > 0 ? hits.length / trials.length : 0;

  // Per trial, as in the games: a miss scores 0. A hit scores 10 x time factor, where the time factor
  // runs from 1 at REACTION_BEST_RT_MS down to REACTION_TIME_FLOOR at REACTION_WORST_RT_MS.
  // A hit that was slow still earns points, but never less than the floor. The score is the mean over
  // recorded trials (0–10). The client-side reactionScore is ignored: the server computes it from the trials.
  const trialPoints = trials.map((t) => {
    if (!t.hit) return 0;
    const rt = safeNum(t.reactionTime_ms);
    const z = rt === null ? 0 : clamp((REACTION_WORST_RT_MS - rt) / (REACTION_WORST_RT_MS - REACTION_BEST_RT_MS), 0, 1);
    return 10 * (REACTION_TIME_FLOOR + (1 - REACTION_TIME_FLOOR) * z);
  });
  const reactionScore = trialPoints.length ? Math.round((trialPoints.reduce((a, b) => a + b, 0) / trialPoints.length) * 10) / 10 : null;

  return {
    reaction_avgRT_ms:             avgRT,
    reaction_medianRT_ms:          median(rts),
    reaction_p90RT_ms:             percentile(rts, 90),
    reaction_avgCompletionTime_ms: safeNum(test4.avgCompletionTime_ms, mean(compTimes)),
    reaction_avgVelocity:          safeNum(test4.avgVelocity, mean(vels)),
    reaction_peakVelocity:         safeNum(test4.peakVelocity, peakVels.length ? Math.max(...peakVels) : null),
    reaction_hitAccuracy:          hitRate > 0 ? hitRate : (trials.length > 0 ? hits.length / trials.length : null),
    reaction_movementJerk:         avgJerk,
    reaction_smoothnessScore:      safeNum(test4.smoothnessScore, mean(smooths) || smooth),
    reaction_correctiveMovements:  safeNum(test4.totalCorrectiveMovements, corrects.reduce((a, b) => a + b, 0)),
    reaction_reactionScore:        reactionScore,
    reaction_trialsCompleted:      trials.length,
    reaction_hitsCount:            hits.length,
  };
};

// ─── Test 5: ROM Sweep ────────────────────────────────────────────────────────

/**
 * @param {Object} test5 - test5_romSweep from ClinicalTestSession
 * @returns {Object} ROM flat metrics
 */
const computeROMMetrics = (test5) => {
  // No angle measured at all means the sweep was not performed.
  if (!test5 || [test5.maxShoulderAbduction_deg, test5.maxElbowExtension_deg, test5.maxVerticalAngle_deg]
      .every((v) => v == null)) return {};

  const band = (v, t) => (v == null ? null : scoreByThresholds(v, t));
  const bands = [
    band(safeNum(test5.maxShoulderAbduction_deg), ROM_SHOULDER_THRESHOLDS),
    band(safeNum(test5.maxElbowExtension_deg), ROM_ELBOW_THRESHOLDS),
    band(safeNum(test5.maxVerticalAngle_deg), ROM_VERTICAL_THRESHOLDS),
  ];
  // The score needs all three maxima. A partial sweep is reported but not scored.
  const total = bands.every((v) => v !== null) ? bands.reduce((a, b) => a + b, 0) : null;

  return {
    rom_maxShoulderAbduction:  safeNum(test5.maxShoulderAbduction_deg),
    rom_maxElbowExtension:     safeNum(test5.maxElbowExtension_deg),
    rom_maxVerticalAngle:      safeNum(test5.maxVerticalAngle_deg),
    rom_sectorCoveragePct:     safeNum(test5.sectorCoveragePct),
    rom_maxReachRatio:         safeNum(test5.maxReachRatio),
    rom_validFrameFraction:    safeNum(test5.validFrameFraction),
    rom_lowQuality:            test5.lowQuality == null ? null : (test5.lowQuality ? 1 : 0),
    rom_avgAngularSpeed:       safeNum(test5.avgAngularSpeed_deg_s),
    rom_peakAngularSpeed:      safeNum(test5.peakAngularSpeed_deg_s),
    rom_trajectorySmoothness:  safeNum(test5.trajectorySmoothness),
    rom_speedDips:             safeNum(test5.speedDips),
    rom_sweepDuration_ms:      safeNum(test5.sweepDuration_ms),
    rom_totalScore:            total,
  };
};

// ─── Clinical Composite Score (0–100) ────────────────────────────────────────

const CLINICAL_WEIGHTS = {
  gross:    0.25,
  grasp:    0.20,
  pinch:    0.25,
  reaction: 0.15,
  rom:      0.15,
};

/**
 * @param {Object} m - merged clinical metrics object
 * @returns {number|null} clinical overall score 0–100
 */
const computeClinicalComposite = (m) => {
  // Normalise each component to 0–1:
  //   gross:    max 9 pts  (ARAT Gross 3 zones × 3)
  //   grasp:    max 3 pts  (BBT ARAT proxy)
  //   pinch:    max 15 pts (5 poses × 3)
  //   reaction: 0–10 scale → normalise /10
  //   rom:      max 9 pts  (FMA proximal)
  const grossNorm    = m.gross_totalScore     != null ? m.gross_totalScore / 9    : null;
  const graspNorm    = m.transfer_score       != null
    ? Math.min(1, m.transfer_score / 15)
    : m.transfer_aratProxyScore != null
    ? m.transfer_aratProxyScore / 3
    : null;
  const pinchNorm    = m.pinch_totalScore     != null ? m.pinch_totalScore / 15   : null;
  const reactionNorm = m.reaction_reactionScore != null
    ? Math.min(1, m.reaction_reactionScore / 10)
    : null;
  const romNorm      = m.rom_totalScore       != null ? m.rom_totalScore / 9      : null;

  const pairs = [
    [grossNorm,    CLINICAL_WEIGHTS.gross],
    [graspNorm,    CLINICAL_WEIGHTS.grasp],
    [pinchNorm,    CLINICAL_WEIGHTS.pinch],
    [reactionNorm, CLINICAL_WEIGHTS.reaction],
    [romNorm,      CLINICAL_WEIGHTS.rom],
  ].filter(([v]) => v !== null);

  if (!pairs.length) return null;

  const totalWeight = pairs.reduce((s, [, w]) => s + w, 0);
  const weighted    = pairs.reduce((s, [v, w]) => s + v * w, 0);
  return Math.round((weighted / totalWeight) * 100);
};

// ─── Main export: compute all Track B clinical metrics ───────────────────────

/**
 * Compute all Track B metrics from a raw ClinicalTestSession document.
 *
 * @param {Object} clinicalSession - ClinicalTestSession document from DB
 * @returns {Object} flat clinicalMetrics object ready for AssessmentSession.clinicalMetrics
 */
const computeClinicalMetrics = (clinicalSession) => {
  if (!clinicalSession) return {};

  const gross    = computeGrossReachMetrics(clinicalSession.test1_grossReach);
  const transfer = computeTransferMetrics(clinicalSession.test2_objectTransfer);
  const pinch    = computePinchMetrics(clinicalSession.test3_pinch);
  const reaction = computeReactionMetrics(clinicalSession.test4_reactionStrike);
  const rom      = computeROMMetrics(clinicalSession.test5_romSweep);

  const raw = { ...gross, ...transfer, ...pinch, ...reaction, ...rom };
  const composite = computeClinicalComposite(raw);

  // Coverage: how many of the five tests have measured data. A composite built from
  // fewer than five tests is not directly comparable with a full battery.
  const hasData = (group) => Object.values(group).some((v) => v !== null && v !== undefined);
  const testsCompleted = [gross, transfer, pinch, reaction, rom].filter(hasData).length;
  const coverage = Math.round((testsCompleted / 5) * 100) / 100;

  // ─── Uncapped Kinematic Performance Score ───────────────────────────
  // DEPRECATED: sums quantities with different units and no reference range.
  // Kept so old assessments still compute; not shown in the report.
  let uncapped = 0;
  
  if (raw.gross_avgLatency_ms) {
    uncapped += Math.round((10000 / raw.gross_avgLatency_ms) * 100);
  }
  if (raw.transfer_blocksTransferred != null) {
    uncapped += raw.transfer_blocksTransferred * 150;
    if (raw.transfer_avgPickTime_ms) uncapped += Math.round((10000 / raw.transfer_avgPickTime_ms) * 50);
  }
  if (raw.reaction_avgRT_ms) {
    uncapped += Math.round((10000 / raw.reaction_avgRT_ms) * 100);
  }
  if (raw.rom_maxShoulderAbduction != null) {
    uncapped += Math.round(raw.rom_maxShoulderAbduction + (raw.rom_maxElbowExtension || 0) + (raw.rom_maxVerticalAngle || 0));
  }
  if (raw.pinch_totalScore != null) {
    uncapped += raw.pinch_totalScore * 50;
  }

  return {
    ...raw,
    clinical_overallScore: composite,
    clinical_uncappedScore: uncapped,
    clinical_testsCompleted: testsCompleted,
    clinical_coverage: coverage,
  };
};

// ─── MCID-based Improvement Classifier ───────────────────────────────────────

/**
 * Classify a delta value against MCID thresholds for a given metric.
 * Returns a clinically meaningful label for the magnitude of change.
 *
 * @param {string} metricKey - key from the MCID map
 * @param {number} delta     - change value (positive = improvement for most metrics)
 * @param {boolean} invertDelta - if true, negative delta means improvement (e.g. RT)
 * @returns {object} { classification, label, isSignificant }
 */
const classifyImprovement = (metricKey, delta, invertDelta = false) => {
  const threshold = MCID[metricKey] || 1.0;
  // `status` is the field the report UI reads; `classification` is kept for older clients.
  const out = (status, label, isSignificant) => ({
    status,
    classification: status,
    label,
    isSignificant,
    mcidThreshold: threshold,
  });

  if (delta == null || !Number.isFinite(delta)) {
    return out('no_data', 'No Data', false);
  }

  const effectiveDelta = invertDelta ? -delta : delta;

  if (effectiveDelta >= threshold * 2) return out('meaningful_improvement', 'Meaningful Improvement ↑↑', true);
  if (effectiveDelta >= threshold)     return out('slight_improvement',     'Slight Improvement ↑',      true);
  if (effectiveDelta > -threshold)     return out('maintained',             'Maintained →',               false);
  if (effectiveDelta > -threshold * 2) return out('slight_decline',         'Slight Decline ↓',           false);
  return out('meaningful_decline', 'Meaningful Decline ↓↓', true);
};

module.exports = { computeClinicalMetrics, classifyImprovement, MCID };
