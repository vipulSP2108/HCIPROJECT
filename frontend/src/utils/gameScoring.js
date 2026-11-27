// ==================== MAIN GAME SCORING (pure functions, no React) ====================
// Reference + rationale: analytics/games/SCORING_PARADIGM.md
//
// Every trial / attempt is scored on a 0–100 scale.
//   Arm Orchard (Fruit Basket): one trial = one fruit (pick -> carry -> place).
//   Shape Tracer (Board Drawing): one attempt = one shape traced from start point A to end point B.
//
// Design rules (both games):
//   1. Tiers come first: a placed/completed attempt always outranks any unplaced/incomplete one.
//   2. Quality (accuracy) and speed multiply inside the tier, each with a floor, so
//      a slow but correct result is never ranked below a fast failure.
//   3. Every factor is monotone: more accuracy and less time never lower the score.

// ---------- Tunable parameters (single place to change scoring) ----------
export const ARM_ORCHARD_SCORING = {
  // Placed tier: 40 base points for the placement, up to +60 from accuracy and speed.
  PLACED_BASE: 40,
  PLACED_RANGE: 60,
  // Placement precision can cost at most (1 - floor) of the 60 range.
  ACCURACY_FLOOR: 0.6,
  // Unplaced-but-picked tier: 10 base for picking, up to +20 for how close the carried hand got
  // to the basket buffer. Always below the lowest placed score (40 + 60*0.6*0.5 = 58).
  PICK_BASE: 10,
  PICK_RANGE: 20,
  // Outer buffer radius = BUFFER_MULTIPLIER x core (placement) radius.
  BUFFER_MULTIPLIER: 2,
  // Speed: z = 1 at 0 s, z = 0 at the trial budget (10 s). Time factor = floor + (1-floor) * z.
  TIME_FLOOR: 0.5,
};

export const SHAPE_TRACER_SCORING = {
  // Reference drawing speed in normalized board units per second.
  // Calibrated from completed attempts in example/1/games/boarddrawingtries.json
  // (median perimeter / duration per shape type: 0.085 - 0.143, overall median ~0.12).
  REF_SPEED: 0.12,
  // Time-to-zero multiplier: z = 1 at t_ref, z = 0 at CAP x t_ref.
  TIME_CAP_MULTIPLIER: 3,
  // Incomplete attempts: 0 - 40 points, = 40 x completion x zone quality.
  PARTIAL_BAND: 40,
  // Completed attempts: 40 + up to 60, from zone quality (accuracy) and time.
  COMPLETE_RANGE: 60,
  ACCURACY_FLOOR: 0.2,
  TIME_FLOOR: 0.5,
};

// Zone weights already used by the Shape Tracer (safe / warning / danger).
export const ZONE_WEIGHTS = { safe: 1.0, warning: 0.5, danger: 0.1 };

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

// ---------- Arm Orchard ----------
/**
 * Score one Arm Orchard trial.
 * @param {object} p
 * @param {boolean} p.placed           fruit was dwelled in the basket core (success)
 * @param {boolean} p.picked           fruit was grasped at least once during the trial
 * @param {number}  p.dropDist         hand-to-basket distance (normalized) at placement (placed only)
 * @param {number}  p.closestDist      closest carried-hand distance to basket during trial (normalized)
 * @param {number}  p.elapsedSec       total time from fruit spawn to end of trial (seconds)
 * @param {number}  p.budgetSec        trial time budget (seconds), normally 10
 * @param {number}  p.coreRadius       placement radius (normalized), = DROP_DISTANCE
 */
export function scoreArmOrchardTrial({
  placed,
  picked,
  dropDist = 0,
  closestDist = Infinity,
  elapsedSec,
  budgetSec,
  coreRadius,
}) {
  const C = ARM_ORCHARD_SCORING;
  const budget = Math.max(0.001, budgetSec);
  const z = clamp(1 - elapsedSec / budget);
  const timeFactor = C.TIME_FLOOR + (1 - C.TIME_FLOOR) * z;

  if (placed) {
    const accuracy = clamp(1 - dropDist / coreRadius);
    const accuracyFactor = C.ACCURACY_FLOOR + (1 - C.ACCURACY_FLOOR) * accuracy;
    const points = (C.PLACED_BASE + C.PLACED_RANGE * accuracyFactor * timeFactor);
    return { points: round2(points), tier: "placed", accuracy: round3(accuracy), proximity: 1, timeFactor: round3(timeFactor), accuracyFactor: round3(accuracyFactor) };
  }

  if (!picked) {
    return { points: 0, tier: "not_picked", accuracy: 0, proximity: 0, timeFactor: round3(timeFactor), accuracyFactor: 0 };
  }

  // Picked but not placed: proximity 1 when the hand got inside the core, 0 at the outer buffer edge.
  const outer = coreRadius * C.BUFFER_MULTIPLIER;
  const proximity = clamp((outer - closestDist) / (outer - coreRadius));
  const points = (C.PICK_BASE + C.PICK_RANGE * proximity) * timeFactor;
  return {
    points: round2(points),
    tier: proximity >= 0.5 ? "picked_close" : "picked_far",
    accuracy: round3(proximity),
    proximity: round3(proximity),
    timeFactor: round3(timeFactor),
    accuracyFactor: round3(proximity),
  };
}

// ---------- Shape Tracer ----------
/**
 * Zone quality over a drawn path: safe=1.0, warning=0.5, danger=0.1 (mean over points), 0..1.
 * Points must carry a `zone` field.
 */
export function zoneQuality(path) {
  if (!path || path.length === 0) return 0;
  let total = 0;
  for (const p of path) total += ZONE_WEIGHTS[p.zone] ?? ZONE_WEIGHTS.danger;
  return total / path.length;
}

/** Share of drawn points in each zone (0..1 each). */
export function zoneFractions(path) {
  const n = path?.length || 0;
  const out = { safe: 0, warning: 0, danger: 0 };
  if (!n) return out;
  for (const p of path) {
    const k = p.zone in out ? p.zone : "danger";
    out[k] += 1;
  }
  return { safe: round3(out.safe / n), warning: round3(out.warning / n), danger: round3(out.danger / n) };
}

/** Closed-polygon perimeter of a shape's target points (normalized units). */
export function shapePerimeter(points) {
  if (!points || points.length < 2) return 0;
  let L = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    L += Math.hypot(a.x - b.x, a.y - b.y);
  }
  return L;
}

/**
 * Score one Shape Tracer attempt.
 * @param {object} p
 * @param {number} p.completion       fraction of ordered waypoints reached (hits / total), 0..1
 * @param {number} p.quality          zone quality of the drawn path, 0..1 (see zoneQuality)
 * @param {number} p.durationSec      time from first touch at start point to attempt end (seconds)
 * @param {number} p.perimeter       target perimeter (normalized units), see shapePerimeter
 */
export function scoreShapeTracerAttempt({ completion, quality, durationSec, perimeter }) {
  const C = SHAPE_TRACER_SCORING;
  const q = clamp(quality);

  if (completion < 1) {
    const points = C.PARTIAL_BAND * clamp(completion) * q;
    return { points: round2(points), band: completion > 0 ? "partial" : "none", accuracy: round3(q), timeFactor: null, refDurationSec: null };
  }

  const refDurationSec = perimeter > 0 ? perimeter / C.REF_SPEED : durationSec;
  const tMax = C.TIME_CAP_MULTIPLIER * refDurationSec;
  const span = Math.max(1e-6, tMax - refDurationSec);
  const z = clamp((tMax - durationSec) / span);
  const timeFactor = C.TIME_FLOOR + (1 - C.TIME_FLOOR) * z;
  const accuracyFactor = C.ACCURACY_FLOOR + (1 - C.ACCURACY_FLOOR) * q;
  const points = C.PARTIAL_BAND + C.COMPLETE_RANGE * accuracyFactor * timeFactor;
  return {
    points: round2(points),
    band: "complete",
    accuracy: round3(q),
    accuracyFactor: round3(accuracyFactor),
    timeFactor: round3(timeFactor),
    refDurationSec: round2(refDurationSec),
  };
}

const round2 = (v) => Math.round(v * 100) / 100;
const round3 = (v) => Math.round(v * 1000) / 1000;
