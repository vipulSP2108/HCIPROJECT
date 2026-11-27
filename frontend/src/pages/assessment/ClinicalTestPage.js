// ClinicalTestPage.js - LimbPlay Track B Clinical Test Battery
// Standardised Clinical Protocols: ARAT (Gross & Pinch), Box-and-Block (BBT), WMFT, Fugl-Meyer (FMA)

import React, { useState, useRef, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { saveClinicalSession } from "../../services/assessmentService";
import { CLINICAL_TESTS, emptyPayload } from "./constants/clinicalTestBattery";
import { CLINICAL_TRANSFER_DURATION_SEC } from "../../constants";
import ClinicalIntroScreen from "./components/ClinicalIntroScreen";
import ClinicalSummaryScreen from "./components/ClinicalSummaryScreen";
import TestBatteryRunner from "./runners/TestBatteryRunner";
import ClinicalCalibrationModal from "./components/ClinicalCalibrationModal";

export default function ClinicalTestPage() {
  const { id: assessmentId } = useParams();
  const navigate = useNavigate();

  const [phase, setPhase] = useState("intro"); // "intro" | "running" | "summary"
  const [currentTestIdx, setCurrentTestIdx] = useState(0);
  const [isGlobalRun, setIsGlobalRun] = useState(true);
  const [activeArm, setActiveArmState] = useState(() => {
    try {
      return localStorage.getItem("limbplay_active_arm") || "Left";
    } catch {
      return "Left";
    }
  });

  const setActiveArm = useCallback((arm) => {
    setActiveArmState(arm);
    try {
      localStorage.setItem("limbplay_active_arm", arm);
    } catch {
      // ignore
    }
  }, []);

  const storageKey = assessmentId ? `clinical_results_${assessmentId}` : "clinical_results_draft";

  const [results, setResults] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) return JSON.parse(saved);
    } catch {}
    return emptyPayload();
  });

  const [completedTestIds, setCompletedTestIds] = useState(() => {
    try {
      const saved = localStorage.getItem(`${storageKey}_completed`);
      if (saved) return new Set(JSON.parse(saved));
    } catch {}
    return new Set();
  });

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [isCalibrationModalOpen, setIsCalibrationModalOpen] = useState(false);

  const currentTest = CLINICAL_TESTS[currentTestIdx];
  const lastCompletedTimeRef = useRef(0);

  const handleTestComplete = useCallback(
    (testId, testResult) => {
      const now = Date.now();
      if (now - lastCompletedTimeRef.current < 800) {
        console.warn(`[ClinicalTestPage] Ignored rapid test completion cascade for ${testId}`);
        return;
      }
      lastCompletedTimeRef.current = now;

      setResults((prev) => {
        const next = {
          ...prev,
          [testId]: testResult,
        };
        try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
        return next;
      });

      setCompletedTestIds((prev) => {
        const next = new Set(prev).add(testId);
        try { localStorage.setItem(`${storageKey}_completed`, JSON.stringify(Array.from(next))); } catch {}
        return next;
      });

      if (!isGlobalRun) {
        setPhase("intro");
        return;
      }

      if (currentTestIdx < CLINICAL_TESTS.length - 1) {
        setCurrentTestIdx((i) => i + 1);
      } else {
        setPhase("summary");
      }
    },
    [currentTestIdx, isGlobalRun, storageKey]
  );

  const handleSaveAndReturn = async () => {
    setSaving(true);
    setSaveError("");

    // Missing measurements are saved as null, never as a plausible default.
    const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const arr = (v) => (Array.isArray(v) ? v : []);
    const r1 = results.test1_grossReach || {};
    const r2 = results.test2_objectTransfer || {};
    const r3 = results.test3_pinch || {};
    const r4 = results.test4_reactionStrike || {};
    const r5 = results.test5_romSweep || {};

    const payload = {
      test1_grossReach: {
        zones: arr(r1.zones),
        totalScore: num(r1.totalScore),
        avgCompletionTime_ms: num(r1.avgCompletionTime_ms),
        avgVelocity: num(r1.avgVelocity),
        peakVelocity: num(r1.peakVelocity),
        trajectorySmoothness: num(r1.trajectorySmoothness),
        totalCorrectiveMovements: num(r1.totalCorrectiveMovements),
      },
      test2_objectTransfer: {
        durationSec: CLINICAL_TRANSFER_DURATION_SEC,
        blocksTransferred: num(r2.blocksTransferred),
        missCount: num(r2.missCount),
        collisionPenalty: num(r2.collisionPenalty),
        score: num(r2.score),
        avgPickTime_ms: num(r2.avgPickTime_ms),
        avgDropTime_ms: num(r2.avgDropTime_ms),
        avgCompletionTime_ms: num(r2.avgCompletionTime_ms),
        avgVelocity: num(r2.avgVelocity),
        peakVelocity: num(r2.peakVelocity),
        trajectorySmoothness: num(r2.trajectorySmoothness),
        totalCorrectiveMovements: num(r2.totalCorrectiveMovements),
        elbowAngle_mean: num(r2.elbowAngle_mean),
        shoulderAngle_mean: num(r2.shoulderAngle_mean),
        aratProxyScore: num(r2.aratProxyScore),
        trials: arr(r2.trials),
      },
      test3_pinch: {
        handOpenSuccess: typeof r3.handOpenSuccess === "boolean" ? r3.handOpenSuccess : null,
        handOpenSpread: num(r3.handOpenSpread),
        pinchAttempts: arr(r3.pinchAttempts),
        totalScore: num(r3.totalScore),
        avgCompletionTime_ms: num(r3.avgCompletionTime_ms),
        avgVelocity: num(r3.avgVelocity),
        trajectorySmoothness: num(r3.trajectorySmoothness),
        totalCorrectiveMovements: num(r3.totalCorrectiveMovements),
      },
      test4_reactionStrike: {
        trials: arr(r4.trials),
        trialScores: arr(r4.trialScores),
        avgReactionTime_ms: num(r4.avgReactionTime_ms),
        medianRT_ms: num(r4.medianRT_ms),
        p90RT_ms: num(r4.p90RT_ms),
        avgCompletionTime_ms: num(r4.avgCompletionTime_ms),
        avgVelocity: num(r4.avgVelocity),
        peakVelocity: num(r4.peakVelocity),
        hitAccuracy: num(r4.hitAccuracy),
        movementJerk: num(r4.movementJerk),
        smoothnessScore: num(r4.smoothnessScore),
        totalCorrectiveMovements: num(r4.totalCorrectiveMovements),
        reactionScore: num(r4.reactionScore),
        score: num(r4.score),
      },
      test5_romSweep: {
        maxShoulderAbduction_deg: num(r5.maxShoulderAbduction_deg),
        maxElbowExtension_deg: num(r5.maxElbowExtension_deg),
        maxVerticalAngle_deg: num(r5.maxVerticalAngle_deg),
        circleCoveragePct: num(r5.circleCoveragePct),
        cumulativeDegreesSwept: num(r5.cumulativeDegreesSwept),
        lapsCompleted: num(r5.lapsCompleted),
        pathSimilarityPct: num(r5.pathSimilarityPct),
        avgAngularSpeed_deg_s: num(r5.avgAngularSpeed_deg_s),
        avgVelocity: num(r5.avgVelocity),
        peakVelocity: num(r5.peakVelocity),
        trajectoryJerk: num(r5.trajectoryJerk),
        trajectorySmoothness: num(r5.trajectorySmoothness),
        correctiveMovements: num(r5.correctiveMovements),
        sweepDuration_ms: num(r5.sweepDuration_ms),
        totalScore: num(r5.totalScore),
      },
      overallNotes: `Clinical battery completed for ${activeArm} arm.`,
      activeArm,
    };

    try {
      await saveClinicalSession(assessmentId, payload);
      try {
        localStorage.removeItem(storageKey);
        localStorage.removeItem(`${storageKey}_completed`);
      } catch {}
      navigate(`/assessment/run/${assessmentId}`);
    } catch (err) {
      console.error("[ClinicalTestPage] Save failed:", err);
      setSaveError(err.message || "Failed to save clinical metrics. Please retry.");
    } finally {
      setSaving(false);
    }
  };

  const startBattery = () => {
    setIsCalibrationModalOpen(false);
    const firstUnfinished = CLINICAL_TESTS.findIndex((t) => !completedTestIds.has(t.id));
    setCurrentTestIdx(firstUnfinished !== -1 ? firstUnfinished : 0);
    setIsGlobalRun(true);
    setPhase("running");
  };

  const startSingleTest = (idx) => {
    setIsCalibrationModalOpen(false);
    setCurrentTestIdx(idx);
    setIsGlobalRun(false);
    setPhase("running");
  };

  return (
    <>
      {phase === "intro" && (
        <ClinicalIntroScreen
          assessmentId={assessmentId}
          activeArm={activeArm}
          setActiveArm={setActiveArm}
          results={results}
          completedTestIds={completedTestIds}
          saving={saving}
          handleSaveAndReturn={handleSaveAndReturn}
          onStartSingleTest={startSingleTest}
          onStartBattery={startBattery}
          onOpenCalibration={() => setIsCalibrationModalOpen(true)}
          onNavigateHub={() => navigate(assessmentId ? `/assessment/run/${assessmentId}` : "/patient/dashboard")}
        />
      )}

      {phase === "summary" && (
        <ClinicalSummaryScreen
          assessmentId={assessmentId}
          activeArm={activeArm}
          results={results}
          saving={saving}
          saveError={saveError}
          handleSaveAndReturn={handleSaveAndReturn}
          onReviewRetry={() => setPhase("intro")}
        />
      )}

      {phase === "running" && (
        <div className="w-screen h-screen overflow-hidden bg-black select-none fixed inset-0 z-50">
          <TestBatteryRunner
            test={currentTest}
            allTests={CLINICAL_TESTS}
            currentTestIdx={currentTestIdx}
            onSelectTest={(idx) => setCurrentTestIdx(idx)}
            activeArm={activeArm}
            onChangeActiveArm={(arm) => setActiveArm(arm)}
            onExit={() => setPhase("intro")}
            onComplete={handleTestComplete}
            onSkip={() => handleTestComplete(currentTest.id, { score: 0 })}
            onOpenCalibration={() => setIsCalibrationModalOpen(true)}
          />
        </div>
      )}

      {/* Standalone Camera, Tilt & Centering Calibration Modal */}
      {isCalibrationModalOpen && (
        <ClinicalCalibrationModal
          isOpen={isCalibrationModalOpen}
          onClose={() => setIsCalibrationModalOpen(false)}
          onStartBattery={startBattery}
        />
      )}
    </>
  );
}
