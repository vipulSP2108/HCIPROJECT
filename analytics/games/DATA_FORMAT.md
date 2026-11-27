# Data Format — What Each Game Saves (JSON)

This describes the JSON that the three main games save, field by field, with examples. It covers the
Piano Therapy Game, the Shape Tracer, and the Arm Orchard. Game overview: [MAIN_GAMES.md](MAIN_GAMES.md).
Scoring rules: [SCORING_PARADIGM.md](SCORING_PARADIGM.md).

Examples marked **real** are trimmed copies of records in `example/1/games/`. Examples marked
**illustrative** show the new scoring fields, built from the code paths, not from a live session.
Fields marked **NEW** were added with the scoring change. Older records do not have them.

---

## 0. Save path (all three games)

```
Game page (React)
  └─ gameSessionBuffer (localStorage "hci_game_session_buffer")   frontend/src/services/gameSessionBuffer.js
        │  addPlayEntry / addMobileMovement / addLaptopMovement / addCoordinates / addBoardDrawingAttempt / update
        │  Save & Exit → getPayload()
        ▼
  gameService.saveGameSession(payload)            gameType != "board_drawing"
  gameService.saveBoardDrawingSession(payload)    gameType == "board_drawing"
        ▼
  backend controllers
        ├─ game.controller.js  saveGameSession   → type "type1" or "piano_*" → PianoSession
        │                                        → "fruit_basket"           → FruitBasketSession
        │                                        → other                    → GameSession
        └─ boardDrawing.controller.js  saveBoardDrawingSession → BoardDrawingSession
```

| Game | `gameType` values | Mongo model | Collection (file in `example/`) |
|---|---|---|---|
| Piano Therapy | `type1` (legacy), `piano_finger`, `piano_ankle`, `piano_wrist` | `PianoSession` | `pianosessions` |
| Shape Tracer | `board_drawing` | `BoardDrawingSession` | `boarddrawingsessions` |
| Arm Orchard | `fruit_basket` | `FruitBasketSession` | `fruitbasketsessions` |

Every record also has the envelope fields `_id`, `user` (ObjectId), `gameType`, `gameName`, `time`
(save time), `sessionScore`, `systemMetrics` (`userAgent`, `resolution`), `createdAt`, `updatedAt`, `__v`.

---

## 1. Piano Therapy Game — `PianoSession`

Source: `frontend/src/pages/game/PianoReactionGame/PianoReactionGame.js`,
model: `backend/src/models/pianoSession.model.js`.

### 1.1 Top-level fields

| Field | Type | Meaning |
|---|---|---|
| `gameType` | string | `piano_finger`, `piano_ankle`, `piano_wrist` (or legacy `type1`) |
| `gameName` | string | `Piano - Finger Dexterity` or `Piano - Wrist Movement` |
| `levelspan` | number | Level timeout in seconds (the "respond within N s" value) |
| `sessionScore` | number | Sum of +10 (correct) and -5 (wrong), floored at 0 |
| `mode` | `laptop` \| `mobile` | Platform |
| `fingerTimeouts` | object | Per-finger timeout in seconds; `-1` = finger not used in this exercise, `0` = disabled key |
| `play` | array | One entry per section (see 1.2) |
| `laptopMovements` | array | Key-to-key moves on a laptop (see 1.3). Empty on mobile |
| `mobileMovements` | array | Finger-level results for finger mode (see 1.4) |
| `coordinates` | array | Pointer path for `piano_ankle` (see 1.5) |

### 1.2 `play` entry

| Field | Type | Values |
|---|---|---|
| `responsetime` | number | Seconds from section start to the press, rounded to 0.1. `-1` for a not-done section |
| `correct` | number | `1` correct key, `-1` wrong key, `0` not done (timeout) |

Only these two fields are saved. The expected key and a timestamp are not (see section 5).

### 1.3 `laptopMovements` entry (laptop only)

| Field | Meaning |
|---|---|
| `fromKey`, `toKey` | Previous pressed key, then current key |
| `dx`, `dy`, `distance` | Move vector and length in screen pixels, rounded to 0.01 |
| `fromX`, `fromY`, `toX`, `toY` | Key centre positions in pixels |

### 1.4 `mobileMovements` entry (finger mode, laptop or mobile)

| Field | Meaning |
|---|---|
| `key` | Key pressed, or `"none"` for not done |
| `finger` | Finger that pressed the key, or `"none"` / `"unknown"` |
| `expectedFinger` | Finger the target key should use |
| `responsetime` | As in `play` (`-1` for not done) |
| `correct` | As in `play` |

### 1.5 `coordinates` entry (`piano_ankle` only)

| Field | Meaning |
|---|---|
| `x`, `y` | Pointer position, normalized 0–1 in the play area, rounded to 0.001 |
| `timestamp` | **Milliseconds since epoch** (for example `1793883683949`) |

### 1.6 Example (real, trimmed, from `example/1/games/pianosessions.json`)

```json
{
  "gameType": "piano_ankle",
  "gameName": "Piano - Wrist Movement",
  "levelspan": 6,
  "sessionScore": 310,
  "systemMetrics": { "userAgent": "Mozilla/5.0 …", "resolution": "1699x935" },
  "play": [
    { "responsetime": 2.4, "correct": 1 }
    // … 37 entries in total
  ],
  "coordinates": [
    { "x": 0.497, "y": 0.441, "timestamp": 1793883683949 }
    // … 63 entries in total
  ],
  "mode": "laptop",
  "fingerTimeouts": {
    "thumb": 5, "index": 5, "middle": 5, "ring": 5, "pinky": 5,
    "leftPinky": 5, "leftRing": 5, "leftMiddle": 5, "leftIndex": 5,
    "rightIndex": 5, "rightMiddle": 5, "rightRing": 5, "rightPinky": 5
  },
  "laptopMovements": [
    { "fromKey": "S", "toKey": "G", "dx": 553.11, "dy": 0, "distance": 553.11,
      "fromX": 296.55, "fromY": 523.5, "toX": 849.66, "toY": 523.5 }
    // … 30 entries in total
  ],
  "mobileMovements": []
}
```

Note: the real `sessionScore` (310) is `10 × correct − 5 × wrong` over the 37 `play` entries, floored at 0.

---

## 2. Shape Tracer — `BoardDrawingSession`

Source: `frontend/src/pages/game/BoardDrawingGame/BoardDrawingGame.js`,
model: `backend/src/models/boardDrawingSession.model.js`, normalizer `backend/src/controllers/boardDrawing.controller.js`.

### 2.1 Top-level fields

| Field | Type | Meaning |
|---|---|---|
| `gameType` | `board_drawing` | |
| `gameName` | `Shape Tracer` | |
| `sessionScore` | number | Sum of attempt `pointsEarned` |
| `coordinates` | array | Hand path sampled through the session (about every 150 ms), with joint data |
| `boardDrawingAttempts` | array | One object per shape attempt (see 2.2) |
| `play` | array | Event log (see 2.3) |
| `mode` | string | `laptop` |

### 2.2 `boardDrawingAttempts` item

| Field | Type | Meaning |
|---|---|---|
| `attemptNumber` | number | 1, 2, … within the session |
| `requestedShape`, `shapeType` | string | Shape type (`circle`, `square`, `star`, `spiral`, `infinity`, …) |
| `hand` | string | `Left` or `Right` |
| `startedAt`, `endedAt` | number | Session seconds. Start is the first touch of point A |
| `canvasWidth`, `canvasHeight` | number | Canvas size in pixels |
| `targetPath` | array of points | Target waypoints, closed (the first point is repeated at the end) |
| `drawnPath` | array of points | Traced points with zone label (see 2.4) |
| `pathMatrix` | array of `[screenX, screenY, timestamp]` | Compact drawn path |
| `hits`, `total` | number | Ordered waypoints reached / total waypoints (`total` includes the closing point) |
| `completion` | number | `hits / total`, 0–1 |
| `success` | bool | `completion >= 1` |
| `traceQuality` | number | Zone quality in percent: safe 1.0, warning 0.5, danger 0.1 (mean over points) |
| `pointsEarned` | number | Points for this attempt, 0–100 (NEW meaning, see SCORING_PARADIGM.md) |
| `scoreAfter` | number | Session score after this attempt |
| `safeZoneRadius`, `warningZoneRadius` | number | Zone radii used (normalized) |
| **NEW** `scoreBand` | string | `complete`, `partial`, or `none` |
| **NEW** `accuracyFactor` | number | `A` for complete attempts, zone quality for partial |
| **NEW** `timeFactor` | number | `T` for complete attempts (absent or unused for partial) |
| **NEW** `refDurationSec` | number | Reference time `perimeter / 0.12` for this shape |
| **NEW** `durationSec` | number | Actual attempt duration |
| **NEW** `complexityMultiplier` | number | Shape complexity factor, logged only (not applied to points) |
| **NEW** `zoneFractions` | object | `{ safe, warning, danger }`, shares of drawn points, 0–1 |

### 2.3 `play` entry (event log)

| Field | Meaning |
|---|---|
| `eventName` | `session_start`, `calibration_complete`, `spawn_shape`, `start_drawing`, `end_drawing`, `drawing_success`, `drawing_fail`, `drawing_interrupted`, `shape_timeout`, `session_end` |
| `responsetime` | Event time in session seconds (the log timestamp, for every event) |
| `score` | Session score at the event, where present |
| `shapeType`, `hand` | Shape and hand, where present |
| `meta` | Any other log fields, collected as an object. On end and success events this includes `hits`, `total`, and `completion` |

### 2.4 Points in `drawnPath` / `targetPath`

| Field | Meaning |
|---|---|
| `x`, `y` | Normalized position, 0–1 |
| `screenX`, `screenY` | Pixel position |
| `timestamp` | Session seconds |
| `zone` | `safe`, `warning`, or `danger` (drawn points only) |
| `color` | Display colour for the zone |
| `leftShoulder`, `rightShoulder`, `leftElbow`, `rightElbow`, `leftWrist`, `rightWrist`, `palm` | Joint positions from the pose model, when available |

### 2.5 Example — **real** (from `example/1/games/boarddrawingsessions.json`, trimmed, old scoring)

```json
{
  "gameType": "board_drawing",
  "gameName": "Shape Tracer",
  "sessionScore": 448,
  "boardDrawingAttempts": [
    {
      "attemptNumber": 1,
      "requestedShape": "spiral",
      "shapeType": "spiral",
      "hand": "Left",
      "startedAt": 5,
      "endedAt": 17,
      "canvasWidth": 1954,
      "canvasHeight": 1366,
      "targetPath": [ { "x": 0.5, "y": 0.5, "screenX": 977, "screenY": 683, "timestamp": 0 } ],
      "drawnPath": [ { "x": 0.5016, "y": 0.4508, "screenX": 980.3, "screenY": 615.9, "timestamp": 5, "zone": "safe", "color": "#51cf66" } ],
      "pathMatrix": [ [980.29, 615.9, 5] ],
      "hits": 12,
      "total": 21,
      "completion": 0.5714,
      "success": false,
      "scoreAfter": 55,
      "traceQuality": 98,
      "pointsEarned": 55,
      "safeZoneRadius": 0.025,
      "warningZoneRadius": 0.05
    }
  ],
  "play": [ { "responsetime": 0, "score": 0, "eventName": "spawn_shape", "shapeType": "spiral" } ]
}
```

### 2.6 Example — **illustrative** (new scoring, same structure)

```json
{
  "attemptNumber": 4,
  "requestedShape": "circle",
  "shapeType": "circle",
  "hand": "Right",
  "startedAt": 41.2,
  "endedAt": 56.4,
  "hits": 21,
  "total": 21,
  "completion": 1,
  "success": true,
  "traceQuality": 84,
  "pointsEarned": 92,
  "scoreAfter": 240,
  "scoreBand": "complete",
  "accuracyFactor": 0.872,
  "timeFactor": 1,
  "refDurationSec": 18.25,
  "durationSec": 15.2,
  "complexityMultiplier": 1,
  "zoneFractions": { "safe": 0.7, "warning": 0.2, "danger": 0.1 }
}
```

Check: `accuracyFactor = 0.2 + 0.8 × 0.84 = 0.872`. `durationSec 15.2 ≤ 18.25`, so `timeFactor = 1`.
`pointsEarned = 40 + 60 × 0.872 × 1 = 92.3`, rounded to 92.

---

## 3. Arm Orchard — `FruitBasketSession`

Source: `frontend/src/pages/game/FruitBasketGame/FruitBasketGame.js`,
model: `backend/src/models/fruitBasketSession.model.js`. The payload is built at Save & Exit (`SaveExitButton` →
`onBeforeSave`), which turns the internal log into `play` and `trials`.

### 3.1 Top-level fields

| Field | Type | Meaning |
|---|---|---|
| `gameType` | `fruit_basket` | |
| `gameName` | `Arm Orchard` | |
| `sessionScore` | number | Sum of trial scores (NEW meaning; old value was 10 per placement) |
| `sessionMeta` | object | `mode` (`ASSISTIVE` or `NORMAL`), `handFunctionLeft`, `handFunctionRight` (`full` or `limited`) |
| `coordinates` | array | Arm trajectory sampled about every 150 ms (see 3.2) |
| `trials` | array | One object per fruit (see 3.3) |
| `play` | array | Event log (see 3.4) |
| `mode` | string | `laptop` |

### 3.2 `coordinates` item

| Field | Meaning |
|---|---|
| `x`, `y` | Normalized hand position |
| `timestamp` | **Session seconds** (for example `4`) |
| `hand` | `Left` or `Right` |
| `shoulder`, `elbow` | `{x, y}` joint positions |
| `elbowAngle`, `shoulderAngle`, `verticalAngle` | Degrees, `-1` if not visible |

### 3.3 `trials` item

| Field | Meaning |
|---|---|
| `trialId` | 1, 2, … |
| `fruitId` | `F` + spawn epoch ms |
| `sourceIdx`, `basketIdx` | Grid indexes (0–8) |
| `hand` | Hand that finished the trial, or `null` |
| `startTimestamp`, `endTimestamp` | Session seconds, from spawn to the end event |
| `outcome` | `success`, `miss` (drop-miss), or `timeout` |
| `trajectory` | Per-trial slice of the arm path (timestamp, x, y, hand, joints, angles) |

### 3.4 `play` entry (event log)

| `eventName` | Key fields |
|---|---|
| `spawn` | `trialId`, `fruitId`, `sourceIdx`, `basketIdx`, `responsetime` = event time in session seconds |
| `pick` | `trialId`, `hand`, joint angles, `responsetime` = event time in session seconds |
| `drop_success` | `correct: 1`, `responsetime` = **trial duration since the last retry**, `success: true`, `aratScore` (legacy), plus the NEW fields below |
| `drop_miss` | `correct: -1`, `responsetime` = duration since the last retry, `success: false` |
| `timeout` | `correct: 0`, `responsetime: -1`, `success: false` |
| `trial_end` | NEW. Logged once when a trial fails after max attempts. See the quirk in section 5 |
| `session_start`, `session_pause`, `session_resume`, `session_end` | Session control events |

**NEW fields** on `drop_success` and `trial_end` (also in the `play` schema):

| Field | Meaning |
|---|---|
| `trialScore` | Trial points, 0–100 |
| `placementTier` | `placed`, `picked_close`, `picked_far`, `not_picked` |
| `accuracyFactor` | `A` for placed, proximity `p` for picked-not-placed |
| `timeFactor` | `T`, 0.5–1 |
| `closestApproach` | Closest carried-hand distance to the basket centre during the trial (normalized). The core radius is 0.06 and the buffer radius 0.12 |
| `trialTotalSec` | Time since spawn of this fruit, including retries |

### 3.5 Example — **real** (from `example/1/games/fruitbasketsessions.json`, trimmed, old scoring)

```json
{
  "gameType": "fruit_basket",
  "gameName": "Arm Orchard",
  "sessionScore": 100,
  "sessionMeta": { "mode": "ASSISTIVE", "handFunctionLeft": "limited", "handFunctionRight": "limited" },
  "coordinates": [
    { "x": 0.8118, "y": 0.8377, "timestamp": 4, "hand": "Right",
      "shoulder": { "x": 0.61, "y": 0.52 }, "elbow": { "x": 0.70, "y": 0.66 },
      "elbowAngle": 19, "shoulderAngle": 113, "verticalAngle": 27 }
    // … 300 entries in total
  ],
  "trials": [
    { "trialId": 1, "fruitId": "F1793883796671", "sourceIdx": 4, "basketIdx": 3, "hand": null,
      "startTimestamp": 0, "endTimestamp": 10, "outcome": "timeout",
      "trajectory": [ { "timestamp": 1.2, "x": 0.71, "y": 0.44, "hand": "Right", "elbowAngle": 42 } ] }
    // … 11 trials in total
  ],
  "play": [
    { "eventName": "spawn", "trialId": 1, "responsetime": 0, "fruitId": "F1793883796671", "sourceIdx": 4, "basketIdx": 3 }
    // … 35 entries in total
  ]
}
```

### 3.6 Example — **illustrative** (new trial scoring)

```json
{
  "eventName": "drop_success",
  "trialId": 5,
  "hand": "Right",
  "responsetime": 3.42,
  "correct": 1,
  "success": true,
  "fruitId": "F1793884012345",
  "sourceIdx": 2,
  "basketIdx": 7,
  "trialDurationSec": 3.42,
  "aratScore": 3,
  "trialScore": 83.1,
  "placementTier": "placed",
  "accuracyFactor": 0.867,
  "timeFactor": 0.829,
  "closestApproach": 0.02,
  "trialTotalSec": 3.42
}
```

Check: `accuracyFactor = 0.6 + 0.4 × (1 − 0.02/0.06) = 0.867`. `timeFactor = 0.5 + 0.5 × (1 − 3.42/10) = 0.829`.
`trialScore = 40 + 60 × 0.867 × 0.829 = 83.1`.

---

## 4. Common conventions

- Times are **session seconds** in Shape Tracer and Arm Orchard, and **epoch milliseconds** in
  Piano `coordinates`.
- Normalized coordinates run 0–1 across the play area. Screen pixels appear only where the field name says so
  (`screenX`, `fromX`, `dx`, and similar).
- `-1` means "not visible", "not done", or "not applicable", depending on the field. Check the
  field table before treating `-1` as a number.
- In Arm Orchard `play` entries, fields with no value are removed before saving, so a missing key means
  "not logged for this event".

---

## 5. Known gaps and quirks to fix

1. **Piano `play` has no expected key and no timestamp.** `recordResponse` is given the expected key but
   does not store it. Without it, "pressed X when Y was asked" cannot be reconstructed from the saved
   `play` alone (`mobileMovements` has the finger for finger mode only). Storing `expectedKey` and an epoch
   timestamp per entry is the top fix for the piano data.
2. **Piano `sessionScore` is not reproducible from the stored data.** The +10 / -5 rule is applied in code
   and never saved. Storing the rule (or saving per-entry score) would make it auditable.
3. **Arm `trial_end` has the wrong `responsetime`.** It falls back to the event timestamp (session
   seconds since the start), not a duration. Use `trialTotalSec` for the trial length until this is fixed.
4. **Arm `drop_success.responsetime` is the duration since the last retry,** not since spawn. Use
   `trialTotalSec` for total time (the scoring uses total time).
5. **Timestamp units differ across games.** Piano `coordinates` use epoch ms. Arm and Shape use session
   seconds. Analysis code must convert before joining games on time.
6. **Old records lack the NEW fields.** Records before the scoring change (for example everything in
   `example/`) have `pointsEarned` and `aratScore` only, under the old formulas. Compare old and new
   sessions on `traceQuality`, `completion`, and `aratScore`, not on total score.
7. **`laptopMovements` only exist in laptop mode,** and `mobileMovements` only in finger mode (or mobile).
   Check `mode` before reading them.
