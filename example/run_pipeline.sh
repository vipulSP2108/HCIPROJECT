#!/bin/bash
# ==============================================================================
# LimbPlay End-to-End Clinical Study Pipeline Runner
# ==============================================================================
# Usage:
#   bash example/run_pipeline.sh
#
# Steps:
#   1. Fetch and update daily study records from MongoDB -> example/1,2,3,4
#   2. Compute clinical and kinematic aggregations across all 5 evaluation days
#   3. Synthesize publication-ready figures, CSV metrics tables & Markdown Report
#   4. Execute and update the interactive Jupyter Analysis Notebook
# ==============================================================================

set -e

DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" >/dev/null 2>&1 && pwd )"
ROOT_DIR="$(dirname "$DIR")"

# Ensure Node 18+ is on PATH
if [ -d "$HOME/.nvm/versions/node/v18.20.5/bin" ]; then
    export PATH="$HOME/.nvm/versions/node/v18.20.5/bin:$PATH"
fi

echo "================================================================================"
echo " 🚀 LimbPlay End-to-End Clinical Study Pipeline"
echo "================================================================================"

echo ""
echo "▶ STEP 1: Fetching & updating latest patient session data from MongoDB..."
node "$DIR/export_daily_data.js"

echo ""
echo "▶ STEP 2: Running multi-day clinical & kinematic statistical analysis engine..."
python3 "$DIR/analyze_clinical_study.py"

echo ""
echo "▶ STEP 3: Executing & updating interactive Jupyter Notebook..."
if command -v jupyter &> /dev/null; then
    jupyter nbconvert --to notebook --execute "$DIR/clinical_study_analysis.ipynb" --inplace
    echo " [✓] clinical_study_analysis.ipynb executed and updated."
else
    echo " [!] jupyter command not found, skipping notebook execution."
fi

echo ""
echo "▶ STEP 4: Updating focused study metrics folder (study_metrics/)..."
if [ -f "$ROOT_DIR/study_metrics/run_metrics.sh" ]; then
    bash "$ROOT_DIR/study_metrics/run_metrics.sh"
fi

echo ""
echo "================================================================================"
echo " ✅ Pipeline Execution Successfully Completed!"
echo " Outputs available at:"
echo "   - Focused Study Metrics: study_metrics/ (and example/study_metrics)"
echo "   - Interactive Notebook : study_metrics/study_metrics_analysis.ipynb"
echo "   - Focused Report       : study_metrics/STUDY_METRICS_REPORT.md"
echo "   - General Analysis     : example/analysis_outputs/ & clinical_study_analysis.ipynb"
echo "================================================================================"

