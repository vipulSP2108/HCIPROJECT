#!/bin/bash
# ==============================================================================
# LimbPlay Focused Study Metrics Runner
# ==============================================================================
# Usage:
#   bash study_metrics/run_metrics.sh
# ==============================================================================

set -e

DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" >/dev/null 2>&1 && pwd )"

echo "================================================================================"
echo " 🚀 Generating LimbPlay Focused Study Metrics"
echo "================================================================================"

python3 "$DIR/generate_study_metrics.py"

if command -v jupyter &> /dev/null; then
    echo "▶ Updating Jupyter Notebook study_metrics_analysis.ipynb..."
    cd "$DIR" && jupyter nbconvert --to notebook --execute study_metrics_analysis.ipynb --inplace
    echo " [✓] study_metrics_analysis.ipynb updated."
fi

echo "================================================================================"
echo " ✅ Successfully Generated All Study Metrics in: $DIR"
echo "================================================================================"

