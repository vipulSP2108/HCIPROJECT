import React from "react";
import AssessmentTopBar from "../AssessmentTopBar";
import { CLINICAL_TESTS } from "../constants/clinicalTestBattery";
import { downloadTrackBMatrixCSV, downloadTrackBMatrixJSON } from "../utils/exportClinicalMatrix";
import { saveMatrixFilesToServer } from "../../../services/assessmentService";

export default function ClinicalSummaryScreen({
  assessmentId,
  activeArm = "Left",
  results = {},
  saving = false,
  saveError = "",
  handleSaveAndReturn,
  onReviewRetry,
}) {
  const totalPoints = CLINICAL_TESTS.reduce((s, t) => s + (results[t.id]?.score || 0), 0);

  return (
    <div className="min-h-screen bg-[#F4F7FE] dark:bg-black text-gray-900 dark:text-gray-100 flex flex-col items-center w-full">
      <AssessmentTopBar
        title="Clinical Battery Complete"
        subtitle={`Captured biomechanical metrics for ${activeArm} arm`}
        backLabel="Assessment Hub"
        backPath={assessmentId ? `/assessment/run/${assessmentId}` : "/patient/dashboard"}
      />

      <div className="w-full max-w-2xl px-4 sm:px-6 mb-12">
        <div className="bg-white dark:bg-gray-900 rounded-3xl shadow-premium border border-gray-150 dark:border-gray-800 p-8 sm:p-10 text-center transition-all">
          <span className="text-5xl block mb-2">🎉</span>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white mb-1">
            Clinical Battery Complete!
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
            Standardised biomechanical metrics captured for {activeArm} arm.
          </p>

          <div className="w-32 h-32 rounded-full border-4 border-emerald-500 bg-emerald-50 dark:bg-emerald-900/30 flex flex-col items-center justify-center mx-auto mb-4 text-emerald-600 dark:text-emerald-400">
            <span className="text-3xl font-black leading-none">{typeof totalPoints === "number" && !Number.isInteger(totalPoints) ? totalPoints.toFixed(1) : totalPoints}</span>
            <span className="text-xs font-bold text-gray-500 dark:text-gray-400 mt-1">Total Points</span>
          </div>

          {/* ── 5-Domain Clinical Radar Chart ── */}
          <div className="flex flex-col items-center mb-6">
            <div className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">
              Biomechanical Domain Profile
            </div>
            {(() => {
              const domains = [
                { label: "Gross Reach", score: results.test1_grossReach?.score || 0, max: 9 },
                { label: "Transfer BBT", score: results.test2_objectTransfer?.score || 0, max: 15 },
                { label: "Pinch ARAT", score: results.test3_pinch?.score || 0, max: 15 },
                { label: "Reaction WMFT", score: results.test4_reactionStrike?.score || 0, max: 12 },
                { label: "ROM FMA", score: results.test5_romSweep?.score || 0, max: 9 },
              ];

              const size = 260;
              const center = size / 2;
              const radius = 80;
              const angleStep = (2 * Math.PI) / domains.length;

              // Compute points for polygon
              const polyPoints = domains.map((d, i) => {
                const angle = i * angleStep - Math.PI / 2;
                const ratio = Math.min(1, Math.max(0.12, d.score / d.max));
                const r = radius * ratio;
                const x = center + r * Math.cos(angle);
                const y = center + r * Math.sin(angle);
                return `${x},${y}`;
              }).join(" ");

              return (
                <div className="relative">
                  <svg width={size} height={size} className="overflow-visible">
                    {/* Concentric webs */}
                    {[0.25, 0.5, 0.75, 1.0].map((level) => {
                      const webPoints = domains.map((_, i) => {
                        const angle = i * angleStep - Math.PI / 2;
                        const r = radius * level;
                        const x = center + r * Math.cos(angle);
                        const y = center + r * Math.sin(angle);
                        return `${x},${y}`;
                      }).join(" ");
                      return (
                        <polygon
                          key={level}
                          points={webPoints}
                          fill="none"
                          stroke={level === 1 ? "rgba(148, 163, 184, 0.35)" : "rgba(148, 163, 184, 0.18)"}
                          strokeWidth={level === 1 ? "1.5" : "1"}
                          strokeDasharray={level < 1 ? "3 3" : undefined}
                        />
                      );
                    })}

                    {/* Radial axis lines */}
                    {domains.map((d, i) => {
                      const angle = i * angleStep - Math.PI / 2;
                      const x2 = center + radius * Math.cos(angle);
                      const y2 = center + radius * Math.sin(angle);
                      const labelX = center + (radius + 24) * Math.cos(angle);
                      const labelY = center + (radius + 24) * Math.sin(angle);
                      return (
                        <g key={d.label}>
                          <line
                            x1={center}
                            y1={center}
                            x2={x2}
                            y2={y2}
                            stroke="rgba(148, 163, 184, 0.25)"
                            strokeWidth="1"
                          />
                          <text
                            x={labelX}
                            y={labelY + 4}
                            textAnchor="middle"
                            fontSize="9.5"
                            fontWeight="700"
                            fill="currentColor"
                            className="fill-gray-600 dark:fill-gray-400 font-sans"
                          >
                            {d.label}
                          </text>
                        </g>
                      );
                    })}

                    {/* Shaded data polygon */}
                    <polygon
                      points={polyPoints}
                      fill="rgba(16, 185, 129, 0.28)"
                      stroke="#10b981"
                      strokeWidth="2.5"
                    />

                    {/* Data vertex dots */}
                    {domains.map((d, i) => {
                      const angle = i * angleStep - Math.PI / 2;
                      const ratio = Math.min(1, Math.max(0.12, d.score / d.max));
                      const r = radius * ratio;
                      const x = center + r * Math.cos(angle);
                      const y = center + r * Math.sin(angle);
                      return (
                        <circle
                          key={d.label}
                          cx={x}
                          cy={y}
                          r="4"
                          fill="#10b981"
                          stroke="#ffffff"
                          strokeWidth="1.5"
                        />
                      );
                    })}
                  </svg>
                </div>
              );
            })()}
          </div>

          {/* Test results breakdown */}
          <div className="flex flex-col gap-2.5 mb-8 text-left">
            {CLINICAL_TESTS.map((t) => {
              const res = results[t.id];
              return (
                <div
                  key={t.id}
                  className="flex flex-col p-3.5 rounded-2xl bg-gray-50/70 dark:bg-gray-800/40 border border-gray-200 dark:border-gray-800 gap-1.5"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className="text-xl">{t.emoji}</span>
                      <span className="font-bold text-sm text-gray-900 dark:text-white">{t.title}</span>
                    </div>
                    <span className="text-sm font-black" style={{ color: t.color }}>
                      {res?.score ?? "—"}{t.maxScore ? ` / ${t.maxScore}` : ""} pts
                    </span>
                  </div>

                  {/* Test 1 Details */}
                  {t.id === "test1_grossReach" && res && (
                    <div className="text-[11px] text-gray-500 dark:text-gray-400 flex flex-wrap gap-x-3 gap-y-1 font-medium pl-8">
                      {res.zones?.map((z) => (
                        <span key={z.zone}>
                          {z.zone === "mouth" ? "👄 Mouth" : z.zone === "top_head" ? "👑 Top Head" : "💆 Behind Head"}:{" "}
                          <b className={z.score === 3 ? "text-emerald-500 font-bold" : "text-amber-500 font-bold"}>
                            {z.score}/3 pts
                          </b>
                        </span>
                      ))}
                      <span>Time: <b className="text-sky-500 font-bold">{res.avgCompletionTime_ms ?? "—"}ms</b></span>
                      <span>Speed: <b className="text-amber-500 font-bold">{res.avgVelocity ?? "—"} u/s</b></span>
                      <span>Smooth: <b className="text-purple-400 font-bold">{res.trajectorySmoothness != null ? `${Math.round(res.trajectorySmoothness * 100)}%` : "—"}</b></span>
                      <span>Corrections: <b className="text-emerald-500 font-bold">{res.totalCorrectiveMovements ?? "—"}</b></span>
                    </div>
                  )}

                  {/* Test 2 Details */}
                  {t.id === "test2_objectTransfer" && res && (
                    <div className="text-[11px] text-gray-500 dark:text-gray-400 flex flex-wrap gap-x-3 gap-y-1 font-medium pl-8">
                      <span>Transfers: <b className="text-emerald-500 font-bold">{res.blocksTransferred ?? "—"} blocks</b></span>
                      <span>Collisions: <b className={res.missCount ? "text-rose-500 font-bold" : "text-emerald-500 font-bold"}>{res.missCount ?? "—"} {res.missCount ? `(-${(res.missCount * 0.1).toFixed(1)} pts)` : ""}</b></span>
                      <span>First Transfer: <b className="text-sky-500 font-bold">{res.firstTransferLatency_sec ?? "—"}s</b></span>
                      <span>Steady State: <b className="text-emerald-500 font-bold">{res.steadyStateAvgDuration_sec ?? "—"}s</b></span>
                      <span>Fatigue: <b className="text-purple-400 font-bold">{res.fatigueIndex ?? "—"}</b></span>
                      <span>Transport Time: <b className="text-sky-500 font-bold">{res.avgCompletionTime_ms ?? "—"}ms</b></span>
                      <span>Speed: <b className="text-amber-500 font-bold">{res.avgVelocity ?? "—"} u/s</b></span>
                      <span>Smooth: <b className="text-purple-400 font-bold">{res.trajectorySmoothness != null ? `${Math.round(res.trajectorySmoothness * 100)}%` : "—"}</b></span>
                      <span>Corrections: <b className="text-emerald-500 font-bold">{res.totalCorrectiveMovements ?? "—"}</b></span>
                    </div>
                  )}

                  {/* Test 3 Details */}
                  {t.id === "test3_pinch" && res && (
                    <div className="text-[11px] text-gray-500 dark:text-gray-400 flex flex-wrap gap-x-3 gap-y-1 font-medium pl-8">
                      <span>Spread: <b className={res.handOpenSuccess ? "text-emerald-500 font-bold" : "text-amber-500 font-bold"}>{res.handOpenSuccess ? "Full" : "Partial"}</b></span>
                      {res.pinchAttempts?.map((pa) => (
                        <span key={pa.finger}>
                          {pa.finger}: <b className={pa.score >= 3 ? "text-emerald-500 font-bold" : "text-amber-500 font-bold"}>{pa.score} pts</b>
                        </span>
                      ))}
                      <span>Touch Latency: <b className="text-sky-500 font-bold">{res.avgTimeToTouch_ms ?? "—"}ms</b></span>
                      {res.totalSpeedBonus ? (
                        <span>Speed Bonus: <b className="text-emerald-500 font-bold">+{res.totalSpeedBonus} pts</b></span>
                      ) : null}
                      <span>Smooth: <b className="text-purple-400 font-bold">{res.trajectorySmoothness != null ? `${Math.round(res.trajectorySmoothness * 100)}%` : "—"}</b></span>
                      <span>Corrections: <b className="text-sky-400 font-bold">{res.totalCorrectiveMovements ?? "—"}</b></span>
                    </div>
                  )}

                  {/* Test 4 Details */}
                  {t.id === "test4_reactionStrike" && res && (
                    <div className="text-[11px] text-gray-500 dark:text-gray-400 flex flex-wrap gap-x-3 gap-y-1 font-medium pl-8">
                      <span>Score: <b className="text-amber-500 font-bold">{res.score ?? "—"} pts</b></span>
                      <span>Reaches: <b className="text-emerald-500 font-bold">{res.trials?.filter(t => t.hit).length ?? "—"}/{res.trials?.length ?? 10} hits</b></span>
                      <span>Reaction: <b className="text-sky-500 font-bold">{res.avgReactionTime_ms ?? "—"} ms</b></span>
                      <span>Move Time: <b className="text-emerald-500 font-bold">{res.avgCompletionTime_ms ?? "—"} ms</b></span>
                      <span>Speed: <b className="text-amber-500 font-bold">{res.avgVelocity ?? "—"} u/s</b></span>
                      <span>Smooth: <b className="text-purple-400 font-bold">{Math.round((res.smoothnessScore || 0) * 100)}%</b></span>
                      <span>Corrections: <b className="text-sky-400 font-bold">{res.totalCorrectiveMovements ?? "—"}</b></span>
                    </div>
                  )}

                  {/* Test 5 Details */}
                  {t.id === "test5_romSweep" && res && (
                    <div className="text-[11px] text-gray-500 dark:text-gray-400 flex flex-wrap gap-x-3 gap-y-1 font-medium pl-8">
                      <span>Direction coverage: <b className="text-emerald-500 font-bold">{res.sectorCoveragePct != null ? `${res.sectorCoveragePct}%` : "—"}</b></span>
                      <span>Abduction: <b className="text-sky-500 font-bold">{res.maxShoulderAbduction_deg != null ? `${res.maxShoulderAbduction_deg}°` : "—"}</b></span>
                      <span>Elevation: <b className="text-purple-400 font-bold">{res.maxVerticalAngle_deg != null ? `${res.maxVerticalAngle_deg}°` : "—"}</b></span>
                      <span>Tracking: <b className={`font-bold ${res.lowQuality ? "text-red-400" : "text-emerald-500"}`}>{res.validFrameFraction != null ? `${Math.round(res.validFrameFraction * 100)}%` : "—"}</b></span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {saveError && <div className="mb-4 text-xs font-bold text-red-500">{saveError}</div>}

          {/* Download Matrix Action Bar for Team Sharing */}
          <div className="bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60 rounded-2xl p-4 mb-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-black uppercase tracking-wider text-sky-800 dark:text-sky-300">
                📊 Shareable Track B Kinematics Matrix
              </span>
              <span className="text-[11px] font-bold text-sky-600 dark:text-sky-400">
                Ready for Clinical Review
              </span>
            </div>
            <p className="text-[11px] text-gray-600 dark:text-gray-400 mb-3">
              Export the complete biomechanical dataset including movement completion times, hand velocities, trajectory smoothness, and corrective submovements.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  downloadTrackBMatrixCSV(results, activeArm, { assessmentId });
                  if (assessmentId) {
                    saveMatrixFilesToServer(assessmentId, { results, activeArm }).catch((e) =>
                      console.warn("[ClinicalSummary] Matrix file sync:", e.message)
                    );
                  }
                }}
                className="py-2.5 px-3 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs rounded-xl shadow-md transition-all active:scale-[0.99] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                📥 Download Matrix (Excel CSV)
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTrackBMatrixJSON(results, activeArm, { assessmentId });
                  if (assessmentId) {
                    saveMatrixFilesToServer(assessmentId, { results, activeArm }).catch((e) =>
                      console.warn("[ClinicalSummary] Matrix file sync:", e.message)
                    );
                  }
                }}
                className="py-2.5 px-3 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-sky-600 dark:text-sky-300 font-bold text-xs rounded-xl border border-sky-300 dark:border-sky-700 transition-all active:scale-[0.99] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                📄 Download Raw Matrix (JSON)
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveAndReturn}
            disabled={saving}
            className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-base rounded-2xl shadow-lg shadow-emerald-600/25 transition-all active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {saving ? "Saving to Assessment Session…" : "✓ Save and Return to Assessment Hub"}
          </button>
          <button
            type="button"
            onClick={onReviewRetry}
            className="w-full mt-3 py-2 text-xs font-bold text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 transition-colors cursor-pointer"
          >
            ← Review or Retry Battery Tests
          </button>
        </div>
      </div>
    </div>
  );
}
