// test5RomSweep.js - Test 5: Active range of motion (ROM) of the selected arm.
//
// Rebuilt. The previous version measured against a forced pivot point and fixed screen radii, and it
// substituted default and synthetic angles when no pose was detected. Those values were not
// measurements. This version:
//   - uses the selected arm's own landmarks (no left/right swapping) and the real shoulder as the pivot;
//   - computes angles from the geometry of those landmarks (see definitions below);
//   - measures direction coverage around the real shoulder over the whole test, not per phase;
//   - reports `null` for anything not measured, and flags low tracking quality.
//
// All points passed in are canvas pixels (see utils/displayMapping.js), so the overlay matches the
// mirrored video the user sees.

import {
  CLINICAL_ROM_SHOULDER_FULL, CLINICAL_ROM_SHOULDER_HALF, CLINICAL_ROM_SHOULDER_LOW,
  CLINICAL_ROM_ELBOW_FULL, CLINICAL_ROM_ELBOW_HALF, CLINICAL_ROM_ELBOW_LOW,
  CLINICAL_ROM_VERTICAL_FULL, CLINICAL_ROM_VERTICAL_HALF, CLINICAL_ROM_VERTICAL_LOW,
} from "../../../constants";

// ── Definitions ──────────────────────────────────────────────────────────────
// MediaPipe Pose landmark indices are anatomical: 11/13/15 = person's LEFT shoulder/elbow/wrist,
// 12/14/16 = RIGHT. The selected arm always uses its own indices. Nothing is swapped by screen position.
export const ROM_LANDMARKS = {
  Left:  { sh: 11, el: 13, wr: 15, otherSh: 12, hip: 23 },
  Right: { sh: 12, el: 14, wr: 16, otherSh: 11, hip: 24 },
};

export const ROM_VIS_MIN = 0.5;            // landmark visibility required for a frame to count
export const ROM_REACH_COVER_MIN = 0.6;    // wrist distance / arm length needed to count a direction as covered
export const ROM_SECTORS = 36;             // 10° sectors around the shoulder
export const ROM_JUMP_FRACTION = 0.35;     // wrist move > 35% of arm length in one frame = tracking error
export const ROM_MIN_VALID_FRACTION = 0.5; // below this share of valid frames the result is flagged lowQuality
const SPEED_MIN_DEG_S = 5;                 // below this the arm is considered still

const deg = (rad) => (rad * 180) / Math.PI;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v, d = 0) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

/** Angle in degrees (0–180) between two vectors. */
function angleBetween(v1, v2) {
  const m1 = Math.hypot(v1.x, v1.y);
  const m2 = Math.hypot(v2.x, v2.y);
  if (!m1 || !m2) return null;
  const cos = clamp((v1.x * v2.x + v1.y * v2.y) / (m1 * m2), -1, 1);
  return deg(Math.acos(cos));
}

const visible = (p) => (p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.visibility ?? 0) >= ROM_VIS_MIN ? p : null);

/**
 * Measure one frame. Expects canvas-pixel landmarks (mapPoseToDisplay output).
 *
 * Definitions (2D, from the image):
 *  - abductionDeg : angle between the upper arm (shoulder→elbow) and the trunk-down vector (shoulder→hip).
 *                   0 = arm hangs at the side, 90 = horizontal out to the side, 180 = overhead.
 *  - elevationDeg : angle between the upper arm and the image vertical (down).
 *                   Same scale as abduction when the trunk is upright; differs when the trunk leans.
 *  - elbowDeg     : interior elbow angle (shoulder–elbow–wrist). 180 = fully straight.
 *  - reachRatio   : shoulder→wrist distance divided by full arm length (upper arm + forearm).
 *  - directionDeg : direction of shoulder→wrist, 0–360, measured around the real shoulder.
 */
export function computeRomFrame(pl, arm = "Left", prev = null) {
  const key = String(arm).toLowerCase() === "right" ? "Right" : "Left";
  if (!pl) return { valid: false, reason: "no_pose", arm: key };

  const L = ROM_LANDMARKS[key];
  const sh = visible(pl[L.sh]);
  const el = visible(pl[L.el]);
  const wr = visible(pl[L.wr]);
  if (!sh || !el || !wr) return { valid: false, reason: "arm_not_visible", arm: key };

  const upperLen = dist(sh, el);
  const foreLen = dist(el, wr);
  if (upperLen < 1 || foreLen < 1) return { valid: false, reason: "degenerate", arm: key };
  const armLen = upperLen + foreLen;

  if (prev && prev.wrist && dist(prev.wrist, wr) > ROM_JUMP_FRACTION * armLen) {
    return { valid: false, reason: "jump", arm: key };
  }

  const hip = visible(pl[L.hip]);
  const upper = { x: el.x - sh.x, y: el.y - sh.y };
  const down = hip ? { x: hip.x - sh.x, y: hip.y - sh.y } : { x: 0, y: 1 };
  const abductionDeg = angleBetween(upper, down);
  const elevationDeg = angleBetween(upper, { x: 0, y: 1 });
  const elbowDeg = angleBetween({ x: sh.x - el.x, y: sh.y - el.y }, { x: wr.x - el.x, y: wr.y - el.y });
  const wristVec = { x: wr.x - sh.x, y: wr.y - sh.y };
  const reachRatio = Math.hypot(wristVec.x, wristVec.y) / armLen;
  const directionDeg = (deg(Math.atan2(wristVec.y, wristVec.x)) + 360) % 360;

  return {
    valid: true,
    arm: key,
    shoulder: { x: sh.x, y: sh.y },
    elbow: { x: el.x, y: el.y },
    wrist: { x: wr.x, y: wr.y },
    armLen,
    abductionDeg,
    elevationDeg,
    elbowDeg,
    reachRatio,
    directionDeg,
    trunkRef: hip ? "hip" : "image_vertical",
  };
}

// ── Accumulated state over the whole test ────────────────────────────────────

export function createRomState() {
  return {
    totalFrames: 0,
    validFrames: 0,
    reasons: {},
    maxAbduction: null,
    maxElevation: null,
    maxElbow: null,
    maxReach: null,
    sectors: new Set(),
    armLenSum: 0,
    armLenN: 0,
    speeds: [],
    speedDips: 0,
    prevDir: null,
    prevReach: null,
    prevT: null,
    lastShoulder: null,
    lastFrame: null,
  };
}

/** Fold one frame (from computeRomFrame) into the state. `tSec` is monotonic seconds. */
export function updateRomState(state, frame, tSec) {
  state.totalFrames += 1;
  if (!frame.valid) {
    state.reasons[frame.reason] = (state.reasons[frame.reason] || 0) + 1;
    state.prevDir = null;
    state.prevT = null;
    state.prevReach = null;
    return state;
  }

  state.validFrames += 1;
  state.lastFrame = frame;
  state.lastShoulder = frame.shoulder;
  state.armLenSum += frame.armLen;
  state.armLenN += 1;

  state.maxAbduction = Math.max(state.maxAbduction ?? -Infinity, frame.abductionDeg ?? -Infinity);
  state.maxElevation = Math.max(state.maxElevation ?? -Infinity, frame.elevationDeg ?? -Infinity);
  state.maxElbow = Math.max(state.maxElbow ?? -Infinity, frame.elbowDeg ?? -Infinity);
  state.maxReach = Math.max(state.maxReach ?? -Infinity, frame.reachRatio);

  if (frame.reachRatio >= ROM_REACH_COVER_MIN) {
    state.sectors.add(Math.floor(frame.directionDeg / (360 / ROM_SECTORS)) % ROM_SECTORS);
  }

  // Angular speed of the wrist around the shoulder (only while the arm is reaching out).
  if (state.prevDir !== null && state.prevT !== null && tSec > state.prevT && frame.reachRatio >= ROM_REACH_COVER_MIN) {
    let d = frame.directionDeg - state.prevDir;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    const speed = Math.abs(d) / (tSec - state.prevT);
    if (Math.abs(d) < 60) {
      state.speeds.push(speed);
      if (state.speeds.length > 2000) state.speeds.shift();
    }
  }
  state.prevDir = frame.directionDeg;
  state.prevT = tSec;
  return state;
}

// ── Scoring (ARAT / Fugl-Meyer style 0–3 per joint, max 9) ───────────────────

const scoreBand = (v, full, half, low) => {
  if (v == null) return null;
  if (v >= full) return 3;
  if (v >= half) return 2;
  if (v >= low) return 1;
  return 0;
};

/**
 * Summarise the test. Returns null for every value that was not measured.
 * @param {Object} state   from createRomState + updateRomState
 * @param {number} durationSec  length of the test window
 */
export function summarizeRom(state, durationSec = 0) {
  const validFraction = state.totalFrames ? state.validFrames / state.totalFrames : 0;
  const lowQuality = validFraction < ROM_MIN_VALID_FRACTION;

  if (!state.validFrames) {
    return {
      maxShoulderAbduction_deg: null,
      maxElbowExtension_deg: null,
      maxVerticalAngle_deg: null,
      sectorCoveragePct: null,
      maxReachRatio: null,
      validFrameFraction: round(validFraction, 3),
      lowQuality: true,
      avgAngularSpeed_deg_s: null,
      peakAngularSpeed_deg_s: null,
      trajectorySmoothness: null,
      speedDips: null,
      sweepDuration_ms: Math.round(durationSec * 1000),
      totalScore: null,
      scoreBreakdown: null,
      reasonCounts: state.reasons,
    };
  }

  const moving = state.speeds.filter((s) => s >= SPEED_MIN_DEG_S);
  const mean = moving.length ? moving.reduce((a, b) => a + b, 0) / moving.length : null;
  const peak = moving.length ? Math.max(...moving) : null;
  let smoothness = null;
  if (mean && moving.length >= 8) {
    const variance = moving.reduce((a, b) => a + (b - mean) ** 2, 0) / moving.length;
    const cv = Math.sqrt(variance) / mean;
    smoothness = round(clamp(1 / (1 + cv), 0, 1), 2);
  }

  const maxAbd = round(state.maxAbduction);
  const maxElb = round(state.maxElbow);
  const maxElev = round(state.maxElevation);
  const s1 = scoreBand(maxAbd, CLINICAL_ROM_SHOULDER_FULL, CLINICAL_ROM_SHOULDER_HALF, CLINICAL_ROM_SHOULDER_LOW);
  const s2 = scoreBand(maxElb, CLINICAL_ROM_ELBOW_FULL, CLINICAL_ROM_ELBOW_HALF, CLINICAL_ROM_ELBOW_LOW);
  const s3 = scoreBand(maxElev, CLINICAL_ROM_VERTICAL_FULL, CLINICAL_ROM_VERTICAL_HALF, CLINICAL_ROM_VERTICAL_LOW);

  let dips = 0;
  for (let i = 1; i < moving.length; i++) if (moving[i] < moving[i - 1] * 0.6) dips += 1;

  return {
    maxShoulderAbduction_deg: maxAbd,
    maxElbowExtension_deg: maxElb,
    maxVerticalAngle_deg: maxElev,
    sectorCoveragePct: Math.round((state.sectors.size / ROM_SECTORS) * 100),
    maxReachRatio: round(state.maxReach, 2),
    validFrameFraction: round(validFraction, 3),
    lowQuality,
    avgAngularSpeed_deg_s: round(mean),
    peakAngularSpeed_deg_s: round(peak),
    trajectorySmoothness: smoothness,
    speedDips: moving.length ? dips : null,
    sweepDuration_ms: Math.round(durationSec * 1000),
    totalScore: s1 + s2 + s3,
    scoreBreakdown: { shoulder: s1, elbow: s2, vertical: s3 },
    reasonCounts: state.reasons,
  };
}

// ── Pre-test framing (shared rules with the runner's posture check) ─────────

/**
 * Framing check on the selected arm before the test starts. Uses the same bounds as the
 * runner's ROM framing HUD. Positions are canvas pixels; `norm` fields are the raw 0–1 values.
 */
export function romPrecheck(pl, arm = "Left") {
  if (!pl) return { ok: false, message: "Waiting for camera…" };
  const key = String(arm).toLowerCase() === "right" ? "Right" : "Left";
  const L = ROM_LANDMARKS[key];
  const sh = visible(pl[L.sh]);
  const el = visible(pl[L.el]);
  const wr = visible(pl[L.wr]);
  const lSh = visible(pl[11]);
  const rSh = visible(pl[12]);

  if (!lSh || !rSh) return { ok: false, message: "Both shoulders must be visible" };
  const shDist = Math.abs((lSh.normX ?? 0) - (rSh.normX ?? 0));
  const midX = ((lSh.normX ?? 0) + (rSh.normX ?? 0)) / 2;

  if (shDist > 0.26) return { ok: false, message: "Too close to camera. Step back 2–3 m" };
  if (shDist < 0.08) return { ok: false, message: "Too far. Step slightly closer" };
  if (midX < 0.36 || midX > 0.64) return { ok: false, message: "Centre yourself in front of the camera" };
  if (!sh || !el || !wr) return { ok: false, message: `Raise your ${key.toLowerCase()} arm into view` };
  return { ok: true, message: "Ready. Hold still" };
}

// ── Drawing ──────────────────────────────────────────────────────────────────

/**
 * Draw the sweep. `frame` is the current computeRomFrame result, `state` the running state.
 * Everything is drawn around the real shoulder, in canvas pixels.
 */
export function drawTest5ROM(ctx, w, h, frame, state, color = "#38bdf8") {
  ctx.save();

  const pivot = frame?.valid ? frame.shoulder : state.lastShoulder;
  const refLen = state.armLenN ? state.armLenSum / state.armLenN : frame?.armLen ?? null;

  if (pivot && refLen) {
    const R = refLen;
    const step = (2 * Math.PI) / ROM_SECTORS;
    for (let i = 0; i < ROM_SECTORS; i++) {
      const a0 = i * step;
      const a1 = a0 + step;
      const visited = state.sectors.has(i);
      ctx.beginPath();
      ctx.moveTo(pivot.x, pivot.y);
      ctx.arc(pivot.x, pivot.y, R, a0, a1);
      ctx.closePath();
      ctx.fillStyle = visited ? `${color}55` : "rgba(148,163,184,0.06)";
      ctx.fill();
    }

    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(pivot.x, pivot.y, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (frame?.valid) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(frame.shoulder.x, frame.shoulder.y);
    ctx.lineTo(frame.elbow.x, frame.elbow.y);
    ctx.lineTo(frame.wrist.x, frame.wrist.y);
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(frame.wrist.x, frame.wrist.y, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  if (pivot) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(pivot.x, pivot.y, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Readout (bottom-left)
  const lines = [];
  if (frame?.valid) {
    lines.push(`Abduction ${Math.round(frame.abductionDeg)}°   Elevation ${Math.round(frame.elevationDeg)}°   Elbow ${Math.round(frame.elbowDeg)}°`);
  } else {
    lines.push(frame?.reason === "no_pose" ? "Waiting for pose…" : "Keep your arm in view");
  }
  const cov = Math.round((state.sectors.size / ROM_SECTORS) * 100);
  const q = state.totalFrames ? Math.round((state.validFrames / state.totalFrames) * 100) : 0;
  lines.push(`Direction coverage ${cov}%   Tracking ${q}%`);

  ctx.font = "600 14px Inter, system-ui, sans-serif";
  ctx.fillStyle = "rgba(8, 12, 24, 0.7)";
  const boxW = Math.min(w - 24, 560);
  ctx.fillRect(12, h - 64, boxW, 52);
  ctx.fillStyle = "#f8fafc";
  lines.forEach((t, i) => ctx.fillText(t, 22, h - 40 + i * 20));

  ctx.restore();
}

/** Pre-test framing overlay. No forced target: the test uses the live shoulder. */
export function drawRomPrecheckFramingHUD(ctx, w, h, precheck, holdProgress = 0, color = "#38bdf8") {
  ctx.save();
  const boxW = w * 0.84;
  const boxH = h * 0.86;
  const boxX = (w - boxW) / 2;
  const boxY = (h - boxH) / 2;

  ctx.strokeStyle = precheck?.ok ? "#10b981" : "#f59e0b";
  ctx.lineWidth = 2.5;
  ctx.setLineDash([10, 8]);
  ctx.strokeRect(boxX, boxY, boxW, boxH);
  ctx.setLineDash([]);

  ctx.font = "700 16px Inter, system-ui, sans-serif";
  ctx.fillStyle = precheck?.ok ? "#10b981" : "#fbbf24";
  ctx.textAlign = "center";
  ctx.fillText(precheck?.message || "Waiting for camera…", w / 2, boxY + 26);

  if (precheck?.ok && holdProgress > 0) {
    const r = 26;
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(holdProgress, 0, 1));
    ctx.stroke();
  }
  ctx.restore();
}
