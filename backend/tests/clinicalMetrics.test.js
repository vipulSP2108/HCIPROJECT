// Track B (clinical battery) metric tests. Run with:  node --test backend/tests/
const test = require('node:test');
const assert = require('node:assert/strict');

const { computeClinicalMetrics, classifyImprovement } = require('../src/utils/clinicalMetrics');
const AssessmentSession = require('../src/models/assessmentSession.model');

// A complete, hand-checkable ClinicalTestSession (all five tests present).
const fullSession = () => ({
  test1_grossReach: {
    zones: [
      { zone: 'mouth', success: true, latency_ms: 2000, compensationDetected: false },      // 3
      { zone: 'top_head', success: true, latency_ms: 4000, compensationDetected: false },   // 2 (ARAT: completed, abnormally long)
      { zone: 'behind_head', success: false, partialReach: true },                          // 1
    ],
  },
  test2_objectTransfer: {
    blocksTransferred: 12,
    missCount: 3,
    collisionPenalty: 0.3,
    trials: [
      { success: true, pickTime_ms: 300, dropTime_ms: 280, completionTime_ms: 1200, elbowAngle: 90, shoulderAngle: 40 },
      { success: false },
    ],
  },
  test3_pinch: {
    handOpenSuccess: true,
    pinchAttempts: [
      { finger: 'index',  accuracy: 0.03, dwellActual_ms: 700 },  // 3
      { finger: 'middle', accuracy: 0.07, dwellActual_ms: 500 },  // 2
      { finger: 'ring',   accuracy: 0.12, dwellActual_ms: 100 },  // 1
      { finger: 'pinky',  accuracy: 0.50, dwellActual_ms: 500 },  // 0: dwell without a pinch must not score
    ],
  },
  test4_reactionStrike: {
    trials: [
      { hit: true, reactionTime_ms: 500 },
      { hit: true, reactionTime_ms: 600 },
      { hit: true, reactionTime_ms: 700 },
      { hit: true, reactionTime_ms: 800 },
      ...Array.from({ length: 6 }, () => ({ hit: false })),
    ],
  },
  test5_romSweep: {
    maxShoulderAbduction_deg: 130,  // 3
    maxElbowExtension_deg: 100,     // 2
    maxVerticalAngle_deg: 50,       // 2
  },
});

test('pinch: dwell without a pinch earns no credit', () => {
  const m = computeClinicalMetrics({ test3_pinch: fullSession().test3_pinch });
  assert.equal(m.pinch_pinkyScore, 0);
  assert.equal(m.pinch_totalScore, 9); // open 3 + index 3 + middle 2 + ring 1 + pinky 0
});

test('ROM and gross scores follow the documented rubrics', () => {
  const m = computeClinicalMetrics(fullSession());
  assert.equal(m.gross_totalScore, 6);
  assert.equal(m.rom_totalScore, 7);
  assert.equal(m.transfer_aratProxyScore, 2);
});

test('coverage reports how many of the five tests were actually measured', () => {
  const full = computeClinicalMetrics(fullSession());
  assert.equal(full.clinical_testsCompleted, 5);
  assert.equal(full.clinical_coverage, 1);

  const partial = fullSession();
  delete partial.test4_reactionStrike;
  delete partial.test5_romSweep;
  const m = computeClinicalMetrics(partial);
  assert.equal(m.clinical_testsCompleted, 3);
  assert.equal(m.clinical_coverage, 0.6);
});

test('missing tests produce no scores (not zeros)', () => {
  const m = computeClinicalMetrics({ test5_romSweep: fullSession().test5_romSweep });
  assert.equal(m.gross_totalScore, undefined);
  assert.equal(m.pinch_totalScore, undefined);
  assert.equal(m.rom_totalScore, 7);
});

test('MCID classification exposes status and threshold for the report UI', () => {
  const r = classifyImprovement('gross_totalScore', 2);
  assert.equal(r.status, 'meaningful_improvement');
  assert.equal(r.mcidThreshold, 1);
  assert.equal(classifyImprovement('gross_totalScore', 0).status, 'maintained');
});

test('every computed metric key is stored by the AssessmentSession schema (no silent drops)', () => {
  const computed = Object.keys(computeClinicalMetrics(fullSession()));
  const stored = new Set(Object.keys(AssessmentSession.schema.path('clinicalMetrics').schema.paths));
  const dropped = computed.filter((k) => !stored.has(k));
  assert.deepEqual(dropped, []);
});

test('a skipped test (payload with only nulls) produces no score, not a zero', () => {
  const skipped = {
    test2_objectTransfer: { durationSec: 60, blocksTransferred: null, missCount: null, trials: [] },
    test3_pinch: { handOpenSuccess: null, handOpenSpread: null, pinchAttempts: [] },
    test5_romSweep: { maxShoulderAbduction_deg: null, maxElbowExtension_deg: null, maxVerticalAngle_deg: null },
  };
  const m = computeClinicalMetrics(skipped);
  assert.equal(m.transfer_aratProxyScore, undefined);
  assert.equal(m.pinch_totalScore, undefined);
  assert.equal(m.rom_totalScore, undefined);
  assert.equal(m.clinical_testsCompleted, 0);
  assert.equal(m.clinical_overallScore, null);
});

// ── Reaction: per-trial scoring with the games' time factor (tier + floor) ──────

test('reaction: a miss scores 0, a fast hit scores 10, a slow hit keeps the floor (5)', () => {
  const fast = computeClinicalMetrics({ test4_reactionStrike: { trials: [{ hit: true, reactionTime_ms: 150 }] } });
  assert.equal(fast.reaction_reactionScore, 10); // at or below the best RT: full points
  const slow = computeClinicalMetrics({ test4_reactionStrike: { trials: [{ hit: true, reactionTime_ms: 1500 }] } });
  assert.equal(slow.reaction_reactionScore, 5); // past the worst RT: floor = 50% of 10
  const miss = computeClinicalMetrics({ test4_reactionStrike: { trials: [{ hit: false }] } });
  assert.equal(miss.reaction_reactionScore, 0);
});

test('reaction: the server computes the score and ignores a client-supplied reactionScore', () => {
  const m = computeClinicalMetrics({
    test4_reactionStrike: { reactionScore: 9.9, trials: [{ hit: true, reactionTime_ms: 1200 }, { hit: false }] },
  });
  // trial 1: worst RT → floor 5; trial 2: miss 0 → mean 2.5
  assert.equal(m.reaction_reactionScore, 2.5);
});

test('reaction: hit-rate and time combine as a mean over recorded trials', () => {
  const trials = [
    { hit: true, reactionTime_ms: 200 },  // 10
    { hit: true, reactionTime_ms: 700 },  // z = (1200-700)/1000 = 0.5 → 10 × (0.5 + 0.25) = 7.5
    { hit: false },                       // 0
    { hit: false },                       // 0
  ];
  const m = computeClinicalMetrics({ test4_reactionStrike: { trials } });
  assert.equal(m.reaction_reactionScore, 4.4); // (10 + 7.5) / 4 = 4.375 → rounded to 1 dp
});

// ── ROM: scored from the maxima on the server; partial sweeps reported but not scored ──

test('ROM: total is the sum of the three bands, computed on the server', () => {
  const m = computeClinicalMetrics({
    test5_romSweep: { maxShoulderAbduction_deg: 130, maxElbowExtension_deg: 150, maxVerticalAngle_deg: 70, totalScore: 1 },
  });
  assert.equal(m.rom_totalScore, 9); // client totalScore (1) is ignored
});

test('ROM: a partial sweep (one maximum missing) is reported but not scored', () => {
  const m = computeClinicalMetrics({
    test5_romSweep: { maxShoulderAbduction_deg: 130, maxElbowExtension_deg: 150, maxVerticalAngle_deg: null, sectorCoveragePct: 40 },
  });
  assert.equal(m.rom_totalScore, null);
  assert.equal(m.rom_maxShoulderAbduction, 130);
  assert.equal(m.rom_sectorCoveragePct, 40);
});

test('ROM: tracking quality is carried through as a measurement', () => {
  const m = computeClinicalMetrics({
    test5_romSweep: { maxShoulderAbduction_deg: 90, maxElbowExtension_deg: 90, maxVerticalAngle_deg: 90, validFrameFraction: 0.31, lowQuality: true },
  });
  assert.equal(m.rom_validFrameFraction, 0.31);
  assert.equal(m.rom_lowQuality, 1);
});
