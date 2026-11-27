// Track B only (clinical battery). Track A (game-session metrics) was retired from the
// assessment module; game session models are still used by the games themselves.
const AssessmentSession   = require('../models/assessmentSession.model');
const ClinicalTestSession = require('../models/clinicalTestSession.model');

const { computeClinicalMetrics, classifyImprovement } = require('../utils/clinicalMetrics');
const { saveUserMatrixFiles, listUserFiles, USER_FILES_BASE_DIR } = require('../utils/matrixFileStorage');
const path = require('path');
const fs   = require('fs');

// ─── Helpers ─────────────────────────────────────────────────────────────────

// Clinical fields compared between two assessments and their MCID thresholds (clinicalMetrics.MCID).
const MCID_COMPARED_FIELDS = [
  'gross_totalScore',
  'transfer_blocksTransferred',
  'pinch_totalScore',
  'reaction_reactionScore',
  'rom_totalScore',
  'clinical_overallScore',
];

const safeNum = (v, fallback = null) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

// ─── CREATE ASSESSMENT ────────────────────────────────────────────────────────
/**
 * POST /api/assessment/
 * Body: { phase, label }   (track is always 'clinical'; game fields are ignored)
 */
exports.createAssessment = async (req, res) => {
  try {
    // Only the clinical battery (Track B) is offered. `track` and `prescribedGames` in the
    // body are ignored so old clients cannot create game-track assessments.
    const { phase, label = '' } = req.body;

    if (!phase || !['pre', 'ongoing', 'post'].includes(phase)) {
      return res.status(400).json({ success: false, message: 'Invalid phase. Must be pre, ongoing, or post.' });
    }

    const assessment = await AssessmentSession.create({
      user:            req.user._id,
      phase,
      track:           'clinical',
      label:           String(label || '').slice(0, 80),
      status:          'in_progress',
      prescribedGames: [],
    });

    res.status(201).json({ success: true, assessment });
  } catch (err) {
    console.error('[createAssessment]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── LINK GAME SESSION (Track A) ─────────────────────────────────────────────
/**
 * PATCH /api/assessment/:id/link-session
 * Body: { gameType, gameSessionId }
 * DEPRECATED: Track A (game sessions) was retired. Kept only so game pages that still call
 * it do not error. The assessment flow no longer launches games, so it is not called from there.
 */
exports.linkGameSession = async (req, res) => {
  try {
    const { gameType, gameSessionId } = req.body;
    const assessment = await AssessmentSession.findOne({ _id: req.params.id, user: req.user._id });

    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found.' });
    }
    if (assessment.status === 'completed') {
      return res.status(400).json({ success: false, message: 'Assessment already completed.' });
    }

    // Find the matching prescribed game and update it
    const gameEntry = assessment.prescribedGames.find(g => g.gameType === gameType && !g.completed);
    if (gameEntry) {
      gameEntry.completed     = true;
      gameEntry.gameSessionId = gameSessionId;
    } else {
      // If not prescribed, add it anyway (flexible mode)
      assessment.prescribedGames.push({ gameType, completed: true, gameSessionId });
    }

    await assessment.save();
    res.json({ success: true, assessment });
  } catch (err) {
    console.error('[linkGameSession]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── SAVE CLINICAL SESSION (Track B) ─────────────────────────────────────────
/**
 * POST /api/assessment/:id/clinical-session
 * Body: { phase, test1_grossReach, test2_objectTransfer, test3_pinch, test4_reactionStrike, test5_romSweep }
 * Creates a ClinicalTestSession doc and links it to the assessment.
 */
exports.saveClinicalSession = async (req, res) => {
  try {
    const assessment = await AssessmentSession.findOne({ _id: req.params.id, user: req.user._id });
    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found.' });
    }

    const {
      test1_grossReach,
      test2_objectTransfer,
      test3_pinch,
      test4_reactionStrike,
      test5_romSweep,
      activeArm,
    } = req.body;

    const clinicalSession = await ClinicalTestSession.create({
      user:                req.user._id,
      phase:               assessment.phase,
      activeArm:           activeArm || 'Left',
      completedAt:         new Date(),
      test1_grossReach,
      test2_objectTransfer,
      test3_pinch,
      test4_reactionStrike,
      test5_romSweep,
    });

    assessment.clinicalTestSessionId = clinicalSession._id;
    await assessment.save();

    // Auto-save JSON and CSV matrix files user-wise to server disk
    let savedFilesInfo = null;
    try {
      savedFilesInfo = await saveUserMatrixFiles({
        user: req.user,
        assessment,
        clinicalSession,
      });
      console.log(`[saveClinicalSession] Saved user matrix files: ${savedFilesInfo?.jsonFilename}`);
    } catch (fErr) {
      console.warn('[saveClinicalSession] Failed to write user matrix file to disk:', fErr.message);
    }

    res.status(201).json({ success: true, clinicalSession, files: savedFilesInfo });
  } catch (err) {
    console.error('[saveClinicalSession]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── FINALISE ASSESSMENT ──────────────────────────────────────────────────────
/**
 * POST /api/assessment/:id/finalise
 * Computes Track B metrics from the saved clinical battery and closes the assessment.
 * Requires the clinical battery to have been saved first (POST .../clinical-session).
 */
exports.finaliseAssessment = async (req, res) => {
  try {
    const assessment = await AssessmentSession.findOne({ _id: req.params.id, user: req.user._id });
    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found.' });
    }

    if (!assessment.clinicalTestSessionId) {
      return res.status(400).json({
        success: false,
        message: 'No clinical battery results saved yet. Complete the clinical tests before finalising.',
      });
    }

    const clinicalSession = await ClinicalTestSession.findById(assessment.clinicalTestSessionId);
    if (!clinicalSession) {
      return res.status(400).json({ success: false, message: 'Linked clinical session is missing.' });
    }

    const clinicalMetrics = computeClinicalMetrics(clinicalSession);
    assessment.track          = 'clinical';
    assessment.clinicalMetrics = clinicalMetrics;
    assessment.overallScore   = safeNum(clinicalMetrics.clinical_overallScore);
    assessment.status         = 'completed';
    assessment.completedAt    = new Date();
    await assessment.save();

    res.json({ success: true, assessment });
  } catch (err) {
    console.error('[finaliseAssessment]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── GET SINGLE ASSESSMENT ────────────────────────────────────────────────────
/**
 * GET /api/assessment/:id
 */
exports.getAssessment = async (req, res) => {
  try {
    const query = (req.user.type === 'doctor' || req.user.type === 'admin')
      ? { _id: req.params.id }
      : { _id: req.params.id, user: req.user._id };

    const assessment = await AssessmentSession
      .findOne(query)
      .populate('clinicalTestSessionId', '-__v');

    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found.' });
    }
    res.json({ success: true, assessment });
  } catch (err) {
    console.error('[getAssessment]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── LIST ASSESSMENTS FOR A PATIENT ──────────────────────────────────────────
/**
 * GET /api/assessment/patient/:userId
 * Doctors / caretakers can also call this (req.params.userId).
 * Patient can only see their own (/api/assessment/patient/me).
 */
exports.listAssessments = async (req, res) => {
  try {
    const rawTarget = req.params.userId;
    const targetUser = (!rawTarget || rawTarget === 'me' || rawTarget === 'current')
      ? req.user._id
      : rawTarget;

    // Patients can only view their own
    if (req.user.type === 'patient' && String(req.user._id) !== String(targetUser)) {
      return res.status(403).json({ success: false, message: 'Forbidden.' });
    }

    const assessments = await AssessmentSession
      .find({ user: targetUser })
      .sort({ createdAt: -1 })
      .select('-prescribedGames.gameSessionId -__v');

    res.json({ success: true, assessments });
  } catch (err) {
    console.error('[listAssessments]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── COMPARE TWO ASSESSMENTS ──────────────────────────────────────────────────
/**
 * GET /api/assessment/compare?a=:id1&b=:id2
 * Delta (b minus a) for every numeric clinical metric, MCID classification for the key
 * outcomes, and warnings when the two assessments are not directly comparable
 * (different arm assessed, or incomplete battery coverage).
 */
exports.compareAssessments = async (req, res) => {
  try {
    const { a, b } = req.query;
    if (!a || !b) {
      return res.status(400).json({ success: false, message: 'Provide both ?a= and ?b= assessment IDs.' });
    }

    const [assessA, assessB] = await Promise.all([
      AssessmentSession.findOne({ _id: a, user: req.user._id }),
      AssessmentSession.findOne({ _id: b, user: req.user._id }),
    ]);

    if (!assessA || !assessB) {
      return res.status(404).json({ success: false, message: 'One or both assessments not found.' });
    }

    // Arm assessed is stored on the clinical session, not the assessment.
    const [clinA, clinB] = await Promise.all([
      assessA.clinicalTestSessionId ? ClinicalTestSession.findById(assessA.clinicalTestSessionId).select('activeArm') : null,
      assessB.clinicalTestSessionId ? ClinicalTestSession.findById(assessB.clinicalTestSessionId).select('activeArm') : null,
    ]);
    const armA = clinA?.activeArm || null;
    const armB = clinB?.activeArm || null;

    const warnings = [];
    const armMismatch = Boolean(armA && armB && armA !== armB);
    if (armMismatch) {
      warnings.push(`Different arms assessed (${armA} vs ${armB}). Deltas compare different limbs; MCID status is not valid.`);
    }
    const coverageA = safeNum(assessA.clinicalMetrics?.clinical_coverage);
    const coverageB = safeNum(assessB.clinicalMetrics?.clinical_coverage);
    if ((coverageA !== null && coverageA < 1) || (coverageB !== null && coverageB < 1)) {
      warnings.push('One or both batteries are incomplete. Composite deltas may not be comparable.');
    }

    // Delta for every flat numeric clinical metric present in both assessments.
    const delta = {};
    const objA = assessA.clinicalMetrics?.toObject ? assessA.clinicalMetrics.toObject() : (assessA.clinicalMetrics || {});
    const objB = assessB.clinicalMetrics?.toObject ? assessB.clinicalMetrics.toObject() : (assessB.clinicalMetrics || {});
    Object.keys({ ...objA, ...objB }).forEach((key) => {
      const vA = safeNum(objA[key]);
      const vB = safeNum(objB[key]);
      if (vA !== null && vB !== null) {
        delta[`clinical_${key}_delta`] = Math.round((vB - vA) * 100) / 100;
      }
    });

    delta.overallScore_delta = safeNum(assessB.overallScore) !== null && safeNum(assessA.overallScore) !== null
      ? (safeNum(assessB.overallScore) - safeNum(assessA.overallScore))
      : null;

    // MCID classification for the key outcomes. Not meaningful across different arms.
    const mcidClassifications = {};
    if (!armMismatch) {
      MCID_COMPARED_FIELDS.forEach((field) => {
        const d = delta[`clinical_${field}_delta`];
        if (d != null) mcidClassifications[field] = classifyImprovement(field, d);
      });
    }

    res.json({
      success: true,
      assessmentA: { _id: assessA._id, phase: assessA.phase, label: assessA.label, completedAt: assessA.completedAt, overallScore: assessA.overallScore, activeArm: armA, coverage: coverageA },
      assessmentB: { _id: assessB._id, phase: assessB.phase, label: assessB.label, completedAt: assessB.completedAt, overallScore: assessB.overallScore, activeArm: armB, coverage: coverageB },
      armMismatch,
      warnings,
      delta,
      mcidClassifications,
    });
  } catch (err) {
    console.error('[compareAssessments]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── ABANDON ASSESSMENT ───────────────────────────────────────────────────────
/**
 * PATCH /api/assessment/:id/abandon
 */
exports.abandonAssessment = async (req, res) => {
  try {
    const assessment = await AssessmentSession.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id, status: 'in_progress' },
      { status: 'abandoned' },
      { new: true }
    );
    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found or already completed.' });
    }
    res.json({ success: true, assessment });
  } catch (err) {
    console.error('[abandonAssessment]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── USER-WISE FILE MANAGEMENT ───────────────────────────────────────────────
/**
 * POST /api/assessment/:id/save-matrix-files
 * Body: { results, activeArm, jsonReport, csvContent }
 */
exports.saveMatrixFiles = async (req, res) => {
  try {
    const assessment = await AssessmentSession.findOne({ _id: req.params.id, user: req.user._id });
    const clinicalSession = assessment?.clinicalTestSessionId
      ? await ClinicalTestSession.findById(assessment.clinicalTestSessionId)
      : null;

    const { results, activeArm, jsonReport, csvContent } = req.body;

    const savedFilesInfo = await saveUserMatrixFiles({
      user: req.user,
      assessment: assessment || { _id: req.params.id, phase: 'ongoing' },
      clinicalSession: clinicalSession || results || { activeArm: activeArm || 'Left' },
      customJson: jsonReport,
      customCsv: csvContent,
    });

    res.status(200).json({ success: true, files: savedFilesInfo });
  } catch (err) {
    console.error('[saveMatrixFiles]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * GET /api/assessment/user-files (or ?userId= for doctors)
 */
exports.listUserMatrixFiles = async (req, res) => {
  try {
    const targetUserId = req.query.userId || req.user._id;
    const files = await listUserFiles(targetUserId);
    res.json({ success: true, userId: targetUserId, files });
  } catch (err) {
    console.error('[listUserMatrixFiles]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * GET /api/assessment/user-files/:filename
 */
exports.downloadUserMatrixFile = async (req, res) => {
  try {
    const targetUserId = req.query.userId || req.user._id;
    const { filename } = req.params;

    // Security check to avoid path traversal
    const safeFilename = path.basename(filename);
    const filePath = path.join(USER_FILES_BASE_DIR, String(targetUserId), safeFilename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: 'File not found.' });
    }

    res.download(filePath, safeFilename);
  } catch (err) {
    console.error('[downloadUserMatrixFile]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};
