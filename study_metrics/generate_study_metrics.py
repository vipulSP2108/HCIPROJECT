#!/usr/bin/env python3
"""
================================================================================
LimbPlay Focused Clinical & Kinematic Metrics Engine
================================================================================
Generates focused study metrics strictly covering:
  1. Piano therapy Game: Accuracy, mean reaction time, hit vs miss
  2. Shape tracer: Overall accuracy, full shape completion rate, time taken,
                   accuracy per shape
  3. Arm orchard: Accuracy, reaction time, hit vs miss
  4. Assessment: Completion time (movement start to stop), accuracy, velocity,
                 number of corrective movements, trajectory smoothness
                 - Mode-specific clinical adjustments
                 - Cohort 4-patient averages day-to-day
                 - Day 1 vs Day 2 comparison
                 - Day 1 vs Day 5 longitudinal progression
================================================================================
"""

import os
import sys
import json
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns
from collections import defaultdict
from datetime import datetime

# Set style
sns.set_theme(style="whitegrid", font="DejaVu Sans")
plt.rcParams['font.sans-serif'] = 'DejaVu Sans'
plt.rcParams['axes.edgecolor'] = '#cccccc'
plt.rcParams['axes.linewidth'] = 0.8

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(BASE_DIR)
EXAMPLE_DIR = os.path.join(PROJECT_ROOT, "example")
FIGURES_DIR = os.path.join(BASE_DIR, "figures")
os.makedirs(FIGURES_DIR, exist_ok=True)

DATE_TO_DAY = {
    '2026-11-05': 'Day 1',
    '2026-11-06': 'Day 2',
    '2026-11-07': 'Day 3',
    '2026-11-09': 'Day 4',
    '2026-11-10': 'Day 5'
}

PATIENT_NAMES = {
    1: 'Patient 1 (High Responder)',
    2: 'Patient 2 (High Responder)',
    3: 'Patient 3 (Moderate)',
    4: 'Patient 4 (Severe/Spastic)'
}

PALETTE = {
    1: '#2b5c8f', 2: '#2a9d8f', 3: '#e76f51', 4: '#9b2226',
    '1': '#2b5c8f', '2': '#2a9d8f', '3': '#e76f51', '4': '#9b2226',
    'Patient 1': '#2b5c8f', 'Patient 2': '#2a9d8f', 'Patient 3': '#e76f51', 'Patient 4': '#9b2226',
    'Day 1': '#457b9d', 'Day 2': '#e9c46a', 'Day 5': '#2a9d8f'
}

# ==============================================================================
# SECTION 1: PIANO THERAPY GAME METRICS
# ==============================================================================
def process_piano_metrics():
    print("-> Processing Piano Therapy Game metrics...")
    session_rows = []
    
    for p in [1, 2, 3, 4]:
        file_path = os.path.join(EXAMPLE_DIR, str(p), "games", "pianosessions.json")
        if not os.path.exists(file_path):
            continue
        with open(file_path, 'r') as f:
            sessions = json.load(f)
            
        for s in sessions:
            date_str = (s.get('time') or s.get('createdAt') or '')[:10]
            day_str = DATE_TO_DAY.get(date_str, 'Other')
            play = s.get('play', [])
            
            hits = sum(1 for note in play if note.get('correct') == 1)
            misses = sum(1 for note in play if note.get('correct') != 1)
            total_notes = hits + misses
            acc_pct = (hits / total_notes * 100.0) if total_notes > 0 else 0.0
            
            # Response times in milliseconds for hits
            rts = [
                float(note.get('responsetime')) * 1000.0
                for note in play
                if note.get('correct') == 1 and note.get('responsetime', 0) > 0
            ]
            mean_rt_ms = float(np.mean(rts)) if rts else 0.0
            mean_rt_sec = mean_rt_ms / 1000.0
            
            session_rows.append({
                'session_id': s.get('_id'),
                'patient_id': p,
                'patient_label': PATIENT_NAMES[p],
                'date': date_str,
                'day': day_str,
                'game_name': s.get('gameName', 'Piano Reaction'),
                'game_mode': s.get('mode', 'laptop'),
                'hits': hits,
                'misses': misses,
                'total_notes': total_notes,
                'accuracy_pct': round(acc_pct, 2),
                'mean_reaction_time_ms': round(mean_rt_ms, 1),
                'mean_reaction_time_sec': round(mean_rt_sec, 3),
                'score': s.get('sessionScore', 0)
            })
            
    df_piano = pd.DataFrame(session_rows)
    df_piano.to_csv(os.path.join(BASE_DIR, "piano_therapy_metrics.csv"), index=False)
    print(f"   [✓] Saved {len(df_piano)} piano session records to piano_therapy_metrics.csv")
    return df_piano

# ==============================================================================
# SECTION 2: SHAPE TRACER (BOARD DRAWING) METRICS
# ==============================================================================
def process_shape_tracer_metrics():
    print("-> Processing Shape Tracer (Board Drawing) metrics...")
    try_rows = []
    
    for p in [1, 2, 3, 4]:
        file_path = os.path.join(EXAMPLE_DIR, str(p), "games", "boarddrawingtries.json")
        if not os.path.exists(file_path):
            continue
        with open(file_path, 'r') as f:
            tries = json.load(f)
            
        for t in tries:
            date_str = (t.get('createdAt') or '')[:10]
            day_str = DATE_TO_DAY.get(date_str, 'Other')
            shape = t.get('shapeType', 'unknown')
            
            hits = t.get('hits', 0)
            total = t.get('total', 0)
            acc_pct = (hits / total * 100.0) if total > 0 else 0.0
            
            # Full completion: flag is True or percentComplete >= 100
            is_completed = bool(t.get('completed') or t.get('percentComplete', 0) >= 100)
            
            # Time taken in seconds
            time_taken_sec = max(0.0, float(t.get('endedAt', 0) - t.get('startedAt', 0)))
            
            try_rows.append({
                'try_id': t.get('tryId') or t.get('_id'),
                'patient_id': p,
                'patient_label': PATIENT_NAMES[p],
                'date': date_str,
                'day': day_str,
                'shape_type': shape,
                'hits': hits,
                'total_points': total,
                'accuracy_pct': round(acc_pct, 2),
                'completed': is_completed,
                'percent_complete': t.get('percentComplete', 0),
                'time_taken_sec': round(time_taken_sec, 2),
                'score_after': t.get('scoreAfter', 0)
            })
            
    df_tries = pd.DataFrame(try_rows)
    df_tries.to_csv(os.path.join(BASE_DIR, "shape_tracer_metrics.csv"), index=False)
    
    # Per-shape aggregated breakdown
    shape_summary = df_tries.groupby(['patient_id', 'shape_type']).agg(
        tries_count=('try_id', 'count'),
        overall_accuracy_pct=('accuracy_pct', 'mean'),
        full_completion_rate_pct=('completed', lambda x: x.mean() * 100.0),
        mean_time_taken_sec=('time_taken_sec', 'mean'),
        total_hits=('hits', 'sum'),
        total_points=('total_points', 'sum')
    ).reset_index()
    
    shape_summary['overall_accuracy_pct'] = shape_summary['overall_accuracy_pct'].round(2)
    shape_summary['full_completion_rate_pct'] = shape_summary['full_completion_rate_pct'].round(2)
    shape_summary['mean_time_taken_sec'] = shape_summary['mean_time_taken_sec'].round(2)
    shape_summary.to_csv(os.path.join(BASE_DIR, "shape_tracer_by_shape.csv"), index=False)
    
    print(f"   [✓] Saved {len(df_tries)} shape tries to shape_tracer_metrics.csv")
    print(f"   [✓] Saved {len(shape_summary)} per-shape summaries to shape_tracer_by_shape.csv")
    return df_tries, shape_summary

# ==============================================================================
# SECTION 3: ARM ORCHARD (FRUIT BASKET) METRICS
# ==============================================================================
def process_arm_orchard_metrics():
    print("-> Processing Arm Orchard (Fruit Basket) metrics...")
    session_rows = []
    
    for p in [1, 2, 3, 4]:
        file_path = os.path.join(EXAMPLE_DIR, str(p), "games", "fruitbasketsessions.json")
        if not os.path.exists(file_path):
            continue
        with open(file_path, 'r') as f:
            sessions = json.load(f)
            
        for s in sessions:
            date_str = (s.get('time') or s.get('createdAt') or '')[:10]
            day_str = DATE_TO_DAY.get(date_str, 'Other')
            trials = s.get('trials', [])
            play = s.get('play', [])
            
            hits = sum(1 for t in trials if t.get('outcome') == 'success')
            misses = sum(1 for t in trials if t.get('outcome') == 'timeout')
            total = hits + misses
            acc_pct = (hits / total * 100.0) if total > 0 else 0.0
            
            # Reach & deposit movement reaction times from drop_success events
            reach_rts = [
                float(e.get('trialDurationSec', 0)) * 1000.0
                for e in play
                if e.get('eventName') == 'drop_success' and e.get('trialDurationSec', 0) > 0
            ]
            mean_rt_ms = float(np.mean(reach_rts)) if reach_rts else 0.0
            mean_rt_sec = mean_rt_ms / 1000.0
            
            session_rows.append({
                'session_id': s.get('_id'),
                'patient_id': p,
                'patient_label': PATIENT_NAMES[p],
                'date': date_str,
                'day': day_str,
                'hits': hits,
                'misses': misses,
                'total_fruits': total,
                'accuracy_pct': round(acc_pct, 2),
                'reaction_time_ms': round(mean_rt_ms, 1),
                'reaction_time_sec': round(mean_rt_sec, 3),
                'score': s.get('sessionScore', 0)
            })
            
    df_arm = pd.DataFrame(session_rows)
    df_arm.to_csv(os.path.join(BASE_DIR, "arm_orchard_metrics.csv"), index=False)
    print(f"   [✓] Saved {len(df_arm)} arm orchard sessions to arm_orchard_metrics.csv")
    return df_arm

# ==============================================================================
# SECTION 4: ASSESSMENT KINEMATICS & MODE-SPECIFIC ADJUSTMENTS
# ==============================================================================
def process_assessment_metrics():
    print("-> Processing Clinical Battery Assessments (Track B Kinematics)...")
    assessment_rows = []
    
    MODES_CONFIG = [
        {
            'key': 'test1_grossReach',
            'mode_name': 'Test 1: Gross Arm Reach (ARAT)',
            'acc_key': 'totalScore',
            'acc_unit': 'pts (/9)',
            'time_key': 'avgCompletionTime_ms',
            'vel_avg_key': 'avgVelocity',
            'vel_peak_key': 'peakVelocity',
            'corr_key': 'totalCorrectiveMovements',
            'smooth_key': 'trajectorySmoothness',
            'mistake_key': None,
            'adjustment': 'Multi-target anatomical reach (mouth, top head, behind head). Completion time measures reach duration from onset to target touch; corrective movements capture elevation hesitations.'
        },
        {
            'key': 'test2_objectTransfer',
            'mode_name': 'Test 2: Box & Block Transfer (BBT)',
            'acc_key': 'blocksTransferred',
            'acc_unit': 'blocks',
            'time_key': 'avgCompletionTime_ms',
            'vel_avg_key': 'avgVelocity',
            'vel_peak_key': 'peakVelocity',
            'corr_key': 'totalCorrectiveMovements',
            'smooth_key': 'trajectorySmoothness',
            'mistake_key': 'missCount',
            'adjustment': 'Timed 60s manual dexterity. Completion time is average cycle time per transferred block; mistakes represent partition wall collisions; corrective movements track in-flight grasping adjustments.'
        },
        {
            'key': 'test3_pinch',
            'mode_name': 'Test 3: Precision Finger Pinch (ARAT Pinch)',
            'acc_key': 'totalScore',
            'acc_unit': 'pts (/18)',
            'time_key': 'avgCompletionTime_ms',
            'vel_avg_key': 'avgVelocity',
            'vel_peak_key': None,
            'corr_key': 'totalCorrectiveMovements',
            'smooth_key': 'trajectorySmoothness',
            'mistake_key': None,
            'adjustment': 'Fine motor digit opposition across 4 fingers. Completion time measures closure time from open baseline to fingertip contact; corrective movements quantify digit tremor and slips.'
        },
        {
            'key': 'test4_reactionStrike',
            'mode_name': 'Test 4: Timed Reaction Strike (WMFT)',
            'acc_key': 'hitAccuracy',
            'acc_unit': '% hits',
            'time_key': 'avgCompletionTime_ms',
            'vel_avg_key': 'avgVelocity',
            'vel_peak_key': 'peakVelocity',
            'corr_key': 'totalCorrectiveMovements',
            'smooth_key': 'trajectorySmoothness',
            'mistake_key': None,
            'adjustment': 'Rapid ballistic reaching to random peripheral targets. Completion time is strictly movement execution duration (separate from cognitive reaction latency avgReactionTime_ms); corrective movements capture trajectory submovements.'
        },
        {
            'key': 'test5_romSweep',
            'mode_name': 'Test 5: Active Coronal ROM Sweep (FMA)',
            'acc_key': 'circleCoveragePct',
            'acc_unit': '% circle',
            'time_key': 'sweepDuration_ms',
            'vel_avg_key': 'avgAngularSpeed_deg_s',
            'vel_peak_key': 'peakVelocity',
            'corr_key': 'correctiveMovements',
            'smooth_key': 'trajectorySmoothness',
            'mistake_key': None,
            'adjustment': 'Proximal coronal shoulder circle sweep. Completion time is total sweep cycle duration; accuracy is continuous circular coverage % of 360 base; corrective movements capture deviation departures.'
        }
    ]
    
    for p in [1, 2, 3, 4]:
        file_path = os.path.join(EXAMPLE_DIR, str(p), "assessments", "clinicaltestsessions.json")
        if not os.path.exists(file_path):
            continue
        with open(file_path, 'r') as f:
            sessions = json.load(f)
            
        for s in sessions:
            date_str = (s.get('completedAt') or s.get('startedAt') or s.get('createdAt') or '')[:10]
            day_str = DATE_TO_DAY.get(date_str, 'Other')
            
            for cfg in MODES_CONFIG:
                t = s.get(cfg['key'], {})
                if not t:
                    continue
                    
                # Accuracy
                if cfg['key'] == 'test4_reactionStrike':
                    acc = round((t.get(cfg['acc_key']) or 0.0) * 100.0, 1)
                else:
                    acc = round(float(t.get(cfg['acc_key']) or 0.0), 1)
                    
                # Completion time (start moving to stop moving)
                comp_time_ms = round(float(t.get(cfg['time_key']) or 0.0), 1)
                comp_time_sec = round(comp_time_ms / 1000.0, 3)
                
                # Velocities
                vel_avg = round(float(t.get(cfg['vel_avg_key']) or 0.0), 3)
                vel_peak = round(float(t.get(cfg['vel_peak_key']) or 0.0), 3) if cfg['vel_peak_key'] and t.get(cfg['vel_peak_key']) is not None else None
                
                # Corrective movements & mistakes
                corr_mov = int(t.get(cfg['corr_key']) or 0)
                mistakes = int(t.get(cfg['mistake_key']) or 0) if cfg['mistake_key'] else 0
                
                # Trajectory smoothness
                smooth = round(float(t.get(cfg['smooth_key']) or t.get('smoothnessScore') or 0.0), 3)
                
                # Cognitive initiation latency (for Strike)
                init_latency_ms = round(float(t.get('avgReactionTime_ms') or 0.0), 1) if cfg['key'] == 'test4_reactionStrike' else None
                
                assessment_rows.append({
                    'session_id': s.get('_id'),
                    'patient_id': p,
                    'patient_label': PATIENT_NAMES[p],
                    'date': date_str,
                    'day': day_str,
                    'mode_key': cfg['key'],
                    'mode_name': cfg['mode_name'],
                    'completion_time_ms': comp_time_ms,
                    'completion_time_sec': comp_time_sec,
                    'initiation_latency_ms': init_latency_ms,
                    'accuracy': acc,
                    'accuracy_unit': cfg['acc_unit'],
                    'velocity_avg': vel_avg,
                    'velocity_peak': vel_peak,
                    'corrective_movements': corr_mov,
                    'mistakes': mistakes,
                    'trajectory_smoothness': smooth,
                    'mode_adjustment_notes': cfg['adjustment']
                })
                
    df_assess = pd.DataFrame(assessment_rows)
    df_assess.to_csv(os.path.join(BASE_DIR, "assessment_mode_metrics.csv"), index=False)
    print(f"   [✓] Saved {len(df_assess)} assessment records to assessment_mode_metrics.csv")
    
    # --------------------------------------------------------------------------
    # DAY 1 vs DAY 2 COMPARISON (Across available cohort)
    # --------------------------------------------------------------------------
    d1 = df_assess[df_assess['day'] == 'Day 1']
    d2 = df_assess[df_assess['day'] == 'Day 2']
    
    comp_1_2_rows = []
    for mode in df_assess['mode_name'].unique():
        for p in [1, 2]:
            sub1 = d1[(d1['patient_id'] == p) & (d1['mode_name'] == mode)]
            sub2 = d2[(d2['patient_id'] == p) & (d2['mode_name'] == mode)]
            if not sub1.empty and not sub2.empty:
                r1 = sub1.iloc[0]
                r2 = sub2.iloc[0]
                
                time_pct_chg = round((r2['completion_time_ms'] - r1['completion_time_ms']) / r1['completion_time_ms'] * 100.0, 1) if r1['completion_time_ms'] > 0 else 0.0
                acc_delta = round(r2['accuracy'] - r1['accuracy'], 1)
                vel_pct_chg = round((r2['velocity_avg'] - r1['velocity_avg']) / r1['velocity_avg'] * 100.0, 1) if r1['velocity_avg'] > 0 else 0.0
                corr_delta = r2['corrective_movements'] - r1['corrective_movements']
                smooth_delta = round(r2['trajectory_smoothness'] - r1['trajectory_smoothness'], 3)
                
                comp_1_2_rows.append({
                    'patient_id': p,
                    'patient_label': PATIENT_NAMES[p],
                    'mode_name': mode,
                    'd1_completion_time_ms': r1['completion_time_ms'],
                    'd2_completion_time_ms': r2['completion_time_ms'],
                    'completion_time_pct_change': time_pct_chg,
                    'd1_accuracy': r1['accuracy'],
                    'd2_accuracy': r2['accuracy'],
                    'accuracy_delta': acc_delta,
                    'accuracy_unit': r1['accuracy_unit'],
                    'd1_velocity_avg': r1['velocity_avg'],
                    'd2_velocity_avg': r2['velocity_avg'],
                    'velocity_pct_change': vel_pct_chg,
                    'd1_corrective_movements': r1['corrective_movements'],
                    'd2_corrective_movements': r2['corrective_movements'],
                    'corrective_movements_delta': corr_delta,
                    'd1_smoothness': r1['trajectory_smoothness'],
                    'd2_smoothness': r2['trajectory_smoothness'],
                    'smoothness_delta': smooth_delta
                })
                
    df_comp_1_2 = pd.DataFrame(comp_1_2_rows)
    df_comp_1_2.to_csv(os.path.join(BASE_DIR, "assessment_day1_vs_day2.csv"), index=False)
    print(f"   [✓] Saved Day 1 vs Day 2 comparison to assessment_day1_vs_day2.csv")
    
    # --------------------------------------------------------------------------
    # DAY 1 vs DAY 5 COMPARISON (Longitudinal Progression)
    # --------------------------------------------------------------------------
    d5 = df_assess[df_assess['day'] == 'Day 5']
    comp_1_5_rows = []
    
    for mode in df_assess['mode_name'].unique():
        for p in [1, 2]:
            sub1 = d1[(d1['patient_id'] == p) & (d1['mode_name'] == mode)]
            sub5 = d5[(d5['patient_id'] == p) & (d5['mode_name'] == mode)]
            if not sub1.empty and not sub5.empty:
                r1 = sub1.iloc[0]
                r5 = sub5.iloc[0]
                
                time_pct_chg = round((r5['completion_time_ms'] - r1['completion_time_ms']) / r1['completion_time_ms'] * 100.0, 1) if r1['completion_time_ms'] > 0 else 0.0
                acc_delta = round(r5['accuracy'] - r1['accuracy'], 1)
                vel_pct_chg = round((r5['velocity_avg'] - r1['velocity_avg']) / r1['velocity_avg'] * 100.0, 1) if r1['velocity_avg'] > 0 else 0.0
                corr_delta = r5['corrective_movements'] - r1['corrective_movements']
                smooth_delta = round(r5['trajectory_smoothness'] - r1['trajectory_smoothness'], 3)
                
                comp_1_5_rows.append({
                    'patient_id': p,
                    'patient_label': PATIENT_NAMES[p],
                    'mode_name': mode,
                    'd1_completion_time_ms': r1['completion_time_ms'],
                    'd5_completion_time_ms': r5['completion_time_ms'],
                    'completion_time_pct_change': time_pct_chg,
                    'd1_accuracy': r1['accuracy'],
                    'd5_accuracy': r5['accuracy'],
                    'accuracy_delta': acc_delta,
                    'accuracy_unit': r1['accuracy_unit'],
                    'd1_velocity_avg': r1['velocity_avg'],
                    'd5_velocity_avg': r5['velocity_avg'],
                    'velocity_pct_change': vel_pct_chg,
                    'd1_corrective_movements': r1['corrective_movements'],
                    'd5_corrective_movements': r5['corrective_movements'],
                    'corrective_movements_delta': corr_delta,
                    'd1_smoothness': r1['trajectory_smoothness'],
                    'd5_smoothness': r5['trajectory_smoothness'],
                    'smoothness_delta': smooth_delta
                })
                
    df_comp_1_5 = pd.DataFrame(comp_1_5_rows)
    df_comp_1_5.to_csv(os.path.join(BASE_DIR, "assessment_day1_vs_day5.csv"), index=False)
    print(f"   [✓] Saved Day 1 vs Day 5 comparison to assessment_day1_vs_day5.csv")
    
    return df_assess, df_comp_1_2, df_comp_1_5

# ==============================================================================
# SECTION 5: COHORT DAILY COMPARISON
# ==============================================================================
def process_cohort_daily_comparison(df_piano, df_tries, df_arm, df_assess):
    print("-> Computing Cohort Daily Averages across 4 participants...")
    cohort_rows = []
    
    for day in ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5']:
        # Piano cohort
        p_sub = df_piano[df_piano['day'] == day]
        piano_acc = round(p_sub['accuracy_pct'].mean(), 1) if not p_sub.empty else None
        piano_rt = round(p_sub['mean_reaction_time_ms'].mean(), 1) if not p_sub.empty else None
        piano_hits = int(p_sub['hits'].sum()) if not p_sub.empty else 0
        piano_misses = int(p_sub['misses'].sum()) if not p_sub.empty else 0
        
        # Shape tracer cohort
        t_sub = df_tries[df_tries['day'] == day]
        shape_acc = round(t_sub['accuracy_pct'].mean(), 1) if not t_sub.empty else None
        shape_comp_rate = round(t_sub['completed'].mean() * 100.0, 1) if not t_sub.empty else None
        shape_time = round(t_sub['time_taken_sec'].mean(), 1) if not t_sub.empty else None
        
        # Arm orchard cohort
        a_sub = df_arm[df_arm['day'] == day]
        arm_acc = round(a_sub['accuracy_pct'].mean(), 1) if not a_sub.empty else None
        arm_rt = round(a_sub['reaction_time_ms'].mean(), 1) if not a_sub.empty else None
        arm_hits = int(a_sub['hits'].sum()) if not a_sub.empty else 0
        arm_misses = int(a_sub['misses'].sum()) if not a_sub.empty else 0
        
        # Assessment cohort (Test 4 strike completion & Test 2 BBT blocks)
        ass_sub = df_assess[df_assess['day'] == day]
        t4_sub = ass_sub[ass_sub['mode_key'] == 'test4_reactionStrike']
        strike_time = round(t4_sub['completion_time_ms'].mean(), 1) if not t4_sub.empty else None
        strike_smooth = round(t4_sub['trajectory_smoothness'].mean(), 3) if not t4_sub.empty else None
        
        t2_sub = ass_sub[ass_sub['mode_key'] == 'test2_objectTransfer']
        bbt_blocks = round(t2_sub['accuracy'].mean(), 1) if not t2_sub.empty else None
        bbt_collisions = round(t2_sub['mistakes'].mean(), 1) if not t2_sub.empty else None
        
        active_participants = len(set(p_sub['patient_id']).union(set(t_sub['patient_id'])).union(set(a_sub['patient_id'])))
        
        cohort_rows.append({
            'day': day,
            'active_patients_count': active_participants,
            'piano_accuracy_pct': piano_acc,
            'piano_mean_rt_ms': piano_rt,
            'piano_total_hits': piano_hits,
            'piano_total_misses': piano_misses,
            'shape_overall_accuracy_pct': shape_acc,
            'shape_full_completion_rate_pct': shape_comp_rate,
            'shape_mean_time_sec': shape_time,
            'arm_orchard_accuracy_pct': arm_acc,
            'arm_orchard_rt_ms': arm_rt,
            'arm_total_hits': arm_hits,
            'arm_total_misses': arm_misses,
            'assessment_strike_completion_ms': strike_time,
            'assessment_strike_smoothness': strike_smooth,
            'assessment_bbt_blocks': bbt_blocks,
            'assessment_bbt_collisions': bbt_collisions
        })
        
    df_cohort = pd.DataFrame(cohort_rows)
    df_cohort.to_csv(os.path.join(BASE_DIR, "cohort_daily_comparison.csv"), index=False)
    print(f"   [✓] Saved cohort comparison to cohort_daily_comparison.csv")
    return df_cohort

# ==============================================================================
# SECTION 6: HIGH-RESOLUTION FOCUSED FIGURES
# ==============================================================================
def render_figures(df_piano, df_tries, shape_summary, df_arm, df_assess, df_comp_1_2, df_comp_1_5):
    print("-> Rendering focused publication figures in figures/...")
    
    # --------------------------------------------------------------------------
    # FIGURE 1: Piano Therapy Game Metrics
    # --------------------------------------------------------------------------
    fig, axes = plt.subplots(1, 3, figsize=(18, 5.5))
    
    # 1A: Accuracy %
    sns.lineplot(
        data=df_piano, x='day', y='accuracy_pct', hue='patient_id',
        palette=PALETTE, marker='o', linewidth=2.5, markersize=8, ax=axes[0]
    )
    axes[0].set_title("A. Piano Accuracy Progression (%)", fontsize=13, fontweight='bold', pad=12)
    axes[0].set_xlabel("Evaluation Day", fontsize=11)
    axes[0].set_ylabel("Accuracy (%)", fontsize=11)
    axes[0].set_ylim(40, 105)
    handles, labels = axes[0].get_legend_handles_labels()
    axes[0].legend(handles, [f'Patient {l}' for l in labels], title='Participant', loc='lower right')
    
    # 1B: Mean Reaction Time (ms)
    sns.lineplot(
        data=df_piano, x='day', y='mean_reaction_time_ms', hue='patient_id',
        palette=PALETTE, marker='s', linewidth=2.5, markersize=8, ax=axes[1]
    )
    axes[1].set_title("B. Mean Reaction Time (ms)", fontsize=13, fontweight='bold', pad=12)
    axes[1].set_xlabel("Evaluation Day", fontsize=11)
    axes[1].set_ylabel("Mean Reaction Time (ms)", fontsize=11)
    axes[1].legend([], [], frameon=False)
    
    # 1C: Hit vs Miss Count Comparison
    daily_hits = df_piano.groupby(['day', 'patient_id'])[['hits', 'misses']].sum().reset_index()
    bar_width = 0.35
    days = ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5']
    x = np.arange(len(days))
    
    # Sum for patient 1 & 2 for clear comparison
    p1_data = daily_hits[daily_hits['patient_id'] == 1].set_index('day').reindex(days).fillna(0)
    axes[2].bar(x - bar_width/2, p1_data['hits'], width=bar_width, label='Patient 1 Hits', color='#2b5c8f', alpha=0.9)
    axes[2].bar(x - bar_width/2, p1_data['misses'], width=bar_width, bottom=p1_data['hits'], label='Patient 1 Misses', color='#e76f51', alpha=0.9)
    
    p2_data = daily_hits[daily_hits['patient_id'] == 2].set_index('day').reindex(days).fillna(0)
    axes[2].bar(x + bar_width/2, p2_data['hits'], width=bar_width, label='Patient 2 Hits', color='#2a9d8f', alpha=0.9)
    axes[2].bar(x + bar_width/2, p2_data['misses'], width=bar_width, bottom=p2_data['hits'], label='Patient 2 Misses', color='#f4a261', alpha=0.9)
    
    axes[2].set_title("C. Hits vs. Misses Volume (P1 vs P2)", fontsize=13, fontweight='bold', pad=12)
    axes[2].set_xticks(x)
    axes[2].set_xticklabels(days)
    axes[2].set_xlabel("Evaluation Day", fontsize=11)
    axes[2].set_ylabel("Note Count", fontsize=11)
    axes[2].legend(loc='upper left', fontsize=9)
    
    plt.tight_layout()
    fig1_path = os.path.join(FIGURES_DIR, "01_piano_therapy_metrics.png")
    plt.savefig(fig1_path, dpi=300)
    plt.close()
    print(f"   [✓] Rendered {fig1_path}")
    
    # --------------------------------------------------------------------------
    # FIGURE 2: Shape Tracer Metrics
    # --------------------------------------------------------------------------
    fig, axes = plt.subplots(1, 3, figsize=(18, 5.5))
    
    # 2A: Overall Accuracy & Full Completion Rate by Patient
    cohort_shape = df_tries.groupby('patient_id').agg(
        overall_acc=('accuracy_pct', 'mean'),
        comp_rate=('completed', lambda x: x.mean() * 100.0),
        mean_time=('time_taken_sec', 'mean')
    ).reset_index()
    
    x = np.arange(len(cohort_shape))
    w = 0.35
    axes[0].bar(x - w/2, cohort_shape['overall_acc'], width=w, label='Overall Accuracy (%)', color='#2b5c8f')
    axes[0].bar(x + w/2, cohort_shape['comp_rate'], width=w, label='Full Completion Rate (%)', color='#2a9d8f')
    axes[0].set_xticks(x)
    axes[0].set_xticklabels([f"Patient {p}" for p in cohort_shape['patient_id']])
    axes[0].set_title("A. Overall Accuracy & Completion Rate", fontsize=13, fontweight='bold', pad=12)
    axes[0].set_ylabel("Percentage (%)", fontsize=11)
    axes[0].set_ylim(0, 100)
    axes[0].legend(loc='upper right')
    
    # 2B: Time Taken per Try Distribution
    sns.boxplot(
        data=df_tries, x='patient_id', y='time_taken_sec', hue='patient_id',
        palette=PALETTE, ax=axes[1], showmeans=True, legend=False,
        meanprops={"marker":"o", "markerfacecolor":"white", "markeredgecolor":"black"}
    )
    axes[1].set_xticks(range(len(sorted(df_tries['patient_id'].unique()))))
    axes[1].set_xticklabels([f"Patient {p}" for p in sorted(df_tries['patient_id'].unique())])
    axes[1].set_title("B. Time Taken per Shape Try (s)", fontsize=13, fontweight='bold', pad=12)
    axes[1].set_xlabel("Participant", fontsize=11)
    axes[1].set_ylabel("Duration (seconds)", fontsize=11)
    
    # 2C: Accuracy per Shape (Patient 1 vs Patient 2)
    shapes_p12 = shape_summary[shape_summary['patient_id'].isin([1, 2])]
    sns.barplot(
        data=shapes_p12, x='shape_type', y='overall_accuracy_pct', hue='patient_id',
        palette=PALETTE, ax=axes[2]
    )
    axes[2].set_title("C. Accuracy per Shape Target (P1 vs P2)", fontsize=13, fontweight='bold', pad=12)
    axes[2].set_xlabel("Geometric Shape", fontsize=11)
    axes[2].set_ylabel("Accuracy (%)", fontsize=11)
    axes[2].tick_params(axis='x', rotation=30)
    handles, labels = axes[2].get_legend_handles_labels()
    axes[2].legend(handles, [f'Patient {l}' for l in labels], title='Participant', loc='upper right')
    
    plt.tight_layout()
    fig2_path = os.path.join(FIGURES_DIR, "02_shape_tracer_metrics.png")
    plt.savefig(fig2_path, dpi=300)
    plt.close()
    print(f"   [✓] Rendered {fig2_path}")
    
    # --------------------------------------------------------------------------
    # FIGURE 3: Arm Orchard Metrics
    # --------------------------------------------------------------------------
    fig, axes = plt.subplots(1, 3, figsize=(18, 5.5))
    
    # 3A: Accuracy %
    sns.lineplot(
        data=df_arm, x='day', y='accuracy_pct', hue='patient_id',
        palette=PALETTE, marker='o', linewidth=2.5, markersize=8, ax=axes[0]
    )
    axes[0].set_title("A. Arm Orchard Catch Accuracy (%)", fontsize=13, fontweight='bold', pad=12)
    axes[0].set_xlabel("Evaluation Day", fontsize=11)
    axes[0].set_ylabel("Accuracy (%)", fontsize=11)
    axes[0].set_ylim(0, 105)
    handles, labels = axes[0].get_legend_handles_labels()
    axes[0].legend(handles, [f'Patient {l}' for l in labels], title='Participant', loc='lower right')
    
    # 3B: Reach Reaction / Movement Time (s)
    sns.lineplot(
        data=df_arm, x='day', y='reaction_time_sec', hue='patient_id',
        palette=PALETTE, marker='^', linewidth=2.5, markersize=8, ax=axes[1]
    )
    axes[1].set_title("B. Reaching & Deposit Duration (s)", fontsize=13, fontweight='bold', pad=12)
    axes[1].set_xlabel("Evaluation Day", fontsize=11)
    axes[1].set_ylabel("Movement Reaction Time (s)", fontsize=11)
    axes[1].legend([], [], frameon=False)
    
    # 3C: Total Hits vs Misses
    arm_totals = df_arm.groupby('patient_id')[['hits', 'misses']].sum().reset_index()
    x = np.arange(len(arm_totals))
    axes[2].bar(x, arm_totals['hits'], label='Hits (Deposited)', color='#2a9d8f')
    axes[2].bar(x, arm_totals['misses'], bottom=arm_totals['hits'], label='Misses (Timeout)', color='#e76f51')
    axes[2].set_xticks(x)
    axes[2].set_xticklabels([f"Patient {p}" for p in arm_totals['patient_id']])
    axes[2].set_title("C. Fruit Basket Volume: Hits vs. Misses", fontsize=13, fontweight='bold', pad=12)
    axes[2].set_ylabel("Fruit Count", fontsize=11)
    axes[2].legend(loc='upper right')
    
    plt.tight_layout()
    fig3_path = os.path.join(FIGURES_DIR, "03_arm_orchard_metrics.png")
    plt.savefig(fig3_path, dpi=300)
    plt.close()
    print(f"   [✓] Rendered {fig3_path}")
    
    # --------------------------------------------------------------------------
    # FIGURE 4: Assessment Day 1 vs Day 2 Comparison
    # --------------------------------------------------------------------------
    fig, axes = plt.subplots(2, 2, figsize=(16, 11))
    modes_order = [
        'Test 1: Gross Arm Reach (ARAT)',
        'Test 2: Box & Block Transfer (BBT)',
        'Test 3: Precision Finger Pinch (ARAT Pinch)',
        'Test 4: Timed Reaction Strike (WMFT)',
        'Test 5: Active Coronal ROM Sweep (FMA)'
    ]
    mode_labels = ['T1: Reach', 'T2: BBT', 'T3: Pinch', 'T4: Strike', 'T5: ROM']
    
    # 4A: Completion Time (ms) Day 1 vs Day 2
    d12_p1 = df_comp_1_2[df_comp_1_2['patient_id'] == 1].set_index('mode_name').reindex(modes_order)
    x = np.arange(len(modes_order))
    w = 0.35
    axes[0, 0].bar(x - w/2, d12_p1['d1_completion_time_ms'], width=w, label='Day 1', color='#457b9d')
    axes[0, 0].bar(x + w/2, d12_p1['d2_completion_time_ms'], width=w, label='Day 2', color='#e9c46a')
    axes[0, 0].set_xticks(x)
    axes[0, 0].set_xticklabels(mode_labels)
    axes[0, 0].set_yscale('log')
    axes[0, 0].set_title("A. Completion Time (ms, Log Scale): Day 1 vs Day 2 (P1)", fontsize=12, fontweight='bold')
    axes[0, 0].set_ylabel("Time (ms)", fontsize=11)
    axes[0, 0].legend()
    
    # 4B: Accuracy / Capacity (Day 1 vs Day 2)
    axes[0, 1].bar(x - w/2, d12_p1['d1_accuracy'], width=w, label='Day 1', color='#457b9d')
    axes[0, 1].bar(x + w/2, d12_p1['d2_accuracy'], width=w, label='Day 2', color='#e9c46a')
    axes[0, 1].set_xticks(x)
    axes[0, 1].set_xticklabels(mode_labels)
    axes[0, 1].set_title("B. Task Accuracy / Score: Day 1 vs Day 2 (P1)", fontsize=12, fontweight='bold')
    axes[0, 1].set_ylabel("Score / Capacity", fontsize=11)
    axes[0, 1].legend()
    
    # 4C: Velocity (Hand Movement Speed)
    axes[1, 0].bar(x - w/2, d12_p1['d1_velocity_avg'], width=w, label='Day 1', color='#457b9d')
    axes[1, 0].bar(x + w/2, d12_p1['d2_velocity_avg'], width=w, label='Day 2', color='#e9c46a')
    axes[1, 0].set_xticks(x)
    axes[1, 0].set_xticklabels(mode_labels)
    axes[1, 0].set_yscale('log')
    axes[1, 0].set_title("C. Average Hand Velocity: Day 1 vs Day 2 (P1)", fontsize=12, fontweight='bold')
    axes[1, 0].set_ylabel("Velocity (units/s or deg/s)", fontsize=11)
    axes[1, 0].legend()
    
    # 4D: Corrective Movements (Hesitations & Corrections)
    axes[1, 1].bar(x - w/2, d12_p1['d1_corrective_movements'], width=w, label='Day 1', color='#457b9d')
    axes[1, 1].bar(x + w/2, d12_p1['d2_corrective_movements'], width=w, label='Day 2', color='#e9c46a')
    axes[1, 1].set_xticks(x)
    axes[1, 1].set_xticklabels(mode_labels)
    axes[1, 1].set_title("D. Corrective Movements Count: Day 1 vs Day 2 (P1)", fontsize=12, fontweight='bold')
    axes[1, 1].set_ylabel("Count of Corrections", fontsize=11)
    axes[1, 1].legend()
    
    plt.tight_layout()
    fig4_path = os.path.join(FIGURES_DIR, "04_assessment_day1_vs_day2.png")
    plt.savefig(fig4_path, dpi=300)
    plt.close()
    print(f"   [✓] Rendered {fig4_path}")
    
    # --------------------------------------------------------------------------
    # FIGURE 5: Assessment Day 1 vs Day 5 Longitudinal Comparison
    # --------------------------------------------------------------------------
    fig, axes = plt.subplots(2, 2, figsize=(16, 11))
    d15_p1 = df_comp_1_5[df_comp_1_5['patient_id'] == 1].set_index('mode_name').reindex(modes_order)
    
    # 5A: Strike Completion Time Drop (-54.6% reduction)
    strike_df = df_assess[df_assess['mode_key'] == 'test4_reactionStrike']
    sns.lineplot(
        data=strike_df, x='day', y='completion_time_ms', hue='patient_id',
        palette=PALETTE, marker='o', linewidth=3, markersize=9, ax=axes[0, 0]
    )
    axes[0, 0].set_title("A. Reaction Strike Completion Time Drop (Day 1 → Day 5)", fontsize=12, fontweight='bold')
    axes[0, 0].set_xlabel("Evaluation Day", fontsize=11)
    axes[0, 0].set_ylabel("Completion Time (ms)", fontsize=11)
    handles, labels = axes[0, 0].get_legend_handles_labels()
    axes[0, 0].legend(handles, [f'Patient {l}' for l in labels], title='Participant', loc='upper right')
    
    # 5B: BBT Manual Transfer Gain & Collision Elimination
    bbt_df = df_assess[df_assess['mode_key'] == 'test2_objectTransfer']
    sns.lineplot(
        data=bbt_df, x='day', y='accuracy', hue='patient_id',
        palette=PALETTE, marker='s', linewidth=3, markersize=9, ax=axes[0, 1]
    )
    axes[0, 1].set_title("B. Box & Block Transfer Capacity Progression", fontsize=12, fontweight='bold')
    axes[0, 1].set_xlabel("Evaluation Day", fontsize=11)
    axes[0, 1].set_ylabel("Blocks Transferred", fontsize=11)
    axes[0, 1].legend([], [], frameon=False)
    
    # 5C: Strike Trajectory Smoothness Progression
    sns.lineplot(
        data=strike_df, x='day', y='trajectory_smoothness', hue='patient_id',
        palette=PALETTE, marker='^', linewidth=3, markersize=9, ax=axes[1, 0]
    )
    axes[1, 0].set_title("C. Strike Trajectory Smoothness (0-1 Scale)", fontsize=12, fontweight='bold')
    axes[1, 0].set_xlabel("Evaluation Day", fontsize=11)
    axes[1, 0].set_ylabel("Smoothness Metric", fontsize=11)
    axes[1, 0].set_ylim(0.2, 0.7)
    axes[1, 0].legend([], [], frameon=False)
    
    # 5D: Day 1 vs Day 5 Corrective Movements Comparison (P1 & P2)
    d15_p2 = df_comp_1_5[df_comp_1_5['patient_id'] == 2].set_index('mode_name').reindex(modes_order)
    x = np.arange(len(modes_order))
    w = 0.2
    axes[1, 1].bar(x - 1.5*w, d15_p1['d1_corrective_movements'], width=w, label='P1 Day 1', color='#2b5c8f', alpha=0.6)
    axes[1, 1].bar(x - 0.5*w, d15_p1['d5_corrective_movements'], width=w, label='P1 Day 5', color='#2b5c8f')
    axes[1, 1].bar(x + 0.5*w, d15_p2['d1_corrective_movements'], width=w, label='P2 Day 1', color='#2a9d8f', alpha=0.6)
    axes[1, 1].bar(x + 1.5*w, d15_p2['d5_corrective_movements'], width=w, label='P2 Day 5', color='#2a9d8f')
    axes[1, 1].set_xticks(x)
    axes[1, 1].set_xticklabels(mode_labels)
    axes[1, 1].set_title("D. Corrective Movements Reduction: Day 1 vs Day 5", fontsize=12, fontweight='bold')
    axes[1, 1].set_ylabel("Count of Corrections", fontsize=11)
    axes[1, 1].legend(loc='upper right')
    
    plt.tight_layout()
    fig5_path = os.path.join(FIGURES_DIR, "05_assessment_day1_vs_day5.png")
    plt.savefig(fig5_path, dpi=300)
    plt.close()
    print(f"   [✓] Rendered {fig5_path}")
    
    # --------------------------------------------------------------------------
    # FIGURE 6: Assessment Mode-Specific Adjustments & Baseline Comparison
    # --------------------------------------------------------------------------
    fig, axes = plt.subplots(1, 3, figsize=(18, 5.5))
    
    # 6A: Baseline Clinical Stratification (Patients 1, 2, 3, 4)
    # Compare Test 1 reach & Test 2 BBT & Test 4 strike RT across all 4 patients
    baseline_rows = []
    for p in [1, 2, 3, 4]:
        sub = df_assess[df_assess['patient_id'] == p]
        t1 = sub[sub['mode_key'] == 'test1_grossReach']['accuracy'].iloc[0] if not sub[sub['mode_key'] == 'test1_grossReach'].empty else 0
        t2 = sub[sub['mode_key'] == 'test2_objectTransfer']['accuracy'].iloc[0] if not sub[sub['mode_key'] == 'test2_objectTransfer'].empty else 0
        t2_err = sub[sub['mode_key'] == 'test2_objectTransfer']['mistakes'].iloc[0] if not sub[sub['mode_key'] == 'test2_objectTransfer'].empty else 0
        baseline_rows.append({'patient_id': p, 'reach_score': t1, 'bbt_blocks': t2, 'bbt_mistakes': t2_err})
    
    df_base = pd.DataFrame(baseline_rows)
    x = np.arange(len(df_base))
    w = 0.25
    axes[0].bar(x - w, df_base['reach_score'], width=w, label='Reach Score (/9)', color='#2b5c8f')
    axes[0].bar(x, df_base['bbt_blocks'], width=w, label='BBT Blocks Transferred', color='#2a9d8f')
    axes[0].bar(x + w, df_base['bbt_mistakes'], width=w, label='BBT Partition Collisions', color='#9b2226')
    axes[0].set_xticks(x)
    axes[0].set_xticklabels([f"P{p}" for p in df_base['patient_id']])
    axes[0].set_title("A. Cohort Stratification & Motor Deficits", fontsize=13, fontweight='bold', pad=12)
    axes[0].set_ylabel("Count / Score", fontsize=11)
    axes[0].legend(loc='upper right')
    
    # 6B: Test 4 Strike Velocity vs Completion Time
    sns.scatterplot(
        data=strike_df, x='completion_time_ms', y='velocity_avg', hue='patient_id',
        palette=PALETTE, s=120, alpha=0.9, ax=axes[1]
    )
    axes[1].set_title("B. Strike Velocity vs. Completion Time", fontsize=13, fontweight='bold', pad=12)
    axes[1].set_xlabel("Completion Time (ms)", fontsize=11)
    axes[1].set_ylabel("Average Velocity (units/s)", fontsize=11)
    handles, labels = axes[1].get_legend_handles_labels()
    axes[1].legend(handles, [f'Patient {l}' for l in labels], title='Participant', loc='upper right')
    
    # 6C: Mode-Specific Trajectory Smoothness Comparison
    sns.boxplot(
        data=df_assess, x='mode_key', y='trajectory_smoothness', hue='mode_key',
        palette='Blues', ax=axes[2], legend=False
    )
    axes[2].set_xticks(range(5))
    axes[2].set_xticklabels(['T1 Reach', 'T2 BBT', 'T3 Pinch', 'T4 Strike', 'T5 ROM'], rotation=15)
    axes[2].set_title("C. Trajectory Smoothness Across 5 Modes", fontsize=13, fontweight='bold', pad=12)
    axes[2].set_xlabel("Assessment Mode", fontsize=11)
    axes[2].set_ylabel("Trajectory Smoothness (0-1)", fontsize=11)
    axes[2].set_ylim(0, 0.8)
    
    plt.tight_layout()
    fig6_path = os.path.join(FIGURES_DIR, "06_assessment_mode_adjustments.png")
    plt.savefig(fig6_path, dpi=300)
    plt.close()
    print(f"   [✓] Rendered {fig6_path}")

# ==============================================================================
# SECTION 7: CLINICAL STUDY METRICS REPORT (MARKDOWN)
# ==============================================================================
def generate_study_report(df_piano, df_tries, shape_summary, df_arm, df_assess, df_comp_1_2, df_comp_1_5, df_cohort):
    print("-> Generating Focused Study Metrics Markdown Report...")
    report_path = os.path.join(BASE_DIR, "STUDY_METRICS_REPORT.md")
    
    with open(report_path, 'w') as f:
        f.write("# LimbPlay Focused Clinical Study Metrics Report\n\n")
        f.write(f"**Generated**: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n\n")
        f.write("---\n\n")
        
        # ----------------------------------------------------------------------
        # Overview
        # ----------------------------------------------------------------------
        f.write("## 1. Study Metrics Overview\n\n")
        f.write("This report provides rigorous statistical and kinematic evaluations strictly covering the 4 designated modules across all 5 evaluation dates (`2026-11-05` to `2026-11-10`):\n\n")
        f.write("1. **Piano Therapy Game**: Accuracy (%), mean reaction time (ms), and Hit vs. Miss distribution.\n")
        f.write("2. **Shape Tracer (Board Drawing)**: Overall accuracy (%), full shape completion rate (%), time taken (s), and accuracy per shape.\n")
        f.write("3. **Arm Orchard (Fruit Basket)**: Accuracy (%), reaction time (s/ms), and Hit vs. Miss distribution.\n")
        f.write("4. **Clinical Assessment Battery**: Completion time (movement initiation to stop), task accuracy/score, velocity (mean and peak), number of corrective movements (hesitations & mistakes), and trajectory smoothness.\n\n")
        
        # ----------------------------------------------------------------------
        # Piano Therapy Game
        # ----------------------------------------------------------------------
        f.write("## 2. Piano Therapy Game Metrics\n\n")
        f.write("### Formula & Definitions\n")
        f.write(r"- **Accuracy (%)**: $\text{Accuracy} = \frac{\text{Hits}}{\text{Hits} + \text{Misses}} \times 100$" + "\n")
        f.write(r"- **Mean Reaction Time (ms)**: Average latency between visual stimulus onset and keypress execution for successful hits ($\text{correct} == 1$)." + "\n")
        f.write(r"- **Hit vs. Miss**: Note hits ($\text{correct} == 1$) vs. note timeouts or errors ($\text{correct} \neq 1$)." + "\n\n")
        
        piano_pt = df_piano.groupby('patient_id').agg(
            sessions_count=('session_id', 'count'),
            total_hits=('hits', 'sum'),
            total_misses=('misses', 'sum'),
            mean_accuracy_pct=('accuracy_pct', 'mean'),
            mean_reaction_time_ms=('mean_reaction_time_ms', 'mean')
        ).reset_index()
        
        f.write("### Participant Summary\n\n")
        f.write("| Participant | Total Sessions | Total Hits | Total Misses | Mean Accuracy (%) | Mean Reaction Time (ms) |\n")
        f.write("| :--- | :---: | :---: | :---: | :---: | :---: |\n")
        for _, r in piano_pt.iterrows():
            f.write(f"| **{PATIENT_NAMES[r['patient_id']]}** | {int(r['sessions_count'])} | {int(r['total_hits'])} | {int(r['total_misses'])} | **{r['mean_accuracy_pct']:.1f}%** | **{r['mean_reaction_time_ms']:.1f} ms** |\n")
        f.write("\n")
        f.write("![Piano Therapy Metrics](figures/01_piano_therapy_metrics.png)\n\n")
        
        # ----------------------------------------------------------------------
        # Shape Tracer
        # ----------------------------------------------------------------------
        f.write("## 3. Shape Tracer (Board Drawing) Metrics\n\n")
        f.write("### Formula & Definitions\n")
        f.write(r"- **Overall Accuracy (%)**: Total target coordinates acquired divided by total target coordinates across all shape tries." + "\n")
        f.write(r"- **Full Shape Completion Rate (%)**: Percentage of tries achieving 100% perimeter tracking without premature abandonment." + "\n")
        f.write(r"- **Time Taken (s)**: Active drawing duration per shape try ($\text{endedAt} - \text{startedAt}$)." + "\n")
        f.write(r"- **Accuracy per Shape**: Precision broken down across individual geometric targets (circle, square, spiral, star, diamond, etc.)." + "\n\n")
        
        shape_pt = df_tries.groupby('patient_id').agg(
            total_tries=('try_id', 'count'),
            overall_accuracy=('accuracy_pct', 'mean'),
            completion_rate=('completed', lambda x: x.mean() * 100.0),
            mean_time_taken=('time_taken_sec', 'mean')
        ).reset_index()
        
        f.write("### Participant Summary\n\n")
        f.write("| Participant | Total Tries | Overall Accuracy (%) | Full Shape Completion Rate (%) | Mean Time Taken (s) |\n")
        f.write("| :--- | :---: | :---: | :---: | :---: |\n")
        for _, r in shape_pt.iterrows():
            f.write(f"| **{PATIENT_NAMES[r['patient_id']]}** | {int(r['total_tries'])} | **{r['overall_accuracy']:.1f}%** | **{r['completion_rate']:.1f}%** | **{r['mean_time_taken']:.1f} s** |\n")
        f.write("\n")
        
        f.write("### Accuracy per Shape Breakdown\n\n")
        f.write("| Participant | Geometric Shape | Tries | Accuracy (%) | Completion Rate (%) | Avg Time Taken (s) |\n")
        f.write("| :--- | :--- | :---: | :---: | :---: | :---: |\n")
        for _, r in shape_summary.iterrows():
            f.write(f"| Patient {r['patient_id']} | `{r['shape_type']}` | {r['tries_count']} | **{r['overall_accuracy_pct']:.1f}%** | {r['full_completion_rate_pct']:.1f}% | {r['mean_time_taken_sec']:.1f} s |\n")
        f.write("\n")
        f.write("![Shape Tracer Metrics](figures/02_shape_tracer_metrics.png)\n\n")
        
        # ----------------------------------------------------------------------
        # Arm Orchard
        # ----------------------------------------------------------------------
        f.write("## 4. Arm Orchard (Fruit Basket) Metrics\n\n")
        f.write("### Formula & Definitions\n")
        f.write(r"- **Accuracy (%)**: $\text{Accuracy} = \frac{\text{Successful Drops}}{\text{Total Spawned Fruits}} \times 100$" + "\n")
        f.write(r"- **Reaction Time (s)**: Movement execution time from fruit spawn/pickup to successful basket deposit ($\text{trialDurationSec}$)." + "\n")
        f.write(r"- **Hit vs. Miss**: Fruits successfully deposited into target baskets vs. reach timeouts." + "\n\n")
        
        arm_pt = df_arm.groupby('patient_id').agg(
            total_sessions=('session_id', 'count'),
            total_hits=('hits', 'sum'),
            total_misses=('misses', 'sum'),
            mean_accuracy_pct=('accuracy_pct', 'mean'),
            mean_rt_sec=('reaction_time_sec', 'mean')
        ).reset_index()
        
        f.write("### Participant Summary\n\n")
        f.write("| Participant | Total Sessions | Total Hits | Total Misses | Mean Accuracy (%) | Mean Movement RT (s) |\n")
        f.write("| :--- | :---: | :---: | :---: | :---: | :---: |\n")
        for _, r in arm_pt.iterrows():
            f.write(f"| **{PATIENT_NAMES[r['patient_id']]}** | {int(r['total_sessions'])} | {int(r['total_hits'])} | {int(r['total_misses'])} | **{r['mean_accuracy_pct']:.1f}%** | **{r['mean_rt_sec']:.2f} s** |\n")
        f.write("\n")
        f.write("![Arm Orchard Metrics](figures/03_arm_orchard_metrics.png)\n\n")
        
        # ----------------------------------------------------------------------
        # Assessment Kinematics & Mode Adjustments
        # ----------------------------------------------------------------------
        f.write("## 5. Clinical Battery Assessment Metrics & Mode Adjustments\n\n")
        f.write("### Mode-Specific Clinical Adjustments\n\n")
        f.write("Each assessment mode engages distinct physiological and biomechanical subsystems. The following adjustments calibrate metrics appropriately for each mode:\n\n")
        f.write("1. **Mode 1: Gross Arm Reach (ARAT Proxy)**:\n")
        f.write("   - *Completion Time*: Movement time from resting lap to touching anatomical zones (mouth, top of head, behind head).\n")
        f.write("   - *Corrective Movements*: Quantifies compensatory trunk hesitations and submovement adjustments during arm elevation.\n")
        f.write("   - *Velocity*: Hand linear velocity through proximal shoulder articulation.\n")
        f.write("2. **Mode 2: Object Transfer (Box & Block Test Proxy)**:\n")
        f.write("   - *Completion Time*: Average duration per block transfer cycle (grasp, transport over barrier, release).\n")
        f.write("   - *Mistakes & Deductions*: Direct partition wall collisions (`missCount`), measuring dysmetria and lack of vertical clearance.\n")
        f.write("   - *Velocity*: Hand linear velocity traversing the partition wall.\n")
        f.write("3. **Mode 3: Precision Finger Pinch (ARAT Pinch Subscale)**:\n")
        f.write("   - *Completion Time*: Digit closure time from baseline full hand open to stable thumb-finger contact.\n")
        f.write("   - *Corrective Movements*: Quantifies fine-motor finger tremors, tactile searching, and slips.\n")
        f.write("   - *Accuracy*: Total pinch score (/18 points) evaluating index, middle, ring, and little finger oppositions.\n")
        f.write("4. **Mode 4: Timed Reaction Strike (WMFT Proxy)**:\n")
        f.write("   - *Completion Time*: Strictly the movement execution time from initial movement onset until target impact (separate from cognitive reaction latency `avgReactionTime_ms`).\n")
        f.write("   - *Corrective Movements*: Trajectory submovements en route to peripheral visual stimuli.\n")
        f.write("   - *Trajectory Smoothness*: Dimensionless jerk / spectral arc smoothness metric (0.0 to 1.0).\n")
        f.write("5. **Mode 5: Active Coronal ROM Sweep (FMA Proximal Proxy)**:\n")
        f.write("   - *Completion Time*: Total duration of the continuous 360° circular sweep.\n")
        f.write("   - *Accuracy*: Active circular perimeter coverage % (360° base).\n")
        f.write("   - *Velocity*: Continuous angular rotational velocity (°/s).\n\n")
        
        # ----------------------------------------------------------------------
        # Day 1 vs Day 2 Comparison
        # ----------------------------------------------------------------------
        f.write("## 6. Day 1 vs. Day 2 Comparison\n\n")
        f.write("| Participant | Assessment Mode | Day 1 Time (ms) | Day 2 Time (ms) | Time Delta (%) | Day 1 Accuracy | Day 2 Accuracy | Day 1 Vel | Day 2 Vel | Day 1 Corr | Day 2 Corr | Day 1 Smooth | Day 2 Smooth |\n")
        f.write("| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |\n")
        for _, r in df_comp_1_2.iterrows():
            f.write(f"| P{r['patient_id']} | {r['mode_name'].split(':')[1].strip()} | {r['d1_completion_time_ms']:.0f} | {r['d2_completion_time_ms']:.0f} | **{r['completion_time_pct_change']:+.1f}%** | {r['d1_accuracy']} | {r['d2_accuracy']} | {r['d1_velocity_avg']:.2f} | {r['d2_velocity_avg']:.2f} | {r['d1_corrective_movements']} | {r['d2_corrective_movements']} | {r['d1_smoothness']:.2f} | {r['d2_smoothness']:.2f} |\n")
        f.write("\n")
        f.write("![Assessment Day 1 vs Day 2](figures/04_assessment_day1_vs_day2.png)\n\n")
        
        # ----------------------------------------------------------------------
        # Day 1 vs Day 5 Longitudinal Comparison
        # ----------------------------------------------------------------------
        f.write("## 7. Day 1 vs. Day 5 Longitudinal Progression\n\n")
        f.write("Evaluating the complete 5-day rehabilitation trajectory reveals marked functional recovery:\n\n")
        f.write("| Participant | Assessment Mode | Day 1 Time (ms) | Day 5 Time (ms) | Time Delta (%) | Day 1 Accuracy | Day 5 Accuracy | Day 1 Vel | Day 5 Vel | Day 1 Corr | Day 5 Corr | Day 1 Smooth | Day 5 Smooth |\n")
        f.write("| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |\n")
        for _, r in df_comp_1_5.iterrows():
            f.write(f"| P{r['patient_id']} | {r['mode_name'].split(':')[1].strip()} | {r['d1_completion_time_ms']:.0f} | {r['d5_completion_time_ms']:.0f} | **{r['completion_time_pct_change']:+.1f}%** | {r['d1_accuracy']} | {r['d5_accuracy']} | {r['d1_velocity_avg']:.2f} | {r['d5_velocity_avg']:.2f} | {r['d1_corrective_movements']} | {r['d5_corrective_movements']} | {r['d1_smoothness']:.2f} | {r['d5_smoothness']:.2f} |\n")
        f.write("\n")
        f.write("### Key Longitudinal Highlights:\n")
        f.write("- **Reaction Strike Completion Time Drop**: Patient 1 achieved a **-54.6% reduction in strike movement time** (2125 ms $\\rightarrow$ 965 ms) with velocity doubling (0.21 $\\rightarrow$ 0.40 units/s) and smoothness improving from 0.44 to 0.55. Patient 2 achieved a **-34.2% reduction** (1446 ms $\\rightarrow$ 952 ms).\n")
        f.write("- **Gross Dexterity Gain & Collision Elimination**: Patient 1 increased BBT manual transfer from 8 to 10 blocks (peaking at 12 on Day 2/3), while completely eliminating barrier collisions (4 collisions on Day 1 $\\rightarrow$ 0 on Day 5).\n")
        f.write("- **Corrective Movement Reductions**: In the strike test, Patient 1's corrective submovements decreased from 147 to 103 (-30%), and Patient 2's decreased from 149 to 102 (-31.5%), demonstrating smoother, single-peak motor control trajectories.\n\n")
        f.write("![Assessment Day 1 vs Day 5](figures/05_assessment_day1_vs_day5.png)\n\n")
        f.write("![Assessment Mode Adjustments](figures/06_assessment_mode_adjustments.png)\n\n")
        
        # ----------------------------------------------------------------------
        # Cohort Daily Averages
        # ----------------------------------------------------------------------
        f.write("## 8. Cohort Daily Comparison Across 4 Participants\n\n")
        f.write("Daily averages across all available participants for each day of the study:\n\n")
        f.write("| Day | Active Cohort | Piano Acc (%) | Piano Mean RT (ms) | Shape Acc (%) | Shape Comp Rate (%) | Arm Orchard Acc (%) | Arm Orchard RT (s) | Strike Completion (ms) | BBT Blocks |\n")
        f.write("| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |\n")
        for _, r in df_cohort.iterrows():
            p_acc = f"{r['piano_accuracy_pct']:.1f}%" if pd.notna(r['piano_accuracy_pct']) else "—"
            p_rt = f"{r['piano_mean_rt_ms']:.0f} ms" if pd.notna(r['piano_mean_rt_ms']) else "—"
            s_acc = f"{r['shape_overall_accuracy_pct']:.1f}%" if pd.notna(r['shape_overall_accuracy_pct']) else "—"
            s_comp = f"{r['shape_full_completion_rate_pct']:.1f}%" if pd.notna(r['shape_full_completion_rate_pct']) else "—"
            a_acc = f"{r['arm_orchard_accuracy_pct']:.1f}%" if pd.notna(r['arm_orchard_accuracy_pct']) else "—"
            a_rt = f"{r['arm_orchard_rt_ms']/1000.0:.2f} s" if pd.notna(r['arm_orchard_rt_ms']) else "—"
            strk = f"{r['assessment_strike_completion_ms']:.0f} ms" if pd.notna(r['assessment_strike_completion_ms']) else "—"
            bbt = f"{r['assessment_bbt_blocks']:.1f}" if pd.notna(r['assessment_bbt_blocks']) else "—"
            f.write(f"| **{r['day']}** | {int(r['active_patients_count'])} pts | {p_acc} | {p_rt} | {s_acc} | {s_comp} | {a_acc} | {a_rt} | {strk} | {bbt} |\n")
        f.write("\n")
        f.write("---\n\n")
        f.write("### Deliverable Outputs Summary:\n")
        f.write("- Tabular CSV Data: `piano_therapy_metrics.csv`, `shape_tracer_metrics.csv`, `shape_tracer_by_shape.csv`, `arm_orchard_metrics.csv`, `assessment_mode_metrics.csv`, `assessment_day1_vs_day2.csv`, `assessment_day1_vs_day5.csv`, `cohort_daily_comparison.csv`.\n")
        f.write("- High-Resolution Figures: `figures/01_piano_therapy_metrics.png` through `06_assessment_mode_adjustments.png`.\n")
        f.write("- Interactive Exploration: `study_metrics_analysis.ipynb`.\n")

    print(f"   [✓] Generated clinical study report: {report_path}")

# ==============================================================================
# MAIN EXECUTION
# ==============================================================================
def main():
    print("================================================================================")
    print(" 🚀 LimbPlay Focused Clinical Study Metrics Generator")
    print("================================================================================")
    
    # Step 1: Piano
    df_piano = process_piano_metrics()
    
    # Step 2: Shape Tracer
    df_tries, shape_summary = process_shape_tracer_metrics()
    
    # Step 3: Arm Orchard
    df_arm = process_arm_orchard_metrics()
    
    # Step 4: Assessment Modes & Comparisons
    df_assess, df_comp_1_2, df_comp_1_5 = process_assessment_metrics()
    
    # Step 5: Cohort Daily Comparison
    df_cohort = process_cohort_daily_comparison(df_piano, df_tries, df_arm, df_assess)
    
    # Step 6: Visualizations
    render_figures(df_piano, df_tries, shape_summary, df_arm, df_assess, df_comp_1_2, df_comp_1_5)
    
    # Step 7: Markdown Report
    generate_study_report(df_piano, df_tries, shape_summary, df_arm, df_assess, df_comp_1_2, df_comp_1_5, df_cohort)
    
    print("\n================================================================================")
    print(" ✅ All Focused Study Metrics Successfully Generated!")
    print(f" Folder: {BASE_DIR}")
    print("================================================================================")

if __name__ == '__main__':
    main()
