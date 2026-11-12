# LimbPlay Data Pipeline & Daily Export Protocol

This document provides complete persistent context, schema definitions, completeness verification criteria, and execution instructions for exporting, validating, and managing clinical study datasets for **Patient 1** (`patient1@demo.com`), **Patient 2** (`patient2@demo.com`), **Patient 3** (`patient3@demo.com`), and **Patient 4** (`patient4@demo.com`).

---

## 1. Directory Structure

Inside `example/`, data is segregated into numbered folders (`1/`, `2/`, `3/`, `4/`, also mirrored under `patient1/`, `patient2/`, `patient3/`, `patient4/`):

```
example/
├── PIPELINE.md                                <-- This reference & protocol document
├── export_daily_data.js                       <-- Automated daily export pipeline script
├── TrackB_Kinematics_Matrix_Left_2026-11-04.csv  <-- Reference baseline CSV
├── TrackB_Kinematics_Matrix_Left_2026-11-04.json <-- Reference baseline JSON
│
├── 1/ (or patient1/)                          <-- Study Patient 1
├── 2/ (or patient2/)                          <-- Study Patient 2
├── 3/ (or patient3/)                          <-- Study Patient 3
└── 4/ (or patient4/)                          <-- Study Patient 4
```

---

## 2. What a "Full Complete Dataset" Looks Like

A complete evaluation session for a patient day includes both **Track A (Prescribed Games)** and **Track B (Standardised Clinical Battery)**:

### Track A: Canonical 3-Game Battery
| Game | Route | MongoDB Collection | Key Kinematic Metrics Captured |
| :--- | :--- | :--- | :--- |
| **Piano Reaction Game** | `/piano-reaction` | `pianosessions` | Response time (RT), hit accuracy, per-finger reaction times, key transitions (`laptopMovements`), and multi-finger press coordinates (`mobileMovements`). |
| **Shape Tracer (Board Drawing)** | `/board-drawing` | `boarddrawingsessions`<br>`boarddrawinggames`<br>`boarddrawingtries` | 300 sampled `(x, y)` coordinates, drawing smoothness (mean angular change), path efficiency (`target_length / path_length`), time per shape, and per-shape accuracy across deterministic shapes. |
| **Arm Orchard (Fruit Basket)** | `/fruit-basket` | `fruitbasketsessions` | 300 arm kinematic coordinate samples, shoulder/elbow articulation angles, vertical reach velocity, grasping accuracy, and trunk compensation angles. |

> [!NOTE]
> Historical datasets originally did not use `gamesessions` for shape tracing—all drawing was captured through `boarddrawingsessions`. `shape_tracing` as a separate 4th game has been decoupled from the default assessment battery so that only the true 3 games are prescribed.

---

### Track B: Standardised Clinical Kinematics Battery (5 Tests)
Stored in `clinicaltestsessions` and exported to `TrackB_Kinematics_Matrix_<Arm>_<Date>.json` / `.csv`:

1. **Test 1: Gross Arm Reach (ARAT / FMA Proxy)**
   - 3 Anatomical Target Zones: `mouth`, `top_head`, `behind_head`
   - Metrics: ARAT Score (/9 pts), Movement Time (MT, ms), avg/peak reaching velocity, trajectory smoothness %, corrective hesitations, directness ratio, postural trunk compensations.
2. **Test 2: Box & Block Object Transfer (BBT Proxy)**
   - 60-Second Grasp & Transfer across partition
   - Metrics: Blocks transferred, partition wall collisions, collision deductions, uncapped score, first transfer latency (sec), steady-state cycle duration, fatigue index, transport velocity, smoothness.
3. **Test 3: Precision Finger Pinch (ARAT Pinch Subscale)**
   - Fingers: Index, Middle, Ring, Little, + Full Hand Open Baseline
   - Metrics: ARAT pinch score, hand open baseline spread, closure time (ms), time to touch (ms), speed bonus pts, rapid/fluid touch ratings, pinch velocity, smoothness.
4. **Test 4: Timed Reaction Strike (WMFT Proxy)**
   - 10 Random Peripheral Target Stimuli
   - Metrics: Successful reaches (/10 hits), avg reaction latency (ms), movement completion time (ms), strike peak velocity, avg hand velocity, movement jerk & smoothness %, corrective submovements.
5. **Test 5: Active Coronal ROM Sweep (FMA Proximal Proxy)**
   - Continuous Coronal Plane Circle Tracing
   - Metrics: FMA proximal score (/9 pts), circle coverage % (360° base), continuous degrees swept, radial similarity %, avg & peak angular speed (°/s), trajectory smoothness, joint angles (shoulder abduction, elbow extension, vertical angle).

---

## 3. Data Completeness Verification Checklist

When validating daily exports for Study Patient 1 or 2, verify that every item below is present and non-zero:

- [x] **Track A Piano:** `pianosessions.json` contains valid sessions with `laptopMovements` and `mobileMovements` populated.
- [x] **Track A Board Drawing:** `boarddrawingsessions.json` has `sessionScore > 0` and non-empty `coordinates` array (up to 300 points).
- [x] **Track A Shape Tries:** `boarddrawingtries.json` has records with `shapeType` (`circle`, `square`, `spiral`, `star`, etc.), `gameCoordinates`, and `bgCoordinates`.
- [x] **Track A Fruit Basket:** `fruitbasketsessions.json` has reaching coordinates and joint tracking records.
- [x] **Track B Clinical Session:** `clinicaltestsessions.json` has all 5 test objects (`test1_grossReach`, `test2_objectTransfer`, `test3_pinch`, `test4_reactionStrike`, `test5_romSweep`) populated with non-zero trials.
- [x] **Track B Matrix Export:** Both `TrackB_Kinematics_Matrix_Left_YYYY-MM-DD.json` and `.csv` exist in `assessments/` with the executive summary and granular trial datasets.

---

## 4. How to Run the Automated End-to-End Pipeline

Run the complete pipeline from the project root with a single command:

```bash
bash example/run_pipeline.sh
```

### What This Command Executes:
1. **Data Export (`export_daily_data.js`)**:
   - Connects to MongoDB via credentials in `backend/.env`.
   - Fetches and updates all sessions across all 4 patients (`1/`, `2/`, `3/`, `4/`).
   - Automatically parses all historical dates and generates dated `TrackB_Kinematics_Matrix_Left_<Date>.json` and `.csv` files for each assessment date.
   - Outputs a human-readable **Completeness Report** for all patients.
2. **Statistical & Kinematic Engine (`analyze_clinical_study.py`)**:
   - Processes all game and clinical sessions across all 5 evaluation dates.
   - Aggregates multi-trial and multi-shape metrics (mean, std, peak, path efficiency, smoothness).
   - Generates tabular CSVs (`daily_patient_metrics.csv`, `clinical_battery_matrix.csv`, `shape_drawing_metrics.csv`).
   - Renders 6 high-resolution figures in `example/analysis_outputs/figures/`.
   - Generates the comprehensive Markdown study report `example/analysis_outputs/CLINICAL_STUDY_REPORT.md`.
3. **Interactive Jupyter Notebook (`clinical_study_analysis.ipynb`)**:
   - Executes headlessly via `jupyter nbconvert --execute --inplace` to guarantee all interactive charts, tables, and statistics stay in sync with the latest database records.

