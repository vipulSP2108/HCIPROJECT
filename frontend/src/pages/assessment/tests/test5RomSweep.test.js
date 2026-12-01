// Unit tests for the ROM measurement core and the display mapping. Run with:
//   cd frontend && CI=true npx react-scripts test --watchAll=false src/pages/assessment
import {
  computeRomFrame,
  createRomState,
  updateRomState,
  summarizeRom,
  romPrecheck,
  ROM_SECTORS,
} from "./test5RomSweep";
import { createDisplayMapping, mapPoseToDisplay } from "../utils/displayMapping";

// Build a pose (canvas pixels) with the given landmarks. Visibility 1 unless stated.
const pose = (points) => {
  const pl = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  Object.entries(points).forEach(([i, p]) => {
    pl[Number(i)] = { x: p.x, y: p.y, visibility: p.v ?? 1, normX: p.x / 1000, normY: p.y / 1000 };
  });
  return pl;
};

// Left arm: shoulder 11 at (500,300), hip 23 at (500,600) (trunk points down the image).
const LEFT_SH = { x: 500, y: 300 };
const LEFT_HIP = { x: 500, y: 600 };
// Arm positions, measured from the shoulder. Upper arm 150 px, forearm 150 px, straight when extended.
const armAt = (dirDeg, bend = 0) => {
  const r = (dirDeg * Math.PI) / 180;
  const el = { x: LEFT_SH.x + 150 * Math.cos(r), y: LEFT_SH.y + 150 * Math.sin(r) };
  // forearm continues from the elbow, bent by `bend` degrees
  const r2 = r + (bend * Math.PI) / 180;
  const wr = { x: el.x + 150 * Math.cos(r2), y: el.y + 150 * Math.sin(r2) };
  return { el, wr };
};
const leftPose = (dirDeg, bend = 0) => {
  const { el, wr } = armAt(dirDeg, bend);
  return pose({ 11: LEFT_SH, 23: LEFT_HIP, 13: el, 15: wr });
};

describe("ROM angle definitions", () => {
  test("arm hanging at the side gives abduction 0", () => {
    // Upper arm points down the image (dir 90°): same direction as the trunk.
    const f = computeRomFrame(leftPose(90), "Left");
    expect(f.valid).toBe(true);
    expect(f.abductionDeg).toBeCloseTo(0, 0);
  });

  test("arm out to the side (horizontal) gives abduction 90", () => {
    const f = computeRomFrame(leftPose(0), "Left");
    expect(f.abductionDeg).toBeCloseTo(90, 0);
  });

  test("arm overhead gives abduction 180 and elevation 180", () => {
    const f = computeRomFrame(leftPose(-90), "Left");
    expect(f.abductionDeg).toBeCloseTo(180, 0);
    expect(f.elevationDeg).toBeCloseTo(180, 0);
  });

  test("straight elbow gives 180, bent elbow less", () => {
    expect(computeRomFrame(leftPose(0, 0), "Left").elbowDeg).toBeCloseTo(180, 0);
    expect(computeRomFrame(leftPose(0, 90), "Left").elbowDeg).toBeCloseTo(90, 0);
  });
});

describe("arm lock and tracking guards", () => {
  test("uses only the selected arm's landmarks (no left/right swapping)", () => {
    // Only the RIGHT arm is visible. Asking for the LEFT arm must not borrow the right arm.
    const rightOnly = pose({ 12: { x: 600, y: 300 }, 24: { x: 600, y: 600 }, 14: { x: 700, y: 300 }, 16: { x: 800, y: 300 } });
    expect(computeRomFrame(rightOnly, "Left").reason).toBe("arm_not_visible");
    expect(computeRomFrame(rightOnly, "Right").valid).toBe(true);
  });

  test("a low-visibility wrist is not used", () => {
    const { el, wr } = armAt(0);
    const p = pose({ 11: LEFT_SH, 13: el, 15: { ...wr, v: 0.2 } });
    expect(computeRomFrame(p, "Left").valid).toBe(false);
  });

  test("a one-frame teleport of the wrist is rejected, a small move is not", () => {
    const prev = computeRomFrame(leftPose(0), "Left");
    // a small move (10°) is accepted
    expect(computeRomFrame(leftPose(10), "Left", prev).valid).toBe(true);
    // previous wrist is at (800, 300). Moving it to (800, 500) is a 200 px jump; the arm length is then
    // 150 + 250 = 400 px, so the limit is 35% of 400 = 140 px and this is a tracking error.
    const { el } = armAt(0);
    const jumped = pose({ 11: LEFT_SH, 13: el, 15: { x: 800, y: 500 } });
    expect(computeRomFrame(jumped, "Left", prev).reason).toBe("jump");
  });

  test("no pose gives no_pose, never a default angle", () => {
    const f = computeRomFrame(null, "Left");
    expect(f.valid).toBe(false);
    expect(f.reason).toBe("no_pose");
  });
});

describe("summary and coverage", () => {
  test("nothing measured gives nulls, not zeros", () => {
    const st = createRomState();
    updateRomState(st, computeRomFrame(null, "Left"), 0);
    const s = summarizeRom(st, 90);
    expect(s.maxShoulderAbduction_deg).toBeNull();
    expect(s.sectorCoveragePct).toBeNull();
    expect(s.totalScore).toBeNull();
    expect(s.lowQuality).toBe(true);
  });

  test("coverage counts directions around the real shoulder over the whole test", () => {
    const st = createRomState();
    // Sweep the wrist through 0°, 90°, 180°, 270° (four quadrants, reaching out)
    [0, 90, 180, 270].forEach((d, i) => updateRomState(st, computeRomFrame(leftPose(d), "Left"), i * 0.1));
    const s = summarizeRom(st, 90);
    // 4 directions out of 36 sectors
    expect(s.sectorCoveragePct).toBe(Math.round((4 / ROM_SECTORS) * 100));
  });

  test("low tracking share is flagged", () => {
    const st = createRomState();
    updateRomState(st, computeRomFrame(leftPose(0), "Left"), 0);
    for (let i = 0; i < 9; i++) updateRomState(st, computeRomFrame(null, "Left"), 0.1 * i);
    expect(summarizeRom(st, 90).lowQuality).toBe(true);
  });

  test("maxima are the peak measured values, and the score uses the three maxima", () => {
    const st = createRomState();
    updateRomState(st, computeRomFrame(leftPose(90), "Left"), 0); // hanging
    updateRomState(st, computeRomFrame(leftPose(-90), "Left"), 0.1); // overhead
    const s = summarizeRom(st, 90);
    expect(s.maxShoulderAbduction_deg).toBeCloseTo(180, 0);
    expect(s.totalScore).toBe(9); // 180 ≥ 120, 180 (elbow straight) ≥ 140, 180 ≥ 65 → 3 + 3 + 3
  });
});

describe("display mapping (object-fit: cover + mirrored video)", () => {
  test("mirror only, when the video size is unknown", () => {
    const m = createDisplayMapping({ cssW: 800, cssH: 600, videoW: 0, videoH: 0 });
    expect(m.map(0.25, 0.5)).toEqual({ x: 600, y: 300 });
  });

  test("crops the overflow of a 16:10 video in a 2:1 container, then mirrors", () => {
    // container 1000x500, video 640x480: scale = max(1000/640, 500/480) = 1.5625
    const m = createDisplayMapping({ cssW: 1000, cssH: 500, videoW: 640, videoH: 480 });
    // raw display x = nx * 1000 (no horizontal crop: width fits), y = ny * 750 - 125
    expect(m.dispW).toBeCloseTo(1000);
    expect(m.dispH).toBeCloseTo(750);
    expect(m.offY).toBeCloseTo(125);
    const centre = m.map(0.5, 0.5);
    expect(centre.x).toBeCloseTo(500);
    expect(centre.y).toBeCloseTo(250);
    // a landmark at normalised x=0.25 is mirrored to 1000 - 250 = 750
    expect(m.map(0.25, 0.5).x).toBeCloseTo(750);
  });

  test("mapPoseToDisplay keeps visibility and stores the original normalised values", () => {
    const m = createDisplayMapping({ cssW: 800, cssH: 600, videoW: 800, videoH: 600 });
    const out = mapPoseToDisplay([{ x: 0.5, y: 0.5, visibility: 0.9 }], m);
    expect(out[0].visibility).toBe(0.9);
    expect(out[0].normX).toBe(0.5);
  });
});

describe("precheck", () => {
  // Frame with both shoulders (centred) and, optionally, the selected arm's elbow and wrist.
  const frame = (extra = {}) => {
    const pl = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0, normX: 0 }));
    pl[11] = { x: 400, y: 300, normX: 0.4, visibility: 1 };
    pl[12] = { x: 600, y: 300, normX: 0.6, visibility: 1 };
    Object.entries(extra).forEach(([i, p]) => { pl[Number(i)] = p; });
    return pl;
  };
  test("ok when both shoulders are visible and centred and the arm is visible", () => {
    const pl = frame({
      13: { x: 300, y: 300, normX: 0.3, visibility: 1 },
      15: { x: 200, y: 300, normX: 0.2, visibility: 1 },
    });
    expect(romPrecheck(pl, "Left").ok).toBe(true);
  });
  test("not ok when the wrist is missing", () => {
    expect(romPrecheck(frame(), "Left").ok).toBe(false);
  });
});
