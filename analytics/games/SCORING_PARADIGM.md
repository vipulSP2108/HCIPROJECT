# Scoring Paradigm — Arm Orchard and Shape Tracer

Status: implemented in `frontend/src/utils/gameScoring.js`, wired into `FruitBasketGame.js` and
`BoardDrawingGame.js`, persisted by the backend models and controllers listed in section 5.
Games covered: the two games whose scores change. Piano Therapy is not changed here (see [MAIN_GAMES.md](MAIN_GAMES.md)).

---

## 1. Principles

These rules came from the requirements and the existing code. Every formula below follows them.

1. **Tiers before quality.** A completed / placed attempt always outranks any incomplete / unplaced one.
   A clinician reads "did the patient finish the task" first and "how well" second.
2. **Quality and speed multiply inside a tier.** Accuracy factor `A` and time factor `T` multiply the tier score.
   Each has a **floor**, so a slow but correct result is never ranked below a fast failure. Without
   the floor, time = 0 would wipe out a completed placement.
3. **Monotone.** More accuracy or less time never gives a lower score.
4. **Partial progress is credited.** Picking, approaching, or half-tracing earns points, but always below
   the lowest completed score. Doing nothing scores 0.
5. **Log the parts, not just the total.** Each trial stores tier, accuracy factor, time factor, distances, and
   durations. The total can then be recomputed when the constants change.

Scale: every trial or attempt scores **0–100**. The session score is the **sum** of trial scores, as in
the old points system (1 placement = 1 point, now up to 100 per placement). Averages can be computed in
analysis.

---

## 2. Arm Orchard (Fruit Basket) — one trial = one fruit

### 2.1 What is measured per trial

| Quantity | Symbol | Definition | Unit |
|---|---|---|---|
| Placed | `placed` | Hand stayed within the core radius for the dwell time (250 ms) | bool |
| Picked | `picked` | Fruit was grasped at least once in the trial | bool |
| Placement distance | `d` | Hand-to-basket-centre distance at the moment of placement | normalized (screen-relative) |
| Closest approach | `d_min` | Smallest carried-hand distance to the basket centre during the trial | normalized |
| Total time | `t` | Time from first spawn of this fruit to the end of the trial. **Not reset** on drop-misses | seconds |
| Budget | `B` | Trial time budget (`trialTimeoutMs`) | 10 s |
| Core radius | `R` | Placement radius (`FRUIT_BASKET_DROP_DISTANCE`) | 0.06 |
| Buffer radius | `R2` | `2 x R` (dashed ring drawn on screen) | 0.12 |

### 2.2 Tiers

| Tier (`placementTier`) | Condition | Points |
|---|---|---|
| `placed` | Fruit placed in the core | `40 + 60 x A x T` (range 58 – 100) |
| `picked_close` | Picked, not placed, `d_min` inside the buffer, proximity `>= 0.5` | `(10 + 20 x p) x T` (range 5 – 30) |
| `picked_far` | Picked, not placed, `d_min` in the outer part of the buffer or outside it | `(10 + 20 x p) x T` (range 5 – 30) |
| `not_picked` | Never grasped | `0` |

Where:

- **Accuracy `A`** for placed trials: `A = 0.6 + 0.4 x a`, with `a = clamp(1 - d / R, 0, 1)`
  (1 at the basket centre, 0 at the core edge). Floor `0.6`.
- **Proximity `p`** for picked-not-placed trials: `p = clamp((R2 - d_min) / (R2 - R), 0, 1)`
  (1 inside the core, 0 at the outer buffer edge).
- **Time factor `T`**: `T = 0.5 + 0.5 x z`, where `z = clamp(1 - t / B, 0, 1)` (z = 1 at 0 s, z = 0 at 10 s).
  Floor `0.5`. This is the `X(z)` from the requirements, with the floor described in section 1.

**Ordering guarantee.** The lowest placed score (58.0) is above the highest unplaced score (30). Among
unplaced trials, close beats far, and far beats not-picked (0). Speed moves the score inside each tier,
never across tiers.

### 2.3 Worked examples (budget 10 s, R = 0.06; computed with `scoreArmOrchardTrial`)

| Case | Points | Tier |
|---|---|---|
| Placed at the centre in 0 s | 100.0 | placed |
| Placed at the core edge, at 9.99 s | 58.0 | placed |
| Picked, closest 0.9 R, timed out | 15.0 | picked_close |
| Picked, closest 2.5 R, timed out | 5.0 | picked_far |
| Never picked, timed out | 0.0 | not_picked |

The unplaced rows show `T = 0.5` because they ran to the budget. That is intended: a failed trial that
ran long scores lower than one that ended early, but the tier separation still holds.

### 2.4 Parameters (`ARM_ORCHARD_SCORING` in `gameScoring.js`)

`PLACED_BASE=40`, `PLACED_RANGE=60`, `ACCURACY_FLOOR=0.6`, `PICK_BASE=10`, `PICK_RANGE=20`,
`BUFFER_MULTIPLIER=2`, `TIME_FLOOR=0.5`. Budget comes from the game settings (`trialTimeoutMs`).

### 2.5 Design choices to review

- **Retries keep the clock running.** A drop-miss still resets the per-attempt timeout (existing game
  behaviour, so the patient gets a fair retry). The score uses the **total** time since the first spawn,
  so a trial that needed two retries pays for them. This follows "z = 0 when the total 10 s is used".
- **Legacy ARAT field kept.** `aratScore` (3/2/1 by time to placement) is still logged, because
  `assessmentMetrics.js` builds the ARAT proxy from it. It is not used for the new score.
- **Session total.** `sessionScore` is the sum of trial scores, as in the old points system. A session
  with more trials therefore has a higher total. To compare sessions of different length, use the mean
  trial score.

---

## 3. Shape Tracer (Board Drawing) — one attempt = one shape from A to B

### 3.1 What is measured per attempt

| Quantity | Symbol | Definition |
|---|---|---|
| Completion | `c` | Ordered waypoints reached / total waypoints (the closing point B counts), 0–1 |
| Zone fractions | `f_safe, f_warn, f_danger` | Share of drawn points inside the safe / warning / danger zone |
| Zone quality | `Q` | `1.0 x f_safe + 0.5 x f_warn + 0.1 x f_danger`, 0–1. The same weights as the existing `traceQuality` |
| Duration | `t` | `endedAt - startedAt`, from the first touch of A to the end of the attempt |
| Perimeter | `L` | Closed-polygon length of the target shape (normalized units) |
| Reference time | `t_ref` | `L / REF_SPEED`, the time a typical patient needs for this shape |

`REF_SPEED = 0.12` normalized units per second. This is the median completion speed in the example
cohort (`example/1/games/boarddrawingtries.json`): circle 0.129, star 0.143, square 0.087, spiral 0.095,
infinity 0.085. It is a starting point for calibration, not a healthy norm.

### 3.2 Bands

| Band | Condition | Points |
|---|---|---|
| `none` | `c = 0` | `0` |
| `partial` | `0 < c < 1` | `40 x c x Q` (0 – 40). **No time bonus**: the attempt did not finish |
| `complete` | `c = 1` | `40 + 60 x A x T` (range about 48 – 100) |

Where:

- **Accuracy `A`** = `0.2 + 0.8 x Q`. Floor `0.2`, so a completed trace that is entirely outside still gets
  some credit (its band still starts at 40).
- **Time factor `T`** = `0.5 + 0.5 x z`, with `z = clamp((t_max - t) / (t_max - t_ref), 0, 1)` and
  `t_max = 3 x t_ref`. z = 1 at or below the reference time, z = 0 at three times the reference.
  Floor `0.5`.

**Ordering guarantee.** The lowest completed score (about 48.4, quality 0.1 at 3x time) is above the highest
partial score (40). Half-way and perfect (20) beats nothing (0), and any finished trace beats any
unfinished one.

### 3.3 The accuracy-speed trade-off (circle, `t_ref = 18.25 s`)

| Attempt | Quality `Q` | Time | Points |
|---|---|---|---|
| Entire path in green, slow | 1.00 | 1.67 x t_ref | **90.0** |
| Fast, half the path yellow | 0.50 | 1.00 x t_ref | 76.0 |
| Fast, mostly outside | 0.20 | 1.00 x t_ref | 61.6 |
| Entire path in green, very fast | 1.00 | 0.50 x t_ref | 100.0 |
| Entire path in green, at the 3x cap | 1.00 | 3.00 x t_ref | 70.0 |
| Half-way, perfect quality | 1.00 (partial) | — | 20.0 |
| Nothing | — | — | 0.0 |

Reading the trade-off:

- Accuracy can cost up to about **43 points** (from green to mostly outside). Time can cost at most **30**
  (from the reference speed to the 3x cap). Accuracy therefore carries more weight, which matches
  shape tracing as a precision task.
- Green-and-slow (90) beats fast-but-yellow (76), which beats fast-but-outside (61.6). The requested
  balance holds.
- The two cases where the balance is most arguable are a completed slow trace near the cap (70) versus a
  fast half-yellow trace (76). If the clinic prefers speed to be weighted more, lower `ACCURACY_FLOOR`
  (more accuracy weight) or raise `TIME_FLOOR` (less time weight). Both are one-line changes.

### 3.4 Interrupted and timed-out attempts

Attempts ended by the shape timer or by leaving the drawing early (`finalizeActiveDrawingAttempt`) use the
partial band. Earlier code gave them 0 points, which broke "half way must score above nothing". They now
get `40 x c x Q` and their score is added to the session.

### 3.5 Complexity multiplier

The old formula multiplied by a complexity factor (circle 1.0 … spiral 3.0). It is **no longer applied** to
points, because a multiplier larger than 1 would let an incomplete star outscore a completed circle and
break the tier order. Complexity is handled by the reference time (longer shapes have a longer `t_ref`).
The factor is still logged as `complexityMultiplier` for analysis.

---

## 4. Data points collected

### 4.1 Arm Orchard — `play` entries (per trial end) and `trial_end` events

| Field (play) | Event | Meaning |
|---|---|---|
| `trialScore` | `drop_success`, `trial_end` | Points for the trial, 0–100 |
| `placementTier` | `drop_success`, `trial_end` | `placed` / `picked_close` / `picked_far` / `not_picked` |
| `accuracyFactor` | `drop_success`, `trial_end` | `A` for placed, `p` for picked-not-placed |
| `timeFactor` | `drop_success`, `trial_end` | `T`, 0.5–1 |
| `closestApproach` | `drop_success`, `trial_end` | `d_min`, normalized. Compare with the core radius 0.06 and the buffer radius 0.12 |
| `trialTotalSec` | `drop_success`, `trial_end` | Total time since spawn, in seconds |
| `aratScore` | `drop_success` | Legacy ARAT-style time band (unchanged) |

Also logged as before: `trialDurationSec` (since the last retry), joint angles at each event, drop-misses,
timeouts, and spawn events.

### 4.2 Shape Tracer — attempt objects (`boardDrawingAttempts`)

| Field | Meaning |
|---|---|
| `pointsEarned` | Points for this attempt (0–100) |
| `scoreBand` | `complete` / `partial` / `none` |
| `accuracyFactor` | `A` for complete, zone quality `Q` for partial |
| `timeFactor` | `T` for complete attempts; absent for partial |
| `refDurationSec` | `t_ref` for this shape |
| `durationSec` | Actual duration |
| `zoneFractions` | `{safe, warning, danger}` shares |
| `complexityMultiplier` | Logged only, not applied |
| `traceQuality` | `Q` in percent (unchanged) |
| `completion`, `hits`, `total` | Unchanged |

The path arrays (`targetPath`, `drawnPath`, `pathMatrix`) are unchanged, so every score can be recomputed
from the raw trace.

---

## 5. Where the code lives

| Piece | File |
|---|---|
| Pure scoring functions and constants | `frontend/src/utils/gameScoring.js` |
| Arm Orchard wiring | `frontend/src/pages/game/FruitBasketGame/FruitBasketGame.js` (`computeArmTrialResult`, `handleTrialTimeout`, drop success, buffer ring) |
| Shape Tracer wiring | `frontend/src/pages/game/BoardDrawingGame/BoardDrawingGame.js` (`computeShapeAttemptScore`, completion path, `finalizeActiveDrawingAttempt`) |
| Storage | `backend/src/models/gameSession.model.js`, `backend/src/models/fruitBasketSession.model.js`, `backend/src/models/boardDrawingSession.model.js` |
| Normalizers | `backend/src/controllers/game.controller.js`, `backend/src/controllers/boardDrawing.controller.js` |

Existing analysis code that reads `aratScore` (`backend/src/utils/assessmentMetrics.js`) and
`traceQuality` (same file) is unchanged, so old and new sessions can be compared on those fields.

---

## 6. Sources and what they support

- **ARAT, Lyle 1981** (four-level item scores, time to complete as part of a 2-vs-3 rating):
  [strokengine.ca ARAT](https://strokengine.ca/en/assessments/action-research-arm-test-arat/).
  Caveat: the source confirms that "abnormally long" is not operationally defined in the original. The
  5-second cut-off used in some secondary descriptions was not confirmed in the primary paper, and I did not
  find a 10-second cut-off in any source checked. **The 10 s budget here is a project choice, not an
  ARAT rule.** Both the original paper and Yozbatiran et al. (2008), which standardised the scoring, should
  be checked before the budget is described as clinically validated.
- **Speed-accuracy trade-off in target-directed movement**, Plamondon & Alimi (1997), *Behavioral and Brain
  Sciences* 20(2): [publications.polymtl.ca](https://publications.polymtl.ca/30145/). The standard
  reference that speed and accuracy trade off against each other in aimed movement. I read only the
  abstract and the listing, not the full text. The design uses the idea that speed and accuracy must be
  balanced in one score, not treated as independent measures.
- **Two-thirds power law**, Lacquaniti, Terzuolo & Viviani (1983), *Acta Psychologica* 54: [PDF](https://www.ece.uvic.ca/~bctill/papers/mocap/Lacquaniti_etal_1983.pdf).
  Drawing speed depends on local curvature. This motivates the reference-time design and the note that
  sharp corners slow people down, so a fixed speed target is unfair. Corner-slowing is **not** penalised
  separately in this version.

---

## 7. Known limitations and next steps

1. **Calibrate `REF_SPEED` and the budgets on real patients.** The 0.12 value comes from a small, mixed
   cohort of attempts that were mostly unfinished. Once more data exists, set the reference per shape, or
   per patient from their own first sessions (adaptive baseline).
2. **Arm buffer radius is a guess.** `BUFFER_MULTIPLIER = 2` is a reasonable first value. It should be
   checked against the spread of `closestApproach` in real sessions.
3. **Zone weights 1 / 0.5 / 0.1 are existing values,** kept for continuity. They are not clinically
   validated.
4. **Corner dwell is not penalised.** The two-thirds law says corners are slower. A patient who slows at
   corners is not penalised beyond the time factor. Adding a corner-aware reference would need the
   velocity profile from `drawnPath`.
5. **Not yet exercised with a live camera.** Scoring functions are tested directly (ordering and
   trade-off checks). The React wiring passed a syntax parse and a no-undefined lint pass, but has not
   been played end-to-end with MediaPipe.
6. **Parameters are not doctor-configurable yet.** They are constants in `gameScoring.js`. Exposing them in
   the patient config panel is a natural next step.
