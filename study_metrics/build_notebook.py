#!/usr/bin/env python3
"""
Build and execute study_metrics_notebook.ipynb
"""

import nbformat as nbf
import os
import subprocess

nb = nbf.v4.new_notebook()

# ------------------------------------------------------------------------------
# Cell 1: Header Markdown
# ------------------------------------------------------------------------------
c1 = nbf.v4.new_markdown_cell("""# LimbPlay Focused Clinical Study Metrics & Kinematics Analysis
**Interactive Evaluation Notebook**

This notebook computes and analyzes the focused metrics requested for the LimbPlay clinical study across all active evaluation dates (`2026-11-05` to `2026-11-10`):

1. **Piano Therapy Game**: Accuracy (%), mean reaction time (ms), and hits vs. misses.
2. **Shape Tracer (Board Drawing)**: Overall accuracy (%), full shape completion rate (%), time taken (s), and accuracy per shape.
3. **Arm Orchard (Fruit Basket)**: Accuracy (%), reaction time (s), and hits vs. misses.
4. **Clinical Battery Assessment**: Completion time (from movement initiation to stop), task accuracy/score, velocity (hand speed), number of corrective movements (hesitations & mistakes), and trajectory smoothness.
   - *Mode-specific adjustments* for each of the 5 test modes.
   - *Day 1 vs. Day 2 day-to-day comparison*.
   - *Day 1 vs. Day 5 longitudinal progression*.
   - *Cohort 4-participant daily averages*.
""")

# ------------------------------------------------------------------------------
# Cell 2: Imports & Data Loading
# ------------------------------------------------------------------------------
c2 = nbf.v4.new_code_cell("""import os
import pandas as pd
import numpy as np
import matplotlib.pyplot as plt
import seaborn as sns

sns.set_theme(style="whitegrid", font="DejaVu Sans")
plt.rcParams['font.sans-serif'] = 'DejaVu Sans'
plt.rcParams['axes.edgecolor'] = '#cccccc'
plt.rcParams['axes.linewidth'] = 0.8
pd.set_option('display.max_columns', 20)
pd.set_option('display.width', 1000)

BASE_DIR = os.getcwd()
print(f"Working Directory: {BASE_DIR}")

# Load generated metrics CSVs
df_piano = pd.read_csv("piano_therapy_metrics.csv")
df_shape = pd.read_csv("shape_tracer_metrics.csv")
df_shape_summary = pd.read_csv("shape_tracer_by_shape.csv")
df_arm = pd.read_csv("arm_orchard_metrics.csv")
df_assess = pd.read_csv("assessment_mode_metrics.csv")
df_comp_1_2 = pd.read_csv("assessment_day1_vs_day2.csv")
df_comp_1_5 = pd.read_csv("assessment_day1_vs_day5.csv")
df_cohort = pd.read_csv("cohort_daily_comparison.csv")

print("✓ All 8 focused metrics datasets successfully loaded!")
""")

# ------------------------------------------------------------------------------
# Cell 3: Piano Therapy Markdown & Code
# ------------------------------------------------------------------------------
c3_md = nbf.v4.new_markdown_cell("""---
## 1. Piano Therapy Game Metrics
- **Accuracy (%)**: $\\frac{\\text{Hits}}{\\text{Hits} + \\text{Misses}} \\times 100$
- **Mean Reaction Time**: Average latency (ms) between note onset and valid keypress.
- **Hit vs. Miss**: Valid keypress hits vs. note timeouts or key errors.
""")

c3_code = nbf.v4.new_code_cell("""# Display Piano Participant Aggregates
piano_summary = df_piano.groupby('patient_id').agg(
    total_sessions=('session_id', 'count'),
    total_hits=('hits', 'sum'),
    total_misses=('misses', 'sum'),
    mean_accuracy_pct=('accuracy_pct', 'mean'),
    mean_rt_ms=('mean_reaction_time_ms', 'mean')
).reset_index()

piano_summary['hit_rate_ratio'] = (piano_summary['total_hits'] / (piano_summary['total_hits'] + piano_summary['total_misses'])).round(3)
display(piano_summary)

# Plot Piano Accuracy & RT Progression
fig, axes = plt.subplots(1, 2, figsize=(14, 4.5))
palette = {1: '#2b5c8f', 2: '#2a9d8f', 3: '#e76f51', 4: '#9b2226'}

sns.lineplot(data=df_piano, x='day', y='accuracy_pct', hue='patient_id', palette=palette, marker='o', ax=axes[0])
axes[0].set_title("Piano Accuracy (%) by Day", fontweight='bold')
axes[0].set_ylim(40, 105)

sns.lineplot(data=df_piano, x='day', y='mean_reaction_time_ms', hue='patient_id', palette=palette, marker='s', ax=axes[1])
axes[1].set_title("Mean Reaction Time (ms) by Day", fontweight='bold')
plt.tight_layout()
plt.show()
""")

# ------------------------------------------------------------------------------
# Cell 4: Shape Tracer Markdown & Code
# ------------------------------------------------------------------------------
c4_md = nbf.v4.new_markdown_cell("""---
## 2. Shape Tracer (Board Drawing) Metrics
- **Overall Accuracy (%)**: Coordinate points hit along template path.
- **Full Shape Completion Rate (%)**: Rate of completing the target template without abandoning.
- **Time Taken (s)**: Active drawing duration per try.
- **Accuracy per Shape**: Precision broken down across geometric templates.
""")

c4_code = nbf.v4.new_code_cell("""# Shape Tracer Participant Aggregates
shape_pt = df_shape.groupby('patient_id').agg(
    total_tries=('try_id', 'count'),
    overall_accuracy_pct=('accuracy_pct', 'mean'),
    full_completion_rate_pct=('completed', lambda x: x.mean() * 100.0),
    mean_time_taken_sec=('time_taken_sec', 'mean')
).round(2).reset_index()

display(shape_pt)

# Accuracy per Shape Breakdown
print("\\n--- Accuracy per Shape Breakdown ---")
display(df_shape_summary.sort_values(by=['patient_id', 'overall_accuracy_pct'], ascending=[True, False]))

# Visualizing Per-Shape Accuracy (Patients 1 & 2)
plt.figure(figsize=(10, 4.5))
sns.barplot(data=df_shape_summary[df_shape_summary['patient_id'].isin([1, 2])], 
            x='shape_type', y='overall_accuracy_pct', hue='patient_id', palette=palette)
plt.title("Shape Tracer: Accuracy per Shape (Patient 1 vs. Patient 2)", fontweight='bold')
plt.xlabel("Shape Type")
plt.ylabel("Accuracy (%)")
plt.xticks(rotation=30)
plt.legend(title="Participant")
plt.tight_layout()
plt.show()
""")

# ------------------------------------------------------------------------------
# Cell 5: Arm Orchard Markdown & Code
# ------------------------------------------------------------------------------
c5_md = nbf.v4.new_markdown_cell("""---
## 3. Arm Orchard (Fruit Basket) Metrics
- **Accuracy (%)**: Percentage of spawned fruits successfully picked and deposited into baskets.
- **Reaction Time (s)**: Active reaching and transport duration per fruit.
- **Hit vs. Miss**: Fruits successfully caught vs. timeout drops.
""")

c5_code = nbf.v4.new_code_cell("""arm_pt = df_arm.groupby('patient_id').agg(
    total_sessions=('session_id', 'count'),
    total_hits=('hits', 'sum'),
    total_misses=('misses', 'sum'),
    mean_accuracy_pct=('accuracy_pct', 'mean'),
    mean_rt_sec=('reaction_time_sec', 'mean')
).round(2).reset_index()

display(arm_pt)

plt.figure(figsize=(12, 4.5))
plt.subplot(1, 2, 1)
sns.barplot(data=df_arm, x='patient_id', y='accuracy_pct', palette=palette, hue='patient_id', legend=False)
plt.title("Arm Orchard Accuracy (%) by Participant", fontweight='bold')
plt.ylabel("Accuracy (%)")

plt.subplot(1, 2, 2)
sns.boxplot(data=df_arm, x='patient_id', y='reaction_time_sec', palette=palette, hue='patient_id', legend=False)
plt.title("Reaching Reaction Time (s) Distribution", fontweight='bold')
plt.ylabel("Time (seconds)")
plt.tight_layout()
plt.show()
""")

# ------------------------------------------------------------------------------
# Cell 6: Assessment Kinematics & Adjustments
# ------------------------------------------------------------------------------
c6_md = nbf.v4.new_markdown_cell("""---
## 4. Clinical Battery Assessment Metrics & Mode Adjustments

Each mode is clinically calibrated:
1. **Mode 1: Gross Reach (ARAT)**: Completion time is reaching duration from lap to target; corrective movements capture elevation hesitations.
2. **Mode 2: Object Transfer (BBT)**: Completion time is duration per transfer cycle; mistakes represent partition wall collisions.
3. **Mode 3: Precision Pinch (ARAT Pinch)**: Completion time measures digit closure speed; corrective movements capture tactile tremor and slip adjustments.
4. **Mode 4: Reaction Strike (WMFT)**: Completion time measures movement execution duration (separate from cognitive reaction latency); corrective movements measure submovements en route to peripheral targets.
5. **Mode 5: Coronal ROM Sweep (FMA)**: Completion time is sweep duration; accuracy is circular coverage % (360° base); velocity is angular rotational speed (°/s).
""")

c6_code = nbf.v4.new_code_cell("""# Display Assessment Mode Metrics
display(df_assess[['patient_id', 'day', 'mode_name', 'completion_time_ms', 'accuracy', 'accuracy_unit', 'velocity_avg', 'corrective_movements', 'trajectory_smoothness']].head(10))
""")

# ------------------------------------------------------------------------------
# Cell 7: Day 1 vs Day 2 Comparison
# ------------------------------------------------------------------------------
c7_md = nbf.v4.new_markdown_cell("""---
## 5. Day 1 vs. Day 2 Comparison
Evaluating day-to-day changes from baseline Day 1 to Day 2 across assessment modes:
""")

c7_code = nbf.v4.new_code_cell("""display(df_comp_1_2[['patient_id', 'mode_name', 'd1_completion_time_ms', 'd2_completion_time_ms', 'completion_time_pct_change', 'd1_accuracy', 'd2_accuracy', 'd1_velocity_avg', 'd2_velocity_avg', 'd1_corrective_movements', 'd2_corrective_movements']])
""")

# ------------------------------------------------------------------------------
# Cell 8: Day 1 vs Day 5 Longitudinal Progression
# ------------------------------------------------------------------------------
c8_md = nbf.v4.new_markdown_cell("""---
## 6. Day 1 vs. Day 5 Longitudinal Progression
Evaluating complete multi-day functional recovery and kinematic improvements:
""")

c8_code = nbf.v4.new_code_cell("""display(df_comp_1_5[['patient_id', 'mode_name', 'd1_completion_time_ms', 'd5_completion_time_ms', 'completion_time_pct_change', 'd1_accuracy', 'd5_accuracy', 'd1_velocity_avg', 'd5_velocity_avg', 'd1_corrective_movements', 'd5_corrective_movements', 'd1_smoothness', 'd5_smoothness']])

# Highlight: Reaction Strike Completion Time Drop
strike_p1 = df_comp_1_5[(df_comp_1_5['patient_id'] == 1) & (df_comp_1_5['mode_name'].str.contains('Strike'))].iloc[0]
print(f"\\n★ Key Finding (Patient 1 Strike): Completion Time reduced by {strike_p1['completion_time_pct_change']}% ({strike_p1['d1_completion_time_ms']:.0f} ms -> {strike_p1['d5_completion_time_ms']:.0f} ms)")
print(f"★ Key Finding (Patient 1 Strike): Smoothness improved from {strike_p1['d1_smoothness']} to {strike_p1['d5_smoothness']} (+{strike_p1['smoothness_delta']})")
print(f"★ Key Finding (Patient 1 Strike): Corrective movements dropped from {strike_p1['d1_corrective_movements']} to {strike_p1['d5_corrective_movements']} (-{abs(strike_p1['corrective_movements_delta'])})")
""")

# ------------------------------------------------------------------------------
# Cell 9: Cohort Daily Comparison
# ------------------------------------------------------------------------------
c9_md = nbf.v4.new_markdown_cell("""---
## 7. Cohort Daily Comparison (Average of 4 Participants)
Daily averages computed across all available participants for each evaluation day:
""")

c9_code = nbf.v4.new_code_cell("""display(df_cohort)
print("\\nAnalysis completed successfully!")
""")

nb.cells.extend([c1, c2, c3_md, c3_code, c4_md, c4_code, c5_md, c5_code, c6_md, c6_code, c7_md, c7_code, c8_md, c8_code, c9_md, c9_code])

out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "study_metrics_analysis.ipynb")
with open(out_path, 'w') as f:
    nbf.write(nb, f)

print(f"✓ Created {out_path}")

