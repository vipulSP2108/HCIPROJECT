# LimbPlay — The 3 Main Games (Reference)

These are the three games shown on the patient dashboard (`GAMES_LIST` in
`frontend/src/pages/patient/PatientDashboard.js`). Everything else under `frontend/src/pages/game/`
(for example `ShapeTracingGame`, `InCamGame`) is not in the main list.

| # | Display name | Dashboard `type` | Route | Source file | Game id stored | Clinical focus |
|---|---|---|---|---|---|---|
| 1 | **Piano Therapy Game** | `type1` | `/piano-reaction` | `frontend/src/pages/game/PianoReactionGame/PianoReactionGame.js` | `piano_finger` / `piano_ankle` | Reaction time, finger dexterity, wrist movement |
| 2 | **Shape Tracer** | `board_drawing` | `/board-drawing` | `frontend/src/pages/game/BoardDrawingGame/BoardDrawingGame.js` | `board_drawing` | Fine motor control, tremor, continuous precision |
| 3 | **Arm Orchard** | `fruit_basket` | `/fruit-basket` | `frontend/src/pages/game/FruitBasketGame/FruitBasketGame.js` | `fruit_basket` | Gross motor coordination, shoulder/elbow reach |

Note on naming: the **Shape Tracer** is `BoardDrawingGame.js` (the internal name is "board drawing").
The **Arm Orchard** is `FruitBasketGame.js` (the internal name is "fruit basket"). The ids in the
table above are what the code and database use.

---

## 1. Piano Therapy Game

**How it plays.** The screen shows a row of piano keys. One key is the *target* at a time (a "section").
The patient must press that key before the **level timeout** runs out (the level span, shown as
"Respond within N seconds"). Each press gives feedback, then the next section starts. Both laptop and
mobile play are supported.

**Exercise types** (`exerciseType`, chosen at the start, saved in `localStorage`):

| `exerciseType` | Input | Platform | What it trains |
|---|---|---|---|
| `piano_finger` | keyboard keys, one per finger (thumb to pinky, left and right hand) | laptop, or mobile | Finger isolation and dexterity |
| `piano_ankle` | pointer (mouse / cursor) moved over the keys; coordinates are logged | laptop | Cursor-based movement (ankle exercise) |
| `piano_wrist` | pointer / cursor only (keyboard disabled) | laptop | Wrist movement, cursor-only |

**Timing.** Each section has its own timeout. Finger mode uses a per-finger timeout (`fingerTimeouts`,
default 5 s for each finger; a disabled key is saved with timeout 0). Wrist mode can use the doctor's
`wristKeyTimer` from the patient config. A timeout records a "not done" response.

**Scoring (current, not changed in this iteration).** Per session:
- correct press: **+10**
- wrong key: **-5**
- not done (timeout): **0**
- session score = sum, floored at 0. The same rule is applied in `endGame()` and `handleBeforeSave()` in
  `PianoReactionGame.js`, and again on the backend if the client sends no score.

**Measured.** Reaction time per section (`responsetime`, rounded to 0.1 s), correct / wrong / not-done
result, finger movements (`mobileMovements`), key-to-key distance (`laptopMovements`), and pointer path
(`coordinates`, for `piano_ankle`).

**Stored in:** `PianoSession` (`backend/src/models/pianoSession.model.js`). The JSON format is in
[DATA_FORMAT.md](DATA_FORMAT.md), section 1.

**Known gaps in the current piano logging** (see DATA_FORMAT.md, section 5):
- Each `play` entry is only `{responsetime, correct}`. The expected (target) key is passed to the
  logger but not stored, and there is no per-entry timestamp.
- The score formula (+10 / -5) is not part of the saved JSON, so it cannot be recomputed from the data
  alone.

## 2. Shape Tracer (Board Drawing)

- **What the patient does:** a target shape (circle, square, star, spiral, infinity, ...) is shown as
  an ordered list of waypoints. The patient's hand draws along the outline from the **start point A**
  around the shape back to the **end point B** (the closing waypoint). A hand gesture starts and ends a drawing.
- **Zones:** a **safe zone** (green, inside `safeZoneRadius` of the outline), a **warning zone** (yellow,
  between safe and warning radius) and a **danger zone** (outside `warningZoneRadius`). Radii are set by
  the doctor (`greenZone`, `yellowZone` in the patient config).
- **Timing:** no per-shape timer. The attempt duration is `endedAt - startedAt` (first touch of A to the end of
  the attempt). A session timer and a shape timer (`testingShapeTimer`, default 120 s) still apply.
- **Stored in:** `BoardDrawingSession` / `BoardDrawingTry`, one attempt object per shape with `targetPath`,
  `drawnPath`, `pathMatrix`, `hits`, `total`, `completion`, `traceQuality`, `pointsEarned`, and (new)
  the scoring breakdown.
- **Scoring:** changed. See [SCORING_PARADIGM.md](SCORING_PARADIGM.md), section 3.

## 3. Arm Orchard (Fruit Basket)

- **What the patient does:** a fruit appears at a source hole. The patient reaches with the arm,
  grasps the fruit (hand closed near the source), carries it, and releases it inside the **basket**
  (a target hole, 3x3 grid). A miss drops the fruit back at the source.
- **Zones:** the **core** (placement radius = `FRUIT_BASKET_DROP_DISTANCE`, 0.06 normalized) and a dashed
  **buffer ring** at 2x the core radius (added in this iteration; near misses inside it earn partial credit).
- **Timing:** each trial has a 10 s budget (`trialTimeoutMs`). Drop misses give a retry on the same fruit
  (up to `maxAttempts`, default 3). A timeout without placement also counts as a failed retry.
- **Stored in:** `FruitBasketSession` (`backend/src/models/fruitBasketSession.model.js`), `play` events and
  `trials`. Legacy ARAT-style `aratScore` (3/2/1 by time) is still logged for the assessment ARAT proxy.
- **Scoring:** changed. See [SCORING_PARADIGM.md](SCORING_PARADIGM.md), section 2.

---

## Shared conventions

- Game scoring lives in `frontend/src/utils/gameScoring.js` (pure functions, no React). Tune constants there.
- Every scored trial / attempt is logged with its breakdown (tier, accuracy factor, time factor, ...) so the
  score can be recomputed or changed later without re-running the games.
- Interval and timer cleanup rules: `frontend/src/pages/game/GAME_ARCHITECTURE.md`.
