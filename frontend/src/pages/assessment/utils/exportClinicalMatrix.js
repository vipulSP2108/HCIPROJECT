// exportClinicalMatrix.js - Track B (clinical battery) export: JSON and Excel-compatible CSV.
//
// Rules for this file:
//  - Export only values that were measured and stored. Nothing is filled in with a default.
//  - A missing value is `null` in JSON and an empty cell in CSV, never 0 or a typical value.
//  - The overall score is taken from the server (`extraMeta.overallScore`), not recomputed here.

// ─── Helpers ─────────────────────────────────────────────────────────────────

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const pct = (v) => (num(v) == null ? null : Math.round(v * 100));
const arr = (v) => (Array.isArray(v) ? v : []);
const yesNo = (v) => (typeof v === "boolean" ? (v ? "YES" : "NO") : null);

/** Keep an exported value only when it was measured. Used for CSV cells (null -> ""). */
const cell = (v) => (v == null ? "" : v);

// ─── Report builder ──────────────────────────────────────────────────────────

/**
 * Build the export object from a stored clinical session (ClinicalTestSession shape:
 * test1_grossReach … test5_romSweep).
 *
 * @param {Object} results  clinical session data
 * @param {string} activeArm  "Left" | "Right"
 * @param {Object} extraMeta  { assessmentId, phase, overallScore, coverage }
 */
export function buildTrackBMatrixReport(results = {}, activeArm = "Left", extraMeta = {}) {
  const t1 = results.test1_grossReach || null;
  const t2 = results.test2_objectTransfer || null;
  const t3 = results.test3_pinch || null;
  const t4 = results.test4_reactionStrike || null;
  const t5 = results.test5_romSweep || null;

  const zones = arr(t1?.zones);
  const transfers = arr(t2?.trials);
  const pinches = arr(t3?.pinchAttempts);
  const strikes = arr(t4?.trials);
  const fingerScore = (name) => num(pinches.find((a) => a.finger === name)?.score);

  const testsMeasured = [t1, t2, t3, t4, t5].filter(Boolean).length;

  return {
    reportTitle: "LimbPlay Track B Clinical Battery: Kinematics Matrix",
    generatedAt: new Date().toISOString(),
    patientMetadata: {
      assessedArm: activeArm,
      assessmentId: extraMeta.assessmentId || null,
      phase: extraMeta.phase || null,
      overallScore: num(extraMeta.overallScore),   // server-computed, 0–100
      testsMeasured,                                // of 5
      coverage: num(extraMeta.coverage),            // testsMeasured / 5
    },

    // ─── Summary: one row per metric, stored values only ─────────────────
    summary: {
      "Test 1 - Gross Arm Reach (ARAT Gross proxy, max 9)": {
        totalScore: num(t1?.totalScore),
        zonesMouth: zones.find((z) => z.zone === "mouth")?.score ?? null,
        zonesTopHead: zones.find((z) => z.zone === "top_head")?.score ?? null,
        zonesBehindHead: zones.find((z) => z.zone === "behind_head")?.score ?? null,
        avgCompletionTime_ms: num(t1?.avgCompletionTime_ms),
        avgVelocity: num(t1?.avgVelocity),
        peakVelocity: num(t1?.peakVelocity),
        trajectorySmoothness_pct: pct(t1?.trajectorySmoothness),
        totalCorrectiveMovements: num(t1?.totalCorrectiveMovements),
        compensatedZones: zones.length ? zones.filter((z) => z.compensationDetected).length : null,
      },
      "Test 2 - Virtual Object Transfer (Box-and-Block proxy)": {
        blocksTransferred: num(t2?.blocksTransferred),
        missCount: num(t2?.missCount),
        collisionPenalty: num(t2?.collisionPenalty),
        aratProxyScore_0to3: num(t2?.aratProxyScore),
        avgPickTime_ms: num(t2?.avgPickTime_ms),
        avgDropTime_ms: num(t2?.avgDropTime_ms),
        avgCompletionTime_ms: num(t2?.avgCompletionTime_ms),
        avgVelocity: num(t2?.avgVelocity),
        peakVelocity: num(t2?.peakVelocity),
        trajectorySmoothness_pct: pct(t2?.trajectorySmoothness),
        totalCorrectiveMovements: num(t2?.totalCorrectiveMovements),
        elbowAngle_mean_deg: num(t2?.elbowAngle_mean),
        shoulderAngle_mean_deg: num(t2?.shoulderAngle_mean),
      },
      "Test 3 - Finger Spread & Pinch (ARAT Pinch proxy, max 15)": {
        totalScore: num(t3?.totalScore),
        openHandSuccess: yesNo(t3?.handOpenSuccess),
        openHandSpread: num(t3?.handOpenSpread),
        indexScore: fingerScore("index"),
        middleScore: fingerScore("middle"),
        ringScore: fingerScore("ring"),
        pinkyScore: fingerScore("pinky"),
        avgCompletionTime_ms: num(t3?.avgCompletionTime_ms),
        avgVelocity: num(t3?.avgVelocity),
        trajectorySmoothness_pct: pct(t3?.trajectorySmoothness),
        totalCorrectiveMovements: num(t3?.totalCorrectiveMovements),
      },
      "Test 4 - Timed Reaction Strike (WMFT proxy, reaction score 0–10)": {
        reactionScore_0to10: num(t4?.reactionScore),
        trialsRecorded: strikes.length || null,
        hits: strikes.length ? strikes.filter((s) => s.hit).length : null,
        avgReactionTime_ms: num(t4?.avgReactionTime_ms),
        medianRT_ms: num(t4?.medianRT_ms),
        p90RT_ms: num(t4?.p90RT_ms),
        avgCompletionTime_ms: num(t4?.avgCompletionTime_ms),
        avgVelocity: num(t4?.avgVelocity),
        peakVelocity: num(t4?.peakVelocity),
        smoothnessScore_pct: pct(t4?.smoothnessScore),
        movementJerk: num(t4?.movementJerk),
        totalCorrectiveMovements: num(t4?.totalCorrectiveMovements),
      },
      "Test 5 - ROM Sweep (Fugl-Meyer proximal proxy, max 9)": {
        totalScore: num(t5?.totalScore),
        maxShoulderAbduction_deg: num(t5?.maxShoulderAbduction_deg),
        maxElbowExtension_deg: num(t5?.maxElbowExtension_deg),
        maxVerticalAngle_deg: num(t5?.maxVerticalAngle_deg),
        circleCoveragePct: num(t5?.circleCoveragePct),
        cumulativeDegreesSwept: num(t5?.cumulativeDegreesSwept),
        lapsCompleted: num(t5?.lapsCompleted),
        pathSimilarityPct: num(t5?.pathSimilarityPct),
        avgAngularSpeed_deg_s: num(t5?.avgAngularSpeed_deg_s),
        peakVelocity: num(t5?.peakVelocity),
        trajectoryJerk: num(t5?.trajectoryJerk),
        trajectorySmoothness_pct: pct(t5?.trajectorySmoothness),
        correctiveMovements: num(t5?.correctiveMovements),
        sweepDuration_ms: num(t5?.sweepDuration_ms),
      },
    },

    // ─── Per-trial records as stored ─────────────────────────────────────
    trials: {
      test1_grossReach_zones: zones,
      test2_objectTransfer_trials: transfers,
      test3_pinch_attempts: pinches,
      test4_reactionStrike_trials: strikes,
    },

    metricDefinitionsGlossary: {
      "Completion time": "Time from movement onset to target arrival or grasp completion (ms).",
      "Reaction time": "Time from target appearance to the first strike contact (ms).",
      "Trajectory smoothness": "0 to 1. Higher means a straighter, more coordinated path with a smooth velocity profile.",
      "Velocity (avg and peak)": "Hand speed in normalized workspace units per second.",
      "Corrective movements": "Velocity submovements and hesitations counted during the movement.",
      "Coverage": "Number of the five battery tests with measured data. Scores are not comparable across different coverage.",
    },
  };
}

// ─── Downloads ───────────────────────────────────────────────────────────────

function downloadFile(content, filename, mimeType = "application/json") {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Download the full JSON export. */
export function downloadTrackBMatrixJSON(results, activeArm = "Left", extraMeta = {}) {
  const report = buildTrackBMatrixReport(results, activeArm, extraMeta);
  const dateStr = new Date().toISOString().slice(0, 10);
  downloadFile(JSON.stringify(report, null, 2), `TrackB_Clinical_${activeArm}_${dateStr}.json`, "application/json");
}

/** Download an Excel-compatible CSV: summary table, then per-trial sections. */
export function downloadTrackBMatrixCSV(results, activeArm = "Left", extraMeta = {}) {
  const report = buildTrackBMatrixReport(results, activeArm, extraMeta);
  const rows = [];

  rows.push(["LimbPlay Track B Clinical Battery Report"]);
  rows.push(["Generated At", report.generatedAt]);
  rows.push(["Assessed Arm", activeArm]);
  rows.push(["Assessment ID", cell(report.patientMetadata.assessmentId)]);
  rows.push(["Overall Score (0-100, server)", cell(report.patientMetadata.overallScore)]);
  rows.push(["Tests Measured", `${report.patientMetadata.testsMeasured} of 5`]);
  rows.push(["Empty cells mean the value was not measured."]);
  rows.push([]);

  rows.push(["--- SUMMARY ---"]);
  rows.push(["Test", "Metric", "Value"]);
  Object.entries(report.summary).forEach(([testName, metrics]) => {
    Object.entries(metrics).forEach(([key, value]) => rows.push([testName, key, cell(value)]));
  });
  rows.push([]);

  rows.push(["--- TEST 1: GROSS ARM REACH (PER ZONE) ---"]);
  rows.push(["Zone", "Success", "Latency (ms)", "Completion (ms)", "Avg Velocity", "Peak Velocity", "Smoothness", "Corrective", "Compensation", "Score"]);
  report.trials.test1_grossReach_zones.forEach((z) => rows.push([
    z.zone, yesNo(z.success), cell(z.latency_ms), cell(z.completionTime_ms), cell(z.avgVelocity),
    cell(z.peakVelocity), cell(z.trajectorySmoothness), cell(z.correctiveMovements), yesNo(z.compensationDetected), cell(z.score),
  ]));
  rows.push([]);

  rows.push(["--- TEST 2: OBJECT TRANSFER (PER TRIAL) ---"]);
  rows.push(["Trial", "Success", "Pick (ms)", "Drop (ms)", "Completion (ms)", "Avg Velocity", "Peak Velocity", "Smoothness", "Corrective", "Elbow (deg)", "Shoulder (deg)"]);
  report.trials.test2_objectTransfer_trials.forEach((t, i) => rows.push([
    i + 1, yesNo(t.success), cell(t.pickTime_ms), cell(t.dropTime_ms), cell(t.completionTime_ms),
    cell(t.avgVelocity), cell(t.peakVelocity), cell(t.trajectorySmoothness), cell(t.correctiveMovements),
    cell(t.elbowAngle), cell(t.shoulderAngle),
  ]));
  rows.push([]);

  rows.push(["--- TEST 3: FINGER PINCH (PER POSE) ---"]);
  rows.push(["Pose", "Success", "Accuracy", "Dwell (ms)", "Completion (ms)", "Avg Velocity", "Peak Velocity", "Smoothness", "Corrective", "Score"]);
  report.trials.test3_pinch_attempts.forEach((a) => rows.push([
    a.finger, yesNo(a.success), cell(a.accuracy), cell(a.dwellActual_ms), cell(a.completionTime_ms),
    cell(a.avgVelocity), cell(a.peakVelocity), cell(a.trajectorySmoothness), cell(a.correctiveMovements), cell(a.score),
  ]));
  rows.push([]);

  rows.push(["--- TEST 4: REACTION STRIKE (PER TARGET) ---"]);
  rows.push(["Target", "Hit", "Reaction (ms)", "Completion (ms)", "Avg Velocity", "Peak Velocity", "Smoothness", "Corrective", "Jerk"]);
  report.trials.test4_reactionStrike_trials.forEach((t, i) => rows.push([
    i + 1, yesNo(t.hit), cell(t.reactionTime_ms), cell(t.completionTime_ms), cell(t.avgVelocity),
    cell(t.peakVelocity), cell(t.trajectorySmoothness), cell(t.correctiveMovements), cell(t.trajectoryJerk),
  ]));

  const csvContent = rows
    .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\r\n");

  const dateStr = new Date().toISOString().slice(0, 10);
  downloadFile(csvContent, `TrackB_Clinical_${activeArm}_${dateStr}.csv`, "text/csv;charset=utf-8;");
}
