// TestBatteryRunner.js - Orchestrates MediaPipe Vision, Audio, Timing, RAF Canvas Loop & Stages

import React, { useState, useEffect, useRef, useCallback } from "react";
import { Pose } from "@mediapipe/pose";
import { Hands } from "@mediapipe/hands";
import { Camera } from "@mediapipe/camera_utils";

import {
  CLINICAL_REACH_TARGET_RADIUS,
  CLINICAL_REACH_FAST_THRESHOLD,
  CLINICAL_REACH_SLOW_THRESHOLD,
  CLINICAL_REACH_COMP_THRESHOLD,
  CLINICAL_TRANSFER_DURATION_SEC,
  CLINICAL_TRANSFER_PICK_RADIUS,
  CLINICAL_TRANSFER_DWELL_PICK_MS,
  CLINICAL_TRANSFER_DWELL_DROP_MS,
  CLINICAL_TRANSFER_WALL_CLEAR_Y,
  CLINICAL_PINCH_DWELL_MS,
  CLINICAL_PINCH_CLEAN_THRESHOLD,
  CLINICAL_PINCH_PARTIAL_THRESHOLD,
  CLINICAL_REACTION_TRIALS,
  CLINICAL_REACTION_TARGET_RADIUS,
  CLINICAL_REACTION_BEST_RT_MS,
  CLINICAL_REACTION_WORST_RT_MS,
} from "../../../constants";

import { CLINICAL_TESTS, S } from "../constants/clinicalTestBattery";
import { playAudioFeedback } from "../utils/audioFeedback";
import { ptDist, vecSub, vecAngle, clamp } from "../utils/vectorMath";
import { KinematicTaskBuffer } from "../utils/kinematicsEngine";
import {
  drawClinicalStageBackground,
  drawHolographicAvatar,
  drawSkeletalOverlay,
  drawCameraPostureFramingHUD,
} from "../utils/canvasDrawing";

import { drawTest1Zones } from "../tests/test1GrossReach";
import { drawTest2Transfer } from "../tests/test2ObjectTransfer";
import { drawTest3Pinch } from "../tests/test3Pinch";
import { drawTest4Reaction } from "../tests/test4ReactionStrike";
import {
  computeRomFrame,
  createRomState,
  updateRomState,
  summarizeRom,
  romPrecheck,
  drawTest5ROM,
  drawRomPrecheckFramingHUD,
} from "../tests/test5RomSweep";
import { createDisplayMapping, mapPoseToDisplay } from "../utils/displayMapping";

import TopModesBar from "../components/TopModesBar";
import SplitViewSidebar from "../components/SplitViewSidebar";
import BriefingScreen from "../components/BriefingScreen";
import PrecheckScreen from "../components/PrecheckScreen";
import ActiveStageOverlay from "../components/ActiveStageOverlay";
import TestResultModal from "../components/TestResultModal";

// Mean of a list of per-frame values, or null when nothing was measured.
const meanOrNull = (arr) => (arr && arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);

export default function TestBatteryRunner({
  test,
  allTests = CLINICAL_TESTS,
  currentTestIdx = 0,
  onSelectTest,
  activeArm,
  onChangeActiveArm,
  onExit,
  onComplete,
  onSkip,
  onOpenCalibration,
}) {
  // Step: briefing | precheck | countdown | active | auto_transition
  const [step, setStep] = useState("briefing");
  const [briefingCountdown, setBriefingCountdown] = useState(6);
  const [isBriefingPaused, setIsBriefingPaused] = useState(false);
  const [precheckSuccessTime, setPrecheckSuccessTime] = useState(0);
  const [countdown, setCountdown] = useState(3);
  const [timeLeft, setTimeLeft] = useState(test.duration);
  const [autoAdvanceSeconds, setAutoAdvanceSeconds] = useState(3);
  const [isPaused, setIsPaused] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [layoutMode, setLayoutMode] = useState("fullcam"); // 'fullcam' | 'split'
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [isPostureAligned, setIsPostureAligned] = useState(false);
  const [livePosture, setLivePosture] = useState({
    isXOk: false,
    isDistOk: false,
    isTiltOk: true,
    isRomDistOk: false,
    romDistStatus: "waiting",
    romDistMsg: "Waiting for camera...",
    isArmFramed: false,
    tiltDeg: 0,
    currentMidX: 0.5,
    shDist: 0.35,
    normDist: 0.5,
    trunkLean: 0,
    compDetected: false,
  });
  const [usingMouseFallback, setUsingMouseFallback] = useState(false);
  const [telemetry, setTelemetry] = useState({ shoulder: 0, elbow: 0, vertical: 0, lean: 0, comp: false, fps: 30 });
  const [currentResult, setCurrentResult] = useState(null);
  const [t2LiveStats, setT2LiveStats] = useState({ transfers: 0, misses: 0 });
  const [t4LiveStats, setT4LiveStats] = useState({ trialIdx: 0, lastRT: null, hits: 0, lastScore: null });

  const stageContainerRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const animFrameRef = useRef(null);

  const latestPoseRef = useRef(null);
  const latestHandsRef = useRef(null);
  const mouseCoordRef = useRef({ x: 0.5, y: 0.5 });
  const isRunningRef = useRef(false);
  const completedTestIdRef = useRef(null);
  const livePostureRef = useRef({
    isXOk: false,
    isDistOk: false,
    isTiltOk: true,
    isRomDistOk: false,
    romDistStatus: "waiting",
    romDistMsg: "Waiting for camera...",
    isArmFramed: false,
    tiltDeg: 0,
    currentMidX: 0.5,
    shDist: 0.35,
    normDist: 0.5,
    trunkLean: 0,
    compDetected: false,
  });
  const precheckSuccessTimeRef = useRef(0);
  const telemetryRef = useRef({ shoulder: 0, elbow: 0, vertical: 0, lean: 0, comp: false, fps: 30 });
  const lastTelemetryUiUpdateRef = useRef(0);

  // Timekeeper refs (absolute timestamp ensures timer never freezes)
  const testEndTimeRef = useRef(0);
  const pausedRemainingRef = useRef(null);
  const finalizeCurrentTestRef = useRef(null);

  // Test 1 refs
  const t1ZoneIdxRef = useRef(0);
  const t1ZoneStartRef = useRef(Date.now());
  const t1HoldStartRef = useRef(null);
  const t1ZonesDoneRef = useRef({});
  const t1RecordedZonesRef = useRef([]);
  const t1KinematicsRef = useRef(new KinematicTaskBuffer(384));

  // Test 2 refs
  const t2TransfersRef = useRef(0);
  const t2HeldBlockRef = useRef(false);
  const t2BlockPosRef = useRef({ x: 0.22, y: 0.62 });
  const t2PickStartRef = useRef(null);
  const t2DropStartRef = useRef(null);
  const t2TrialsRef = useRef([]);
  const t2WallBlockedRef = useRef(false);
  const t2CrossedDividerRef = useRef(false);
  const t2MissesRef = useRef(0);
  const t2TrialWallBouncesRef = useRef(0);
  const t2CycleStartRef = useRef(null);
  const t2PickTsRef = useRef(null);
  const t2KinematicsRef = useRef(new KinematicTaskBuffer(384));

  // Test 3 refs
  const t3PoseIdxRef = useRef(0);
  const t3PoseStartRef = useRef(Date.now());
  const t3HoldStartRef = useRef(null);
  const t3AttemptsRef = useRef([]);
  const t3KinematicsRef = useRef(new KinematicTaskBuffer(384));

  // Test 4 refs
  const t4TrialIdxRef = useRef(0);
  const t4TargetPosRef = useRef(null);
  const t4SpawnTimeRef = useRef(0);
  const t4TrialsRef = useRef([]);
  const t4HitMsgRef = useRef("");
  const t4IsHitRef = useRef(false);
  const t4PrevWristRef = useRef(null);
  const t4PrevSpeedRef = useRef(0);
  const t4PrevAccelRef = useRef(0);
  const t4JerksRef = useRef([]);
  const t4TrialJerksRef = useRef([]);
  const t4KinematicsRef = useRef(new KinematicTaskBuffer(384));

  // Test 5 (ROM) state. Measurements accumulate over the whole test window (never reset by phase).
  const t5RomStateRef = useRef(createRomState());
  const t5PrevFrameRef = useRef(null);
  const t5PrecheckHoldRef = useRef(0);
  const romPrecheckKeyRef = useRef("");
  const [romPrecheckView, setRomPrecheckView] = useState({ ok: false, message: "Waiting for camera…", progress: 0 });
  // Per-frame joint angles for the whole test (mean is reported for Transfer). null frames are not stored.
  const angleAccRef = useRef({ shoulder: [], elbow: [] });
  const currentTestIdRef = useRef(test.id);

  useEffect(() => {
    currentTestIdRef.current = test.id;
    angleAccRef.current = { shoulder: [], elbow: [] };
    if (test.id === "test5_romSweep") {
      latestHandsRef.current = null;
      t5RomStateRef.current = createRomState();
      t5PrevFrameRef.current = null;
      t5PrecheckHoldRef.current = 0;
      romPrecheckKeyRef.current = "";
    }
  }, [test.id, activeArm]);

  const cameraInstRef = useRef(null);
  const poseModuleRef = useRef(null);
  const handsModuleRef = useRef(null);
  const usingMouseFallbackRef = useRef(usingMouseFallback);

  useEffect(() => {
    usingMouseFallbackRef.current = usingMouseFallback;
  }, [usingMouseFallback]);

  // ── Camera & MediaPipe Initialization (Persists across tests) ──
  const startCamera = useCallback(async () => {
    isRunningRef.current = true;
    const video = videoRef.current;
    if (!video) return;

    try {
      // 1. Direct getUserMedia to guarantee video element displays live feed immediately
      if (!video.srcObject && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
            audio: false,
          });
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => {});
            setCameraReady(true);
            setCameraError("");
          }
        } catch (mediaErr) {
          console.warn("[TestBatteryRunner] Direct getUserMedia error:", mediaErr);
        }
      }

      // 2. Setup Pose module
      if (!poseModuleRef.current) {
        const pose = new Pose({
          locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${f}`,
        });
        pose.setOptions({
          modelComplexity: 0,
          smoothLandmarks: true,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
          selfieMode: true,
        });
        pose.onResults((res) => {
          latestPoseRef.current = res.poseLandmarks || null;
        });
        poseModuleRef.current = pose;
      }

      // 3. Setup Hands module
      if (!handsModuleRef.current) {
        const hands = new Hands({
          locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}`,
        });
        hands.setOptions({
          selfieMode: true,
          maxNumHands: 2,
          modelComplexity: 1,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        hands.onResults((res) => {
          latestHandsRef.current = res.multiHandLandmarks || null;
        });
        handsModuleRef.current = hands;
      }

      // 4. Start Camera module from MediaPipe
      if (!cameraInstRef.current && videoRef.current) {
        const cam = new Camera(videoRef.current, {
          onFrame: async () => {
            if (!videoRef.current || !isRunningRef.current) return;
            if (usingMouseFallbackRef.current) return;
            try {
              if (poseModuleRef.current) await poseModuleRef.current.send({ image: videoRef.current });
            } catch (e) {}
            try {
              if (handsModuleRef.current && currentTestIdRef.current !== "test5_romSweep") {
                await handsModuleRef.current.send({ image: videoRef.current });
              }
            } catch (e) {}
          },
          width: 640,
          height: 480,
        });
        cameraInstRef.current = cam;
        await cam.start();
        setCameraReady(true);
        setCameraError("");
      }
    } catch (err) {
      console.warn("[TestBatteryRunner] Camera start error, simulation active:", err);
      setCameraError("Camera unavailable. Interactive simulation active.");
      setUsingMouseFallback(true);
    }
  }, []);

  useEffect(() => {
    isRunningRef.current = true;
    startCamera();

    return () => {
      isRunningRef.current = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (cameraInstRef.current) {
        try {
          cameraInstRef.current.stop();
        } catch (e) {}
        cameraInstRef.current = null;
      }
      if (poseModuleRef.current) {
        try {
          poseModuleRef.current.close();
        } catch (e) {}
        poseModuleRef.current = null;
      }
      if (handsModuleRef.current) {
        try {
          handsModuleRef.current.close();
        } catch (e) {}
        handsModuleRef.current = null;
      }
      if (videoRef.current && videoRef.current.srcObject) {
        try {
          videoRef.current.srcObject.getTracks().forEach((track) => track.stop());
          videoRef.current.srcObject = null;
        } catch (e) {}
      }
    };
  }, [startCamera]);

  useEffect(() => {
    if (step === "active" && !cameraReady) {
      startCamera();
    }
  }, [step, cameraReady, startCamera]);

  // ── Reset Runner State On Test Switch (Seamless without tearing down webcam) ──
  useEffect(() => {
    completedTestIdRef.current = null;
    setStep("briefing");
    setBriefingCountdown(6);
    setIsBriefingPaused(false);
    setIsDrawerOpen(false);
    setCountdown(3);
    setTimeLeft(test.duration);
    setAutoAdvanceSeconds(3);
    setIsPaused(false);
    setCurrentResult(null);

    testEndTimeRef.current = 0;
    pausedRemainingRef.current = null;

    // Reset Test 1
    t1ZoneIdxRef.current = 0;
    t1ZoneStartRef.current = Date.now();
    t1HoldStartRef.current = null;
    t1ZonesDoneRef.current = {};
    t1RecordedZonesRef.current = [];
    t1KinematicsRef.current?.reset?.();

    // Reset Test 2
    t2TransfersRef.current = 0;
    t2HeldBlockRef.current = false;
    t2BlockPosRef.current = { x: 0.22, y: 0.62 };
    t2PickStartRef.current = null;
    t2DropStartRef.current = null;
    t2TrialsRef.current = [];
    t2WallBlockedRef.current = false;
    t2CrossedDividerRef.current = false;
    t2MissesRef.current = 0;
    t2TrialWallBouncesRef.current = 0;
    t2CycleStartRef.current = Date.now();
    t2PickTsRef.current = null;
    t2KinematicsRef.current?.reset?.();
    setT2LiveStats({ transfers: 0, misses: 0 });

    // Reset Test 3
    t3PoseIdxRef.current = 0;
    t3PoseStartRef.current = Date.now();
    t3HoldStartRef.current = null;
    t3AttemptsRef.current = [];
    t3KinematicsRef.current?.reset?.();

    // Reset Test 4
    t4TrialIdxRef.current = 0;
    t4TargetPosRef.current = null;
    t4SpawnTimeRef.current = 0;
    t4TrialsRef.current = [];
    t4HitMsgRef.current = "";
    t4IsHitRef.current = false;
    t4PrevWristRef.current = null;
    t4PrevSpeedRef.current = 0;
    t4PrevAccelRef.current = 0;
    t4JerksRef.current = [];
    t4TrialJerksRef.current = [];
    t4KinematicsRef.current?.reset?.();
    setT4LiveStats({ trialIdx: 0, lastRT: null, hits: 0, lastScore: null });

    // Reset Test 5
    t5RomStateRef.current = createRomState();
    t5PrevFrameRef.current = null;
  }, [test.id, test.duration]);

  // ── Fullscreen API Listener ──
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  // ── Interstitial Briefing Countdown (Screen Between Tests) ──
  useEffect(() => {
    if (step !== "briefing" || isBriefingPaused) return;

    if (briefingCountdown <= 0) {
      if (test.id === "test5_romSweep") {
        setStep("precheck");
        setPrecheckSuccessTime(0);
      } else {
        setStep("countdown");
        setCountdown(3);
      }
      setBriefingCountdown(6);
      return;
    }

    const timer = setTimeout(() => {
      setBriefingCountdown((c) => c - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [step, briefingCountdown, isBriefingPaused, test.id]);

  // ── Sync precheck success time ref for continuous canvas drawing ──
  useEffect(() => {
    precheckSuccessTimeRef.current = precheckSuccessTime;
  }, [precheckSuccessTime]);

  // ── Test 5 ROM Pre-Check Timer (5-second hold) ──
  useEffect(() => {
    if (step !== "precheck") return;

    if (precheckSuccessTime >= 5) {
      playAudioFeedback("success");
      setStep("countdown");
      setCountdown(3);
      return;
    }

    const timer = setTimeout(() => {
      const lp = livePostureRef.current;
      if (lp && (lp.isRomDistOk || usingMouseFallback)) {
        setPrecheckSuccessTime((p) => p + 1);
      } else {
        setPrecheckSuccessTime(0);
      }
    }, 1000);

    return () => clearTimeout(timer);
  }, [step, precheckSuccessTime, usingMouseFallback]);

  const handleStartFromBriefing = () => {
    if (test.id === "test5_romSweep") {
      setStep("precheck");
      setPrecheckSuccessTime(0);
    } else {
      setStep("countdown");
      setCountdown(3);
    }
  };

  // Clear ROM measurements if the active arm changes
  useEffect(() => {
    t5RomStateRef.current = createRomState();
    t5PrevFrameRef.current = null;
  }, [activeArm]);

  const handleStartFromPrecheck = () => {
    if (!romPrecheckView.ok) return;
    playAudioFeedback("success");
    t5RomStateRef.current = createRomState();
    t5PrevFrameRef.current = null;
    setStep("countdown");
    setCountdown(3);
  };

  // ── 3.. 2.. 1.. GO! Countdown Overlay ──
  useEffect(() => {
    if (step !== "countdown") return;
    if (countdown === 0) {
      setStep("active");
      playAudioFeedback("success");
      testEndTimeRef.current = Date.now() + test.duration * 1000;
      t5RomStateRef.current = createRomState();
      t5PrevFrameRef.current = null;
      angleAccRef.current = { shoulder: [], elbow: [] };

      const nowTs = Date.now();
      if (test.id === "test1_grossReach") {
        t1ZoneStartRef.current = nowTs;
        t1KinematicsRef.current.startTask(nowTs);
      } else if (test.id === "test2_objectTransfer") {
        t2CycleStartRef.current = nowTs;
        t2PickTsRef.current = null;
      } else if (test.id === "test3_pinch") {
        t3PoseStartRef.current = nowTs;
        t3KinematicsRef.current.startTask(nowTs);
      }
      return;
    }
    const timer = setTimeout(() => {
      playAudioFeedback("tick");
      setCountdown((c) => c - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [step, countdown, test.duration, test.id]);

  // ── Finalize Current Test Calculation ──
  const finalizeCurrentTest = useCallback(() => {
    if (step === "auto_transition") return;
    playAudioFeedback("success");
    let resultObj = null;

    if (test.id === "test1_grossReach") {
      const zones = t1RecordedZonesRef.current;
      const findZone = (id) =>
        zones.find((z) => z.zone === id) || { zone: id, success: false, latency_ms: 8000, score: 0 };
      const mZone = findZone("mouth");
      const tZone = findZone("top_head");
      const bZone = findZone("behind_head");
      const totalScore = (mZone.score || 0) + (tZone.score || 0) + (bZone.score || 0);

      const validZones = zones.filter((z) => z.completionTime_ms != null);
      const avgCompletionTime_ms = validZones.length
        ? Math.round(validZones.reduce((a, b) => a + b.completionTime_ms, 0) / validZones.length)
        : Math.round(zones.reduce((a, b) => a + (b.latency_ms || 2000), 0) / Math.max(1, zones.length));
      const avgVels = validZones.map((z) => z.avgVelocity).filter((v) => typeof v === "number");
      const avgVelocity = avgVels.length
        ? parseFloat((avgVels.reduce((a, b) => a + b, 0) / avgVels.length).toFixed(2))
        : 0.18;
      const peakVels = validZones.map((z) => z.peakVelocity).filter((v) => typeof v === "number");
      const peakVelocity = peakVels.length ? Math.max(...peakVels) : 0.45;
      const smooths = validZones.map((z) => z.trajectorySmoothness).filter((s) => typeof s === "number");
      const avgSmoothness = smooths.length
        ? parseFloat((smooths.reduce((a, b) => a + b, 0) / smooths.length).toFixed(2))
        : 0.82;
      const totalCorrectiveMovements = zones.reduce((a, b) => a + (b.correctiveMovements || 0), 0);

      resultObj = {
        zones: [mZone, tZone, bZone],
        totalScore,
        avgCompletionTime_ms,
        avgVelocity,
        peakVelocity,
        trajectorySmoothness: avgSmoothness,
        totalCorrectiveMovements,
        score: totalScore,
      };
    } else if (test.id === "test2_objectTransfer") {
      const blocks = t2TransfersRef.current;
      const trials = t2TrialsRef.current;
      const misses = t2MissesRef.current;
      const collisionPenalty = parseFloat((misses * 0.1).toFixed(2));
      const finalScore = parseFloat(Math.max(0, blocks - collisionPenalty).toFixed(2));
      const aratProxy = blocks >= 8 ? 3 : blocks >= 4 ? 2 : blocks >= 1 ? 1 : 0;
      const pickTimes = trials.map((t) => t.reachToPick_ms || t.pickTime_ms).filter(Boolean);
      const dropTimes = trials.map((t) => t.transitTime_ms || t.dropTime_ms).filter(Boolean);
      const avgPick = pickTimes.length ? Math.round(pickTimes.reduce((a, b) => a + b, 0) / pickTimes.length) : 450;
      const avgDrop = dropTimes.length ? Math.round(dropTimes.reduce((a, b) => a + b, 0) / dropTimes.length) : 400;

      const compTimes = trials.map((t) => t.totalTransferCycle_ms || t.completionTime_ms).filter(Boolean);
      const avgCompletionTime_ms = compTimes.length
        ? Math.round(compTimes.reduce((a, b) => a + b, 0) / compTimes.length)
        : avgPick + avgDrop;

      const transferDurations_sec = trials.map((t) =>
        parseFloat(((t.totalTransferCycle_ms || t.completionTime_ms || 1000) / 1000).toFixed(2))
      );
      const firstTransferLatency_sec = transferDurations_sec[0] || 0;
      const steadyStateTransfers = transferDurations_sec.slice(1);
      const steadyStateAvgDuration_sec = steadyStateTransfers.length
        ? parseFloat((steadyStateTransfers.reduce((a, b) => a + b, 0) / steadyStateTransfers.length).toFixed(2))
        : firstTransferLatency_sec;

      const firstHalf = transferDurations_sec.slice(0, Math.ceil(transferDurations_sec.length / 2));
      const secondHalf = transferDurations_sec.slice(Math.ceil(transferDurations_sec.length / 2));
      const avgFirst = firstHalf.length ? firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length : 1;
      const avgSecond = secondHalf.length ? secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length : 1;
      const fatigueIndex = parseFloat((avgSecond / Math.max(0.1, avgFirst)).toFixed(2));

      const avgVels = trials.map((t) => t.avgVelocity).filter((v) => typeof v === "number");
      const avgVelocity = avgVels.length
        ? parseFloat((avgVels.reduce((a, b) => a + b, 0) / avgVels.length).toFixed(2))
        : 0.22;
      const peakVels = trials.map((t) => t.peakVelocity).filter((v) => typeof v === "number");
      const peakVelocity = peakVels.length ? Math.max(...peakVels) : 0.52;
      const smooths = trials.map((t) => t.trajectorySmoothness).filter((s) => typeof s === "number");
      const avgSmoothness = smooths.length
        ? parseFloat((smooths.reduce((a, b) => a + b, 0) / smooths.length).toFixed(2))
        : 0.85;
      const totalCorrectiveMovements = trials.reduce((a, b) => a + (b.correctiveMovements || 0), 0) + misses;

      resultObj = {
        durationSec: CLINICAL_TRANSFER_DURATION_SEC,
        blocksTransferred: blocks,
        rawScore: blocks,
        missCount: misses,
        collisionPenalty,
        avgPickTime_ms: avgPick,
        avgDropTime_ms: avgDrop,
        avgCompletionTime_ms,
        transferDurations_sec,
        firstTransferLatency_sec,
        steadyStateAvgDuration_sec,
        fatigueIndex,
        avgVelocity,
        peakVelocity,
        trajectorySmoothness: avgSmoothness,
        totalCorrectiveMovements,
        elbowAngle_mean: meanOrNull(angleAccRef.current.elbow),
        shoulderAngle_mean: meanOrNull(angleAccRef.current.shoulder),
        aratProxyScore: aratProxy,
        trials,
        score: finalScore,
      };
    } else if (test.id === "test3_pinch") {
      const attempts = t3AttemptsRef.current;
      const totalScore = parseFloat(attempts.reduce((sum, a) => sum + (a.score || 0), 0).toFixed(1));
      const totalSpeedBonus = parseFloat(attempts.reduce((sum, a) => sum + (a.speedBonus || 0), 0).toFixed(1));
      const openAttempt = attempts.find((a) => a.finger === "open");

      const compTimes = attempts.map((a) => a.completionTime_ms).filter(Boolean);
      const avgCompletionTime_ms = compTimes.length
        ? Math.round(compTimes.reduce((a, b) => a + b, 0) / compTimes.length)
        : 850;
      const touchTimes = attempts.map((a) => a.timeToTouch_ms).filter(Boolean);
      const avgTimeToTouch_ms = touchTimes.length
        ? Math.round(touchTimes.reduce((a, b) => a + b, 0) / touchTimes.length)
        : avgCompletionTime_ms;
      const avgVels = attempts.map((a) => a.avgVelocity).filter((v) => typeof v === "number");
      const avgVelocity = avgVels.length
        ? parseFloat((avgVels.reduce((a, b) => a + b, 0) / avgVels.length).toFixed(2))
        : 0.12;
      const smooths = attempts.map((a) => a.trajectorySmoothness).filter((s) => typeof s === "number");
      const avgSmoothness = smooths.length
        ? parseFloat((smooths.reduce((a, b) => a + b, 0) / smooths.length).toFixed(2))
        : 0.88;
      const totalCorrectiveMovements = attempts.reduce((a, b) => a + (b.correctiveMovements || 0), 0);

      resultObj = {
        handOpenSuccess: openAttempt ? openAttempt.success : totalScore > 0,
        handOpenSpread: openAttempt ? openAttempt.accuracy : 0.22,
        pinchAttempts: attempts,
        totalScore,
        totalSpeedBonus,
        avgCompletionTime_ms,
        avgTimeToTouch_ms,
        avgVelocity,
        trajectorySmoothness: avgSmoothness,
        totalCorrectiveMovements,
        score: totalScore,
      };
    } else if (test.id === "test4_reactionStrike") {
      const trials = t4TrialsRef.current;
      const hits = trials.filter((t) => t.hit);
      const rts = hits.map((t) => t.reactionTime_ms);
      const avgRT = rts.length ? Math.round(rts.reduce((a, b) => a + b, 0) / rts.length) : 650;
      const sortedRT = [...rts].sort((a, b) => a - b);
      const medianRT = sortedRT.length ? sortedRT[Math.floor(sortedRT.length / 2)] : avgRT;
      const p90RT = sortedRT.length ? sortedRT[Math.floor(sortedRT.length * 0.9)] : avgRT + 150;
      const hitAcc = trials.length ? hits.length / trials.length : 0.8;
      const avgJerk = t4JerksRef.current.length
        ? t4JerksRef.current.reduce((a, b) => a + b, 0) / t4JerksRef.current.length
        : 0.12;
      const smooth = clamp(1 / (1 + avgJerk * 10), 0, 1);

      const compTimes = hits.map((t) => t.completionTime_ms).filter(Boolean);
      const avgCompletionTime_ms = compTimes.length
        ? Math.round(compTimes.reduce((a, b) => a + b, 0) / compTimes.length)
        : avgRT;
      const avgVels = hits.map((t) => t.avgVelocity).filter((v) => typeof v === "number");
      const avgVelocity = avgVels.length
        ? parseFloat((avgVels.reduce((a, b) => a + b, 0) / avgVels.length).toFixed(2))
        : 0.35;
      const peakVels = hits.map((t) => t.peakVelocity).filter((v) => typeof v === "number");
      const peakVelocity = peakVels.length ? Math.max(...peakVels) : 0.72;
      const smooths = hits.map((t) => t.trajectorySmoothness).filter((s) => typeof s === "number");
      const avgSmoothness = smooths.length
        ? parseFloat((smooths.reduce((a, b) => a + b, 0) / smooths.length).toFixed(2))
        : Math.round(smooth * 100) / 100;
      const totalCorrectiveMovements = trials.reduce((a, b) => a + (b.correctiveMovements || 0), 0);

      // Continuous per-trial scoring without arbitrary ceilings:
      // Each successful strike awards reaction time points (up to 1.0) + smoothness points (up to 0.5)
      const trialScores = trials.map((t) => {
        if (!t.hit) return 0;
        if (typeof t.score === "number") return t.score;
        const rt = t.reactionTime_ms;
        const reactionBonus =
          rt <= 200
            ? 1.0
            : rt <= 400
            ? 1.0 - ((rt - 200) / 200) * 0.3
            : rt <= 800
            ? 0.7 - ((rt - 400) / 400) * 0.4
            : Math.max(0, 0.3 - ((rt - 800) / 400) * 0.3);
        const jerk = t.trajectoryJerk ?? 0.1;
        const smoothBonus = clamp(0.5 * (1 - jerk * 6), 0, 0.5);
        return parseFloat((reactionBonus + smoothBonus).toFixed(2));
      });
      const finalScore = parseFloat(trialScores.reduce((a, b) => a + b, 0).toFixed(2));

      resultObj = {
        trials,
        trialScores,
        avgReactionTime_ms: avgRT,
        medianRT_ms: medianRT,
        p90RT_ms: p90RT,
        avgCompletionTime_ms,
        avgVelocity,
        peakVelocity,
        hitAccuracy: hitAcc,
        movementJerk: Math.round(avgJerk * 100) / 100,
        smoothnessScore: avgSmoothness,
        totalCorrectiveMovements,
        reactionScore: finalScore,
        score: finalScore,
      };
    } else if (test.id === "test5_romSweep") {
      // All values come from the measured frames. Anything not measured is null.
      const rom = summarizeRom(t5RomStateRef.current, test.duration - (timeLeft ?? 0));
      resultObj = {
        ...rom,
        score: rom.totalScore,
      };
    }

    setCurrentResult(resultObj);
    setStep("auto_transition");
    setAutoAdvanceSeconds(3);
  }, [test.id, test.duration, timeLeft, step]);

  finalizeCurrentTestRef.current = finalizeCurrentTest;

  // ── Rock-Solid Active Timer Interval ──
  useEffect(() => {
    if (step !== "active") return;

    if (isPaused) {
      pausedRemainingRef.current = Math.max(0, testEndTimeRef.current - Date.now());
      return;
    }

    if (pausedRemainingRef.current !== null) {
      testEndTimeRef.current = Date.now() + pausedRemainingRef.current;
      pausedRemainingRef.current = null;
    } else if (!testEndTimeRef.current || testEndTimeRef.current <= Date.now()) {
      testEndTimeRef.current = Date.now() + test.duration * 1000;
    }

    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((testEndTimeRef.current - Date.now()) / 1000));
      setTimeLeft(remaining);


      if (remaining <= 0) {
        clearInterval(interval);
        finalizeCurrentTestRef.current?.();
      }
    }, 200);

    return () => clearInterval(interval);
  }, [step, isPaused, test.id, test.duration]);

  // ── Auto-Advance Countdown to Next Test ──
  useEffect(() => {
    if (step !== "auto_transition" || isPaused) return;

    if (autoAdvanceSeconds <= 0) {
      if (currentResult && completedTestIdRef.current !== test.id) {
        completedTestIdRef.current = test.id;
        const res = currentResult;
        setCurrentResult(null);
        setStep("briefing");
        setAutoAdvanceSeconds(3);
        onComplete(test.id, res);
      }
      return;
    }

    const timer = setTimeout(() => {
      setAutoAdvanceSeconds((s) => s - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [step, autoAdvanceSeconds, isPaused, currentResult, onComplete, test.id]);

  // Spawn initial reaction target
  useEffect(() => {
    if (test.id === "test4_reactionStrike" && step === "active") {
      const nowTs = Date.now();
      t4TargetPosRef.current = {
        x: 0.25 + Math.random() * 0.5,
        y: 0.28 + Math.random() * 0.45,
      };
      t4SpawnTimeRef.current = nowTs;
      t4KinematicsRef.current.startTask(nowTs);
    }
  }, [test.id, step]);

  // ── Main Render & Animation Loop ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    let lastTime = performance.now();

    const loop = (now) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      // ── ULTRA-CRISP RETINA / HI-DPI CANVAS RESOLUTION ──
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(320, Math.round(rect.width || videoRef.current?.videoWidth || 640));
      const cssH = Math.max(240, Math.round(rect.height || videoRef.current?.videoHeight || 480));
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const targetBufferW = Math.round(cssW * dpr);
      const targetBufferH = Math.round(cssH * dpr);

      if (canvas.width !== targetBufferW || canvas.height !== targetBufferH) {
        canvas.width = targetBufferW;
        canvas.height = targetBufferH;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const w = cssW;
      const h = cssH;
      ctx.clearRect(0, 0, w, h);

      const pl = latestPoseRef.current;
      const hl = latestHandsRef.current;
      // Landmarks as the user sees them: mirrored video, cropped to the container (object-fit: cover).
      const videoEl = videoRef.current;
      const poseMapping = createDisplayMapping({
        cssW: w,
        cssH: h,
        videoW: videoEl?.videoWidth || 0,
        videoH: videoEl?.videoHeight || 0,
        mirror: true,
      });
      const plD = mapPoseToDisplay(pl, poseMapping);

      const isRight = String(activeArm).toLowerCase() === "right";
      const isLeft = !isRight;

      // Landmark indices: Left Arm = 11, 13, 15 | Right Arm = 12, 14, 16
      let wristIdx = isRight ? 16 : 15;
      let elIdx = isRight ? 14 : 13;
      let shIdx = isRight ? 12 : 11;
      let otherWristIdx = isRight ? 15 : 16;
      let otherElIdx = isRight ? 13 : 14;
      let otherShIdx = isRight ? 11 : 12;
      const hipIdx = isRight ? 24 : 23;
      const otherHipIdx = isRight ? 23 : 24;
      const pinkyIdx = isRight ? 18 : 17;
      const indexIdx = isRight ? 20 : 19;
      const thumbIdx = isRight ? 22 : 21;

      // Runtime dynamic validation: confirm left vs right arm by screen X in mirror mode
      if (pl && pl[11] && pl[12] && pl[11].visibility > 0.3 && pl[12].visibility > 0.3) {
        // In mirror view: left shoulder is on screen left (smaller X), right shoulder is on screen right (larger X)
        const screenLeftShIndex = pl[11].x < pl[12].x ? 11 : 12;
        const screenRightShIndex = screenLeftShIndex === 11 ? 12 : 11;
        shIdx = isRight ? screenRightShIndex : screenLeftShIndex;
        otherShIdx = isRight ? screenLeftShIndex : screenRightShIndex;
        elIdx = shIdx === 12 ? 14 : 13;
        otherElIdx = otherShIdx === 12 ? 14 : 13;
        wristIdx = shIdx === 12 ? 16 : 15;
        otherWristIdx = otherShIdx === 12 ? 16 : 15;
      }

      let activeWrist = null;
      const w15 = pl && pl[15] && pl[15].visibility > 0.25 ? pl[15] : null;
      const w16 = pl && pl[16] && pl[16].visibility > 0.25 ? pl[16] : null;
      if (isRight) {
        activeWrist = w16;
      } else {
        activeWrist = w15;
      }

      // ── MATCH ACTIVE HAND FROM MEDIAPIPE HANDS (hl) ──
      let activeHand = null;
      if (hl && hl.length > 0) {
        const targetWristPt = pl && pl[wristIdx] && pl[wristIdx].visibility > 0.15 ? pl[wristIdx] : activeWrist;
        const otherWristPt = pl && pl[otherWristIdx] && pl[otherWristIdx].visibility > 0.25 ? pl[otherWristIdx] : null;

        if (hl.length === 1) {
          const h = hl[0];
          let isBelongToActive = true;
          if (targetWristPt && otherWristPt) {
            const dTarget = Math.hypot(h[0].x - targetWristPt.x, h[0].y - targetWristPt.y);
            const dOther = Math.hypot(h[0].x - otherWristPt.x, h[0].y - otherWristPt.y);
            if (dOther < 0.22 && dTarget > dOther + 0.15) {
              isBelongToActive = false;
            }
          } else if (!targetWristPt && otherWristPt) {
            const dOther = Math.hypot(h[0].x - otherWristPt.x, h[0].y - otherWristPt.y);
            if (dOther < 0.22) {
              isBelongToActive = false;
            }
          }
          if (isBelongToActive) {
            activeHand = h;
          }
        } else {
          let bestHand = null;
          let bestDist = Infinity;
          hl.forEach((h) => {
            const dTarget = targetWristPt
              ? Math.hypot(h[0].x - targetWristPt.x, h[0].y - targetWristPt.y)
              : pl && pl[shIdx]
              ? Math.hypot(h[0].x - pl[shIdx].x, h[0].y - pl[shIdx].y)
              : isLeft
              ? h[0].x
              : 1 - h[0].x;
            if (dTarget < bestDist) {
              bestDist = dTarget;
              bestHand = h;
            }
          });
          activeHand = bestHand;
        }
      }

      // ── CALCULATE ACTIVE HAND POINT: CENTER OF PALM & FINGERS ──
      let activeHandPoint = null;
      let activePalmCenter = null;

      if (activeHand) {
        const palmX = (activeHand[0].x + activeHand[5].x + activeHand[9].x + activeHand[13].x + activeHand[17].x) / 5;
        const palmY = (activeHand[0].y + activeHand[5].y + activeHand[9].y + activeHand[13].y + activeHand[17].y) / 5;
        activePalmCenter = { x: palmX, y: palmY };

        const fingersX =
          (activeHand[4].x + activeHand[8].x + activeHand[12].x + activeHand[16].x + activeHand[20].x) / 5;
        const fingersY =
          (activeHand[4].y + activeHand[8].y + activeHand[12].y + activeHand[16].y + activeHand[20].y) / 5;

        activeHandPoint = {
          x: (palmX + fingersX) / 2,
          y: (palmY + fingersY) / 2,
        };
      } else if (pl && pl[wristIdx] && pl[wristIdx].visibility > 0.2) {
        const pWr = pl[wristIdx];
        const pIdx = pl[indexIdx];
        const pPnk = pl[pinkyIdx];
        const pThm = pl[thumbIdx];

        if (pIdx && pPnk && pIdx.visibility > 0.15 && pPnk.visibility > 0.15) {
          const fCount = pThm && pThm.visibility > 0.15 ? 3 : 2;
          const fX = (pIdx.x + pPnk.x + (pThm && pThm.visibility > 0.15 ? pThm.x : 0)) / fCount;
          const fY = (pIdx.y + pPnk.y + (pThm && pThm.visibility > 0.15 ? pThm.y : 0)) / fCount;
          activeHandPoint = {
            x: (pWr.x + fX * 2) / 3,
            y: (pWr.y + fY * 2) / 3,
          };
          activePalmCenter = { x: (pWr.x + fX) / 2, y: (pWr.y + fY) / 2 };
        } else if (pl[elIdx] && pl[elIdx].visibility > 0.2) {
          const dx = pWr.x - pl[elIdx].x;
          const dy = pWr.y - pl[elIdx].y;
          activeHandPoint = {
            x: pWr.x + dx * 0.38,
            y: pWr.y + dy * 0.38,
          };
          activePalmCenter = { x: pWr.x + dx * 0.2, y: pWr.y + dy * 0.2 };
        } else {
          activeHandPoint = { x: pWr.x, y: pWr.y };
          activePalmCenter = { x: pWr.x, y: pWr.y };
        }
      }

      if (!activeHandPoint && usingMouseFallback) {
        activeHandPoint = mouseCoordRef.current;
        activePalmCenter = mouseCoordRef.current;
      }
      if (!activeWrist && usingMouseFallback) {
        activeWrist = activeHandPoint;
      }

      // null = not measured in this frame. No defaults and no synthetic values.
      let shoulderAngle = null,
        elbowAngle = null,
        verticalAngle = null,
        trunkLean = 0,
        compDetected = false;
      let postureOk = false;
      let shDist = 0.35,
        currentMidX = 0.5,
        normDist = 0.5,
        shoulderTilt = 0;
      let isXOk = false,
        isDistOk = false,
        isTiltOk = true;
      let isRomDistOk = false,
        romDistStatus = "waiting",
        romDistMsg = "Waiting for camera...",
        isArmFramed = false;

      if (pl) {
        const sh = pl[shIdx],
          otherSh = pl[otherShIdx],
          el = pl[elIdx],
          wr = pl[wristIdx],
          hip = pl[hipIdx],
          otherHip = pl[otherHipIdx];

        if (sh && otherSh && sh.visibility > 0.35 && otherSh.visibility > 0.35) {
          postureOk = true;
          const lSh = pl[11];
          const rSh = pl[12];
          if (lSh && rSh && lSh.visibility > 0.35 && rSh.visibility > 0.35) {
            shDist = Math.abs(lSh.x - rSh.x);
            currentMidX = (lSh.x + rSh.x) / 2;
            normDist = clamp((shDist - 0.15) / (0.55 - 0.15), 0.05, 0.95);
            isXOk = currentMidX >= 0.36 && currentMidX <= 0.64;
            isDistOk = shDist >= 0.25 && shDist <= 0.48;
            let rawTilt = (Math.atan2(rSh.y - lSh.y, rSh.x - lSh.x) * 180) / Math.PI;
            if (rawTilt > 90) rawTilt -= 180;
            if (rawTilt < -90) rawTilt += 180;
            shoulderTilt = Math.round(rawTilt);
            isTiltOk = Math.abs(shoulderTilt) <= 12;
          }

          const shPt = pl[shIdx];
          const elPt = pl[elIdx];
          const wrPt = pl[wristIdx];
          const jointsInMargin = (pt, margin = 0.05) =>
            !pt || pt.visibility < 0.25 || (pt.x >= margin && pt.x <= 1 - margin && pt.y >= margin && pt.y <= 1 - margin);
          isArmFramed = jointsInMargin(shPt) && jointsInMargin(elPt) && jointsInMargin(wrPt);

          if (shDist > 0.26) {
            romDistStatus = "too_close";
            romDistMsg = "⚠️ Too close to camera! Please step back 2–3 meters";
            isRomDistOk = false;
          } else if (shDist < 0.08) {
            romDistStatus = "too_far";
            romDistMsg = "Too far back — step slightly closer";
            isRomDistOk = false;
          } else if (!isXOk) {
            romDistStatus = "off_center";
            romDistMsg = "Please center yourself in front of the camera";
            isRomDistOk = false;
          } else if (!isArmFramed) {
            romDistStatus = "edge_clipped";
            romDistMsg = "Arm touches screen edge — step back a bit more";
            isRomDistOk = false;
          } else {
            romDistStatus = "perfect";
            romDistMsg = "Perfect distance! Entire arm fits in frame ✓";
            isRomDistOk = true;
          }

          // Angles use display-space landmarks (mirror and crop corrected), so they are aspect-correct.
          // shoulderAngle = abduction: upper arm vs trunk-down (shoulder→hip). 0 = hanging, 90 = horizontal, 180 = overhead.
          // verticalAngle = elevation: upper arm vs image vertical. elbowAngle = interior elbow angle (180 = straight).
          const dSh = plD?.[shIdx];
          const dEl = plD?.[elIdx];
          const dWr = plD?.[wristIdx];
          const dHip = plD?.[hipIdx];
          if (dSh && dEl && dSh.visibility > 0.5 && dEl.visibility > 0.5) {
            const upperVec = vecSub(dEl, dSh);
            const downVec = dHip && dHip.visibility > 0.5 ? vecSub(dHip, dSh) : { x: 0, y: 1 };
            shoulderAngle = Math.round(vecAngle(upperVec, downVec));
            verticalAngle = Math.round(vecAngle(upperVec, { x: 0, y: 1 }));
          }
          if (dSh && dEl && dWr && dEl.visibility > 0.5 && dWr.visibility > 0.5) {
            elbowAngle = Math.round(vecAngle(vecSub(dSh, dEl), vecSub(dWr, dEl)));
          }
          if (hip && otherHip) {
            const midSh = { x: (sh.x + otherSh.x) / 2, y: (sh.y + otherSh.y) / 2 };
            const midHip = { x: (hip.x + otherHip.x) / 2, y: (hip.y + otherHip.y) / 2 };
            const vTrunk = vecSub(midSh, midHip);
            trunkLean = Math.round(Math.abs((Math.atan2(vTrunk.x, -vTrunk.y) * 180) / Math.PI));
            compDetected = trunkLean > CLINICAL_REACH_COMP_THRESHOLD;
          }
        }
      }

      livePostureRef.current = {
        isXOk,
        isDistOk,
        isTiltOk,
        isRomDistOk,
        romDistStatus,
        romDistMsg,
        isArmFramed,
        tiltDeg: shoulderTilt,
        currentMidX,
        shDist,
        normDist,
        trunkLean,
        compDetected,
      };

      if (shoulderAngle != null) {
        angleAccRef.current.shoulder.push(shoulderAngle);
        if (angleAccRef.current.shoulder.length > 5000) angleAccRef.current.shoulder.shift();
      }
      if (elbowAngle != null) {
        angleAccRef.current.elbow.push(elbowAngle);
        if (angleAccRef.current.elbow.length > 5000) angleAccRef.current.elbow.shift();
      }

      telemetryRef.current = {
        shoulder: shoulderAngle,
        elbow: elbowAngle,
        vertical: verticalAngle,
        lean: trunkLean,
        comp: compDetected,
        fps: Math.round(1 / (dt || 0.033)),
        tilt: shoulderTilt,
        tiltOk: isTiltOk,
        xOk: isXOk,
        distOk: isDistOk,
      };

      if (now - lastTelemetryUiUpdateRef.current > 250) {
        lastTelemetryUiUpdateRef.current = now;
        setIsPostureAligned(postureOk && isTiltOk && isXOk && isDistOk && !compDetected);
        setTelemetry({ ...telemetryRef.current });
        setLivePosture({ ...livePostureRef.current });
      }

      const hasLiveWebcam = Boolean(
        videoRef.current &&
          videoRef.current.readyState >= 2 &&
          videoRef.current.videoWidth > 0 &&
          !usingMouseFallback
      );

      // 1. Background
      drawClinicalStageBackground(ctx, w, h, test.color, hasLiveWebcam);

      // 2. Skeletal tracking
      if (pl) {
        drawSkeletalOverlay(
          ctx,
          w,
          h,
          pl,
          hl,
          activeArm,
          test.color,
          postureOk,
          test.id === "test5_romSweep" ? null : activeHandPoint
        );
      } else {
        drawHolographicAvatar(ctx, w, h, activeArm, activeHandPoint, test.color, postureOk);
      }

      if (step === "briefing") {
        drawCameraPostureFramingHUD(ctx, w, h, pl, livePostureRef.current, test.color);
      } else if (step === "precheck") {
        // Framing + steady hold. No target is forced: the live shoulder is the pivot.
        const pre = romPrecheck(plD, activeArm);
        if (pre.ok) {
          t5PrecheckHoldRef.current = Math.min(1.5, t5PrecheckHoldRef.current + dt);
        } else {
          t5PrecheckHoldRef.current = Math.max(0, t5PrecheckHoldRef.current - dt * 1.5);
        }
        const progress = clamp(t5PrecheckHoldRef.current / 1.0, 0, 1);
        drawRomPrecheckFramingHUD(ctx, w, h, pre, progress, test.color);
        const key = `${pre.ok}|${pre.message}|${Math.round(progress * 10)}`;
        if (key !== romPrecheckKeyRef.current) {
          romPrecheckKeyRef.current = key;
          setRomPrecheckView({ ok: pre.ok, message: pre.message, progress });
        }
      }

      if (step === "active" && !isPaused) {
        if (test.id === "test1_grossReach") {
          const zIdx = t1ZoneIdxRef.current;
          const zonesList = test.zones;
          const currentZone = zonesList[zIdx];

          if (currentZone) {
            let targetCoord = { x: 0.5, y: 0.36 };
            if (pl && pl[0]) {
              if (currentZone.id === "mouth") {
                if (pl[9] && pl[10] && pl[9].visibility > 0.25 && pl[10].visibility > 0.25) {
                  targetCoord = { x: (pl[9].x + pl[10].x) / 2, y: (pl[9].y + pl[10].y) / 2 };
                } else {
                  targetCoord = { x: pl[0].x, y: pl[0].y + 0.055 };
                }
              } else if (currentZone.id === "top_head") {
                targetCoord = { x: pl[0].x, y: Math.max(0.08, pl[0].y - 0.22) };
              } else if (currentZone.id === "behind_head") {
                if (isRight) {
                  targetCoord = {
                    x: pl[7] && pl[7].visibility > 0.2 ? pl[7].x + 0.04 : pl[11] ? pl[11].x * 1.05 : 0.62,
                    y: pl[7] && pl[7].visibility > 0.2 ? pl[7].y - 0.02 : pl[0] ? pl[0].y - 0.04 : 0.25,
                  };
                } else {
                  targetCoord = {
                    x: pl[8] && pl[8].visibility > 0.2 ? pl[8].x - 0.04 : pl[12] ? pl[12].x * 0.95 : 0.38,
                    y: pl[8] && pl[8].visibility > 0.2 ? pl[8].y - 0.02 : pl[0] ? pl[0].y - 0.04 : 0.25,
                  };
                }
              }
            } else {
              if (currentZone.id === "mouth") targetCoord = { x: 0.5, y: 0.36 };
              else if (currentZone.id === "top_head") targetCoord = { x: 0.5, y: 0.18 };
              else if (currentZone.id === "behind_head") targetCoord = { x: isRight ? 0.62 : 0.38, y: 0.26 };
            }

            let holdProgress = 0;
            if (activeHandPoint) {
              t1KinematicsRef.current.feed(activeHandPoint.x, activeHandPoint.y);
              let d = ptDist(activeHandPoint, targetCoord);
              if (activeHand) {
                if (activePalmCenter) d = Math.min(d, ptDist(activePalmCenter, targetCoord));
                if (activeHand[8]) d = Math.min(d, ptDist(activeHand[8], targetCoord));
                if (activeHand[12]) d = Math.min(d, ptDist(activeHand[12], targetCoord));
                if (activeHand[4]) d = Math.min(d, ptDist(activeHand[4], targetCoord));
              }

              if (d < CLINICAL_REACH_TARGET_RADIUS) {
                if (!t1HoldStartRef.current) t1HoldStartRef.current = Date.now();
                const heldDuration = Date.now() - t1HoldStartRef.current;
                holdProgress = clamp(heldDuration / 600, 0, 1);

                if (holdProgress >= 1) {
                  playAudioFeedback("hit");
                  const nowTs = Date.now();
                  const lat = nowTs - t1ZoneStartRef.current;
                  const score =
                    lat <= CLINICAL_REACH_FAST_THRESHOLD && !compDetected
                      ? 3
                      : lat <= CLINICAL_REACH_SLOW_THRESHOLD || compDetected
                      ? 2
                      : 1;

                  const t1Kin = t1KinematicsRef.current.finalizeTask({
                    completionTimestamp: nowTs,
                    targetCoord,
                  });

                  t1RecordedZonesRef.current.push({
                    zone: currentZone.id,
                    success: true,
                    latency_ms: lat,
                    completionTime_ms: t1Kin.completionTime_ms,
                    reactionLatency_ms: t1Kin.reactionLatency_ms,
                    avgVelocity: t1Kin.avgVelocity,
                    peakVelocity: t1Kin.peakVelocity,
                    trajectorySmoothness: t1Kin.trajectorySmoothness,
                    correctiveMovements: t1Kin.correctiveMovements,
                    pathLength: t1Kin.pathLength,
                    directnessRatio: t1Kin.directnessRatio,
                    downsampledPath: t1Kin.downsampledPath,
                    shoulderAngle,
                    elbowAngle,
                    compensationDetected: compDetected,
                    score,
                  });
                  t1ZonesDoneRef.current[currentZone.id] = true;

                  if (zIdx < zonesList.length - 1) {
                    t1ZoneIdxRef.current = zIdx + 1;
                    const nextTs = Date.now();
                    t1ZoneStartRef.current = nextTs;
                    t1HoldStartRef.current = null;
                    t1KinematicsRef.current.startTask(nextTs);
                  } else {
                    finalizeCurrentTestRef.current?.();
                  }
                }
              } else {
                t1HoldStartRef.current = null;
              }
            }

            drawTest1Zones(
              ctx,
              w,
              h,
              currentZone.id,
              targetCoord,
              activeHandPoint,
              holdProgress,
              t1ZonesDoneRef.current,
              test.color
            );
          }
        } else if (test.id === "test2_objectTransfer") {
          const held = t2HeldBlockRef.current;
          let pickProg = 0,
            dropProg = 0;

          if (activeHandPoint) {
            const handScrX = activeHandPoint.x;
            const handScrY = activeHandPoint.y;

            if (!held) {
              t2WallBlockedRef.current = false;
              t2CrossedDividerRef.current = false;

              const dPick = Math.hypot(handScrX - t2BlockPosRef.current.x, handScrY - t2BlockPosRef.current.y);
              if (dPick < CLINICAL_TRANSFER_PICK_RADIUS) {
                if (!t2PickStartRef.current) t2PickStartRef.current = Date.now();
                pickProg = clamp((Date.now() - t2PickStartRef.current) / CLINICAL_TRANSFER_DWELL_PICK_MS, 0, 1);
                if (pickProg >= 1) {
                  playAudioFeedback("tick");
                  const pickTs = Date.now();
                  t2HeldBlockRef.current = true;
                  t2CrossedDividerRef.current = false;
                  t2WallBlockedRef.current = false;
                  t2PickStartRef.current = null;
                  t2TrialWallBouncesRef.current = 0;
                  t2PickTsRef.current = pickTs;
                  t2KinematicsRef.current.startTask(pickTs);
                }
              } else {
                t2PickStartRef.current = null;
              }
            } else {
              t2KinematicsRef.current.feed(handScrX, handScrY);
              const prevBlocked = t2WallBlockedRef.current;
              if (handScrX >= 0.46 && handScrX <= 0.54) {
                if (handScrY > CLINICAL_TRANSFER_WALL_CLEAR_Y) {
                  t2WallBlockedRef.current = true;
                } else {
                  t2WallBlockedRef.current = false;
                  t2CrossedDividerRef.current = true;
                }
              } else if (handScrX > 0.54) {
                if (!t2CrossedDividerRef.current) {
                  t2WallBlockedRef.current = true;
                } else {
                  t2WallBlockedRef.current = false;
                }
              } else {
                t2WallBlockedRef.current = false;
              }

              if (!prevBlocked && t2WallBlockedRef.current) {
                t2MissesRef.current += 1;
                t2TrialWallBouncesRef.current += 1;
                setT2LiveStats((s) => ({ ...s, misses: t2MissesRef.current }));
              }

              const insideTargetBin =
                handScrX >= 0.62 && handScrX <= 0.88 && handScrY >= 0.5 && handScrY <= 0.82;

              if (insideTargetBin && t2CrossedDividerRef.current) {
                if (!t2DropStartRef.current) t2DropStartRef.current = Date.now();
                dropProg = clamp((Date.now() - t2DropStartRef.current) / CLINICAL_TRANSFER_DWELL_DROP_MS, 0, 1);
                if (dropProg >= 1) {
                  playAudioFeedback("hit");
                  const dropTs = Date.now();
                  const t2Kin = t2KinematicsRef.current.finalizeTask({
                    completionTimestamp: dropTs,
                    extraCorrections: t2TrialWallBouncesRef.current,
                  });

                  const reachToPick_ms = t2PickTsRef.current && t2CycleStartRef.current
                    ? Math.max(100, t2PickTsRef.current - t2CycleStartRef.current)
                    : 300;
                  const transitTime_ms = t2PickTsRef.current
                    ? Math.max(100, dropTs - t2PickTsRef.current)
                    : t2Kin.completionTime_ms;
                  const totalTransferCycle_ms = t2CycleStartRef.current
                    ? Math.max(200, dropTs - t2CycleStartRef.current)
                    : reachToPick_ms + transitTime_ms;

                  t2TransfersRef.current += 1;
                  setT2LiveStats((s) => ({ ...s, transfers: t2TransfersRef.current }));
                  t2TrialsRef.current.push({
                    transferIdx: t2TransfersRef.current,
                    success: true,
                    reachToPick_ms: Math.round(reachToPick_ms),
                    transitTime_ms: Math.round(transitTime_ms),
                    totalTransferCycle_ms: Math.round(totalTransferCycle_ms),
                    pickTime_ms: Math.round(reachToPick_ms),
                    dropTime_ms: Math.round(transitTime_ms),
                    completionTime_ms: t2Kin.completionTime_ms,
                    avgVelocity: t2Kin.avgVelocity,
                    peakVelocity: t2Kin.peakVelocity,
                    trajectorySmoothness: t2Kin.trajectorySmoothness,
                    correctiveMovements: t2Kin.correctiveMovements,
                    wallCollisions: t2TrialWallBouncesRef.current,
                    pathLength: t2Kin.pathLength,
                    directnessRatio: t2Kin.directnessRatio,
                    downsampledPath: t2Kin.downsampledPath,
                    elbowAngle,
                    shoulderAngle,
                  });
                  t2HeldBlockRef.current = false;
                  t2CrossedDividerRef.current = false;
                  t2WallBlockedRef.current = false;
                  t2TrialWallBouncesRef.current = 0;
                  t2DropStartRef.current = null;
                  t2PickTsRef.current = null;
                  t2CycleStartRef.current = Date.now();
                  t2BlockPosRef.current = {
                    x: 0.15 + Math.random() * 0.18,
                    y: 0.54 + Math.random() * 0.22,
                  };
                }
              } else {
                t2DropStartRef.current = null;
              }
            }
          }

          drawTest2Transfer(
            ctx,
            w,
            h,
            t2BlockPosRef.current,
            held,
            activeHandPoint,
            pickProg,
            dropProg,
            t2TransfersRef.current,
            test.color,
            t2WallBlockedRef.current,
            t2CrossedDividerRef.current
          );
        } else if (test.id === "test3_pinch") {
          const pIdx = t3PoseIdxRef.current;
          const poseItem = test.poses[pIdx];
          if (!poseItem) {
            return;
          }

          let distVal = 0.25;
          let conditionMet = false;

          let activeHandLandmarks = null;
          if (hl && hl.length > 0) {
            if (hl.length === 1) {
              activeHandLandmarks = hl[0];
            } else if (activeWrist) {
              let minD = Infinity;
              hl.forEach((hand) => {
                const d = Math.hypot(hand[0].x - activeWrist.x, hand[0].y - activeWrist.y);
                if (d < minD) {
                  minD = d;
                  activeHandLandmarks = hand;
                }
              });
            } else {
              activeHandLandmarks = hl[0];
            }
          }

          if (activeHandLandmarks) {
            const lms = activeHandLandmarks;
            const palmLen = Math.max(0.06, ptDist(lms[0], lms[9]));
            if (pIdx === 0) {
              const spread =
                (ptDist(lms[0], lms[4]) +
                  ptDist(lms[0], lms[8]) +
                  ptDist(lms[0], lms[12]) +
                  ptDist(lms[0], lms[16]) +
                  ptDist(lms[0], lms[20])) /
                5;
              distVal = spread;
              conditionMet = spread >= 0.16 || spread / palmLen >= 1.65;
            } else {
              const tipIdx = pIdx === 1 ? 8 : pIdx === 2 ? 12 : pIdx === 3 ? 16 : 20;
              const gap = ptDist(lms[4], lms[tipIdx]);
              distVal = gap;
              conditionMet = gap <= 0.048 || gap / palmLen <= 0.28;
            }
          } else if (usingMouseFallback) {
            distVal = 0.03;
            conditionMet = true;
          }

          const feedPt = activeHandLandmarks ? (pIdx === 0 ? activeHandLandmarks[8] : activeHandLandmarks[4]) : activeHandPoint;
          if (feedPt) {
            t3KinematicsRef.current.feed(feedPt.x, feedPt.y);
          }

          let holdProg = 0;
          if (conditionMet) {
            if (!t3HoldStartRef.current) t3HoldStartRef.current = Date.now();
            holdProg = clamp((Date.now() - t3HoldStartRef.current) / CLINICAL_PINCH_DWELL_MS, 0, 1);
            if (holdProg >= 1) {
              playAudioFeedback("hit");
              const nowTs = Date.now();
              const t3Kin = t3KinematicsRef.current.finalizeTask({
                completionTimestamp: nowTs,
              });

              const touchLatency_ms = t3PoseStartRef.current
                ? Math.max(200, Date.now() - t3PoseStartRef.current)
                : 850;

              let speedBonus = 0;
              let speedRating = "normal";
              if (touchLatency_ms <= 1200) {
                speedBonus = 1.0;
                speedRating = "rapid";
              } else if (touchLatency_ms <= 2500) {
                speedBonus = 0.5;
                speedRating = "fluid";
              } else {
                speedBonus = 0.0;
                speedRating = "delayed";
              }

              const baseScore =
                pIdx === 0
                  ? distVal >= 0.22
                    ? 3
                    : 2
                  : distVal <= CLINICAL_PINCH_CLEAN_THRESHOLD
                  ? 3
                  : distVal <= CLINICAL_PINCH_PARTIAL_THRESHOLD
                  ? 2
                  : 1;

              const totalPoseScore = parseFloat((baseScore + speedBonus).toFixed(1));

              t3AttemptsRef.current.push({
                finger: poseItem.id,
                label: poseItem.label,
                success: true,
                accuracy: distVal,
                dwellActual_ms: CLINICAL_PINCH_DWELL_MS,
                completionTime_ms: t3Kin.completionTime_ms,
                timeToTouch_ms: Math.round(touchLatency_ms),
                speedBonus,
                speedRating,
                avgVelocity: t3Kin.avgVelocity,
                peakVelocity: t3Kin.peakVelocity,
                trajectorySmoothness: t3Kin.trajectorySmoothness,
                correctiveMovements: t3Kin.correctiveMovements,
                baseScore,
                score: totalPoseScore,
              });

              t3HoldStartRef.current = null;
              if (pIdx < test.poses.length - 1) {
                t3PoseIdxRef.current = pIdx + 1;
                const nextTs = Date.now();
                t3PoseStartRef.current = nextTs;
                t3KinematicsRef.current.startTask(nextTs);
              } else {
                t3PoseIdxRef.current = test.poses.length;
                finalizeCurrentTestRef.current?.();
              }
            }
          } else {
            t3HoldStartRef.current = null;
          }

          drawTest3Pinch(ctx, w, h, hl, pIdx, distVal, holdProg, test.color);
        } else if (test.id === "test4_reactionStrike") {
          const currentTarget = t4TargetPosRef.current;
          const trIdx = t4TrialIdxRef.current;

          if (currentTarget && activeHandPoint) {
            t4KinematicsRef.current.feed(activeHandPoint.x, activeHandPoint.y);
            const d = ptDist(activeHandPoint, currentTarget);

            if (t4PrevWristRef.current) {
              const speed = ptDist(activeHandPoint, t4PrevWristRef.current) / (dt || 0.033);
              const accel = (speed - t4PrevSpeedRef.current) / (dt || 0.033);
              const jerk = Math.abs(accel - t4PrevAccelRef.current);
              t4JerksRef.current.push(jerk);
              t4TrialJerksRef.current.push(jerk);
              t4PrevSpeedRef.current = speed;
              t4PrevAccelRef.current = accel;
            }
            t4PrevWristRef.current = activeHandPoint;

            if (d < CLINICAL_REACTION_TARGET_RADIUS) {
              const nowTs = Date.now();
              const rt = nowTs - t4SpawnTimeRef.current;
              playAudioFeedback("hit");
              t4IsHitRef.current = true;
              t4HitMsgRef.current = `${rt}ms`;

              const t4Kin = t4KinematicsRef.current.finalizeTask({
                completionTimestamp: nowTs,
                targetCoord: currentTarget,
              });

              const trialJerk = t4TrialJerksRef.current.length
                ? t4TrialJerksRef.current.reduce((a, b) => a + b, 0) / t4TrialJerksRef.current.length
                : 0.12;

              const reactionBonus =
                rt <= 200
                  ? 1.0
                  : rt <= 400
                  ? 1.0 - ((rt - 200) / 200) * 0.3
                  : rt <= 800
                  ? 0.7 - ((rt - 400) / 400) * 0.4
                  : Math.max(0, 0.3 - ((rt - 800) / 400) * 0.3);
              const smoothBonus = clamp(0.5 * (1 - trialJerk * 6), 0, 0.5);
              const trialScore = parseFloat((reactionBonus + smoothBonus).toFixed(2));

              t4TrialsRef.current.push({
                hit: true,
                reactionTime_ms: rt,
                initiationTime_ms: t4Kin.reactionLatency_ms,
                completionTime_ms: t4Kin.completionTime_ms,
                avgVelocity: t4Kin.avgVelocity,
                peakVelocity: t4Kin.peakVelocity,
                trajectorySmoothness: t4Kin.trajectorySmoothness,
                correctiveMovements: t4Kin.correctiveMovements,
                pathLength: t4Kin.pathLength,
                directnessRatio: t4Kin.directnessRatio,
                downsampledPath: t4Kin.downsampledPath,
                trajectoryJerk: parseFloat(trialJerk.toFixed(3)),
                score: trialScore,
              });

              setT4LiveStats({
                trialIdx: trIdx,
                lastRT: rt,
                hits: t4TrialsRef.current.filter((t) => t.hit).length,
                lastScore: trialScore,
              });

              t4TargetPosRef.current = null;
              setTimeout(() => {
                t4IsHitRef.current = false;
                t4HitMsgRef.current = "";
                if (trIdx < CLINICAL_REACTION_TRIALS - 1) {
                  t4TrialIdxRef.current = trIdx + 1;
                  t4TrialJerksRef.current = [];
                  const spawnTs = Date.now();
                  t4TargetPosRef.current = {
                    x: 0.22 + Math.random() * 0.56,
                    y: 0.26 + Math.random() * 0.44,
                  };
                  t4SpawnTimeRef.current = spawnTs;
                  t4KinematicsRef.current.startTask(spawnTs);
                  setT4LiveStats((s) => ({ ...s, trialIdx: trIdx + 1 }));
                } else {
                  finalizeCurrentTestRef.current?.();
                }
              }, 600);
            }
          }

          drawTest4Reaction(
            ctx,
            w,
            h,
            currentTarget,
            trIdx,
            CLINICAL_REACTION_TRIALS,
            t4IsHitRef.current,
            t4HitMsgRef.current,
            test.color
          );
        } else if (test.id === "test5_romSweep") {
          // Measure this frame from the selected arm's landmarks, then fold it into the test state.
          const frame = computeRomFrame(plD, activeArm, t5PrevFrameRef.current);
          t5PrevFrameRef.current = frame.valid ? frame : null;
          updateRomState(t5RomStateRef.current, frame, Date.now() / 1000);
          drawTest5ROM(ctx, w, h, frame, t5RomStateRef.current, test.color);
        }
      }

      ctx.restore();
      animFrameRef.current = requestAnimationFrame(loop);
    };

    animFrameRef.current = requestAnimationFrame(loop);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [step, test, activeArm, usingMouseFallback, isPaused]);

  const handleCanvasMouseMove = (e) => {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const clientX = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const clientY = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    mouseCoordRef.current = { x: clientX, y: clientY };
  };

  const circumference = 2 * Math.PI * 46;
  const timerRatio = timeLeft / test.duration;
  const isLowTime = timeLeft <= 10 && step === "active";

  return (
    <div className="w-full h-full flex flex-col items-center bg-black overflow-hidden relative">
      {/* ── TOP MODES BAR ── */}
      <TopModesBar
        allTests={allTests}
        currentTestIdx={currentTestIdx}
        onSelectTest={onSelectTest}
        layoutMode={layoutMode}
        setLayoutMode={setLayoutMode}
        activeArm={activeArm}
        onChangeActiveArm={onChangeActiveArm}
      />

      {/* ── PHASE: ROM SWEEP PRECHECK ── */}
      {step === "precheck" && (
        <PrecheckScreen
          activeArm={activeArm}
          onChangeActiveArm={onChangeActiveArm}
          view={romPrecheckView}
          onStart={handleStartFromPrecheck}
        />
      )}

      {/* ── PHASE: BRIEFING SCREEN ── */}
      {step === "briefing" && (
        <BriefingScreen
          test={test}
          activeArm={activeArm}
          cameraReady={cameraReady}
          livePosture={livePosture}
          briefingCountdown={briefingCountdown}
          isBriefingPaused={isBriefingPaused}
          setIsBriefingPaused={setIsBriefingPaused}
          onStart={handleStartFromBriefing}
          onOpenCalibration={onOpenCalibration}
          onExit={onExit}
        />
      )}

      {/* ── MAIN STAGE WORKSPACE ── */}
      <div
        className="w-full overflow-hidden"
        style={
          step === "briefing"
            ? { position: "fixed", top: "-9999px", left: "-9999px", opacity: 0, pointerEvents: "none", width: "1px", height: "1px" }
            : { flex: 1, position: "relative", width: "100%", height: "100%", display: "flex" }
        }
      >
        {/* Split View Sidebar (Only rendered in split view when not in briefing) */}
        {layoutMode === "split" && step !== "briefing" && (
          <SplitViewSidebar
            test={test}
            activeArm={activeArm}
            t1ZoneIdx={t1ZoneIdxRef.current}
            t3PoseIdx={t3PoseIdxRef.current}
            telemetry={telemetry}
            timeLeft={timeLeft}
            isLowTime={isLowTime}
            isPaused={isPaused}
            setIsPaused={setIsPaused}
            onFinalize={() => finalizeCurrentTestRef.current?.()}
          />
        )}

        <div
          ref={stageContainerRef}
          style={{
            ...S.stageContainer(isFullscreen),
            flex: 1,
            width: layoutMode === "split" ? "auto" : undefined,
            position: "relative",
            opacity: 1,
          }}
        >
          {/* Video & Interactive Canvas */}
          <video ref={videoRef} autoPlay playsInline muted style={S.videoElement} />
          <canvas
            ref={canvasRef}
            style={S.canvasOverlay}
            onMouseMove={handleCanvasMouseMove}
            onClick={() => {
              if (!usingMouseFallback) setUsingMouseFallback(true);
            }}
          />

          {/* Active / Countdown Stage HUD and Overlays */}
          {(step === "active" || step === "countdown") && (
            <ActiveStageOverlay
              test={test}
              activeArm={activeArm}
              isPostureAligned={isPostureAligned}
              cameraReady={cameraReady}
              usingMouseFallback={usingMouseFallback}
              setUsingMouseFallback={setUsingMouseFallback}
              startCamera={startCamera}
              step={step}
              countdown={countdown}
              isLowTime={isLowTime}
              isPaused={isPaused}
              setIsPaused={setIsPaused}
              timeLeft={timeLeft}
              circumference={circumference}
              timerRatio={timerRatio}
              telemetry={telemetry}
              t1ZoneIdx={t1ZoneIdxRef.current}
              t2WallBlocked={t2WallBlockedRef.current}
              t2HeldBlock={t2HeldBlockRef.current}
              t2CrossedDivider={t2CrossedDividerRef.current}
              t2Transfers={t2LiveStats.transfers}
              t2Misses={t2LiveStats.misses}
              t4LiveStats={t4LiveStats}
              t3PoseIdx={t3PoseIdxRef.current}
              isDrawerOpen={isDrawerOpen}
              setIsDrawerOpen={setIsDrawerOpen}
              onFinalize={() => finalizeCurrentTestRef.current?.()}
              onSkip={onSkip}
              onExit={onExit}
            />
          )}

          {/* Auto-Transition Result Modal */}
          {step === "auto_transition" && currentResult && (
            <TestResultModal
              test={test}
              currentResult={currentResult}
              autoAdvanceSeconds={autoAdvanceSeconds}
              onComplete={onComplete}
              isPaused={isPaused}
              onTogglePause={() => setIsPaused((p) => !p)}
            />
          )}

          {cameraError && (
            <div
              style={{
                position: "absolute",
                bottom: 16,
                background: "rgba(239, 68, 68, 0.88)",
                color: "#fff",
                padding: "6px 14px",
                borderRadius: "8px",
                fontSize: "0.8rem",
                zIndex: 20,
              }}
            >
              {cameraError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
