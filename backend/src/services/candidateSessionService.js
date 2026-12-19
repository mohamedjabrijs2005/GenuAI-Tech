const pool = require('../database/pool');
const { getPassMark } = require('../config/passMark');
const { gradeShortAnswer } = require('../config/shortAnswerRubric');
const { recomputeTargetCoverage } = require('./evidenceService');
const {
  ensureOfficialQuestionsForRole,
  sanitizeQuestionsForCandidate,
  checkAssessmentEligibility,
} = require('./officialAssessmentService');

class HttpError extends Error {
  constructor(statusCode, message, extras = {}) {
    super(message);
    this.statusCode = statusCode;
    this.extras = extras;
  }
}

function safeParseAnswers(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch (_) { return {}; }
}

async function getCandidateByEmail(email) {
  const candRes = await pool.query('SELECT id, first_name, last_name, email FROM candidates WHERE email = $1', [email]);
  if (candRes.rowCount === 0) {
    throw new HttpError(404, 'Candidate profile not found');
  }
  return candRes.rows[0];
}

async function getEligibility(email, targetId) {
  const cand = await getCandidateByEmail(email);
  const result = await checkAssessmentEligibility(cand.id, targetId);
  if (!result.found) {
    throw new HttpError(404, result.error);
  }
  return result;
}

async function listSessions(email, targetId) {
  const cand = await getCandidateByEmail(email);
  const targetRes = await pool.query('SELECT id FROM targets WHERE id = $1 AND candidate_id = $2', [targetId, cand.id]);
  if (targetRes.rowCount === 0) {
    throw new HttpError(404, 'Target not found');
  }

  const sessionsRes = await pool.query(
    `SELECT id, attempt_number, status, score, pass_fail, time_limit_minutes, started_at, expires_at, submitted_at, result_summary
     FROM assessment_sessions
     WHERE target_id = $1 AND candidate_id = $2
     ORDER BY attempt_number DESC, created_at DESC`,
    [targetId, cand.id]
  );

  return { sessions: sessionsRes.rows };
}

async function getSession(email, targetId, sessionId) {
  const cand = await getCandidateByEmail(email);
  const sessionRes = await pool.query(
    `SELECT s.*, t.vacancy_id
     FROM assessment_sessions s
     JOIN targets t ON t.id = s.target_id
     WHERE s.id = $1 AND s.target_id = $2 AND s.candidate_id = $3`,
    [sessionId, targetId, cand.id]
  );

  if (sessionRes.rowCount === 0) {
    throw new HttpError(404, 'Assessment session not found');
  }

  const session = sessionRes.rows[0];
  if (session.status === 'IN_PROGRESS' && new Date() < new Date(session.expires_at)) {
    const qRes = await pool.query(
      `SELECT id, requirement_id, question_text, question_type, options, marks, display_order
       FROM official_assessment_questions
       WHERE role_id = $1
       ORDER BY display_order ASC`,
      [session.vacancy_id]
    );
    return {
      session: {
        id: session.id,
        target_id: session.target_id,
        status: session.status,
        started_at: session.started_at,
        expires_at: session.expires_at,
        time_limit_minutes: session.time_limit_minutes,
        attempt_number: session.attempt_number,
      },
      questions: sanitizeQuestionsForCandidate(qRes.rows),
    };
  }

  return { session };
}

async function autosaveSession(email, targetId, { sessionId, answers }) {
  if (!sessionId) {
    throw new HttpError(400, 'Session ID is required', { code: 'SESSION_ID_REQUIRED' });
  }
  const cand = await getCandidateByEmail(email);

  const updateRes = await pool.query(
    `UPDATE assessment_sessions
     SET answers = $1, updated_at = NOW()
     WHERE id = $2 AND target_id = $3 AND candidate_id = $4 AND status = 'IN_PROGRESS'
       AND expires_at > NOW()
     RETURNING expires_at`,
    [JSON.stringify(answers || {}), sessionId, targetId, cand.id]
  );

  if (updateRes.rowCount === 0) {
    throw new HttpError(400, 'Cannot autosave. Assessment session has expired, been submitted, or does not belong to you.', {
      code: 'SESSION_NOT_SAVABLE',
    });
  }

  return {
    success: true,
    savedAt: new Date().toISOString(),
    expiresAt: updateRes.rows[0].expires_at,
    code: 'AUTOSAVE_OK',
  };
}

async function startSession(email, targetId, body = {}) {
  const cand = await getCandidateByEmail(email);
  const eligibility = await checkAssessmentEligibility(cand.id, targetId);
  if (!eligibility.found) {
    throw new HttpError(404, eligibility.error);
  }

  const targetRes = await pool.query('SELECT id, vacancy_id, company_id, status FROM targets WHERE id = $1', [targetId]);
  const target = targetRes.rows[0];

  if (eligibility.activeSession) {
    const questions = await pool.query(
      `SELECT id, requirement_id, question_text, question_type, options, marks, display_order
       FROM official_assessment_questions
       WHERE role_id = $1
       ORDER BY display_order ASC`,
      [target.vacancy_id]
    );
    return {
      statusCode: 200,
      payload: {
        resumed: true,
        session: eligibility.activeSession,
        restoredAnswers: eligibility.activeSession.answers ? safeParseAnswers(eligibility.activeSession.answers) : {},
        questions: sanitizeQuestionsForCandidate(questions.rows),
      },
    };
  }

  await pool.query(
    `UPDATE assessment_sessions
     SET status = 'EXPIRED', updated_at = NOW()
     WHERE target_id = $1 AND candidate_id = $2 AND status = 'IN_PROGRESS' AND expires_at <= NOW()`,
    [targetId, cand.id]
  );

  if (!eligibility.checks.attemptsAvailable) {
    throw new HttpError(403, `Maximum assessment attempts (${eligibility.maxAttempts}) reached.`, {
      reasons: eligibility.reasons,
    });
  }

  if (!eligibility.eligible) {
    throw new HttpError(400, 'Assessment prerequisites not satisfied.', {
      reasons: eligibility.reasons,
      checks: eligibility.checks,
    });
  }

  let timeLimitMinutes = 20;
  if (body && body.timeLimitMinutes) {
    const parsed = parseInt(body.timeLimitMinutes, 10);
    if (!isNaN(parsed) && parsed >= 10 && parsed <= 60) {
      timeLimitMinutes = parsed;
    }
  }

  const reqRes = await pool.query(
    'SELECT id, name, importance, weight FROM requirements WHERE role_id = $1 ORDER BY created_at ASC',
    [target.vacancy_id]
  );
  const questions = await ensureOfficialQuestionsForRole(target.vacancy_id, reqRes.rows);

  const attemptNumber = eligibility.attemptsUsed + 1;
  const startedAt = new Date();
  const expiresAt = new Date(startedAt.getTime() + timeLimitMinutes * 60 * 1000);

  const sessionRes = await pool.query(
    `INSERT INTO assessment_sessions
       (candidate_id, target_id, time_limit_minutes, started_at, expires_at, status, attempt_number)
     VALUES ($1, $2, $3, $4, $5, 'IN_PROGRESS', $6)
     RETURNING id, candidate_id, target_id, time_limit_minutes, started_at, expires_at, status, attempt_number`,
    [cand.id, targetId, timeLimitMinutes, startedAt, expiresAt, attemptNumber]
  );

  return {
    statusCode: 201,
    payload: {
      resumed: false,
      session: sessionRes.rows[0],
      questions: sanitizeQuestionsForCandidate(questions),
    },
  };
}

async function submitSession(email, targetId, { sessionId, answers = {} }) {
  if (!sessionId) {
    throw new HttpError(400, 'Session ID is required');
  }

  const candidate = await getCandidateByEmail(email);

  const sessionRes = await pool.query(
    `SELECT s.*, t.vacancy_id, t.company_id, cr.title as vacancy_title
     FROM assessment_sessions s
     JOIN targets t ON t.id = s.target_id
     JOIN company_roles cr ON cr.id = t.vacancy_id
     WHERE s.id = $1 AND s.target_id = $2 AND s.candidate_id = $3`,
    [sessionId, targetId, candidate.id]
  );

  if (sessionRes.rowCount === 0) {
    throw new HttpError(404, 'Assessment session not found or access denied.');
  }

  const session = sessionRes.rows[0];
  if (session.status === 'SUBMITTED' || (session.status === 'EXPIRED' && session.score !== null)) {
    return {
      success: true,
      sessionId: session.id,
      status: session.status,
      score: Number(session.score),
      passFail: session.pass_fail,
      submittedAt: session.submitted_at,
      resultSummary: session.result_summary,
      message: 'Assessment already completed. Returning recorded result.',
    };
  }

  const isExpired = new Date() > new Date(session.expires_at);
  const qRes = await pool.query(
    `SELECT id, requirement_id, question_text, question_type, options,
            correct_answer, explanation, marks, display_order, rubric
     FROM official_assessment_questions
     WHERE role_id = $1
     ORDER BY display_order ASC`,
    [session.vacancy_id]
  );
  const questions = qRes.rows;

  let totalMarks = 0;
  let earnedMarks = 0;
  let needsReview = false;
  const questionsReview = [];
  const requirementScoreMap = {};

  for (const q of questions) {
    const qMarks = Number(q.marks) || 10;
    totalMarks += qMarks;

    const givenAnswer = answers[q.id];
    let isCorrect = false;
    let marksAwarded = 0;
    needsReview = false;

    if (q.question_type === 'MCQ' || q.question_type === 'TRUE_FALSE') {
      if (givenAnswer && String(givenAnswer).trim().toUpperCase() === String(q.correct_answer).trim().toUpperCase()) {
        isCorrect = true;
        marksAwarded = qMarks;
      }
    } else if (q.question_type === 'SHORT_ANSWER') {
      const sa = gradeShortAnswer(givenAnswer, q.rubric);
      marksAwarded = Math.round(qMarks * sa.score * 100) / 100;
      isCorrect = sa.score === 1;
      needsReview = sa.needsReview;
    }

    earnedMarks += marksAwarded;

    if (q.requirement_id) {
      if (!requirementScoreMap[q.requirement_id]) {
        requirementScoreMap[q.requirement_id] = { earned: 0, total: 0 };
      }
      requirementScoreMap[q.requirement_id].earned += marksAwarded;
      requirementScoreMap[q.requirement_id].total += qMarks;
    }

    questionsReview.push({
      id: q.id,
      question_text: q.question_text,
      question_type: q.question_type,
      options: typeof q.options === 'string' ? JSON.parse(q.options) : q.options,
      candidate_answer: givenAnswer || null,
      correct_answer: q.correct_answer,
      explanation: q.explanation,
      marks_awarded: marksAwarded,
      max_marks: qMarks,
      is_correct: isCorrect,
      needs_review: needsReview,
    });
  }

  const scorePct = totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 10000) / 100 : 0;
  const passFail = scorePct >= getPassMark({}) ? 'PASS' : 'FAIL';
  const finalStatus = isExpired ? 'EXPIRED' : 'SUBMITTED';
  const errorCode = isExpired ? 'ASSESSMENT_EXPIRED' : null;
  const submittedAt = new Date().toISOString();
  const timeTakenSeconds = Math.max(0, Math.round((new Date(submittedAt) - new Date(session.started_at)) / 1000));

  const resultSummary = {
    score: scorePct,
    passFail,
    totalQuestions: questions.length,
    correctCount: questionsReview.filter((r) => r.is_correct).length,
    timeTakenSeconds,
    submittedAt,
    questionsReview,
  };

  await pool.query(
    `UPDATE assessment_sessions
     SET status = $1, submitted_at = NOW(), score = $2, pass_fail = $3,
         answers = $4, result_summary = $5, updated_at = NOW()
     WHERE id = $6`,
    [finalStatus, scorePct, passFail, JSON.stringify(answers), JSON.stringify(resultSummary), session.id]
  );

  const attemptRes = await pool.query(
    `INSERT INTO assessment_attempts
       (target_id, candidate_id, role_id, company_id, status, duration_minutes,
        started_at, expires_at, submitted_at, score, max_score, answers, grading_status, evaluation_notes)
     VALUES ($1, $2, $3, $4, 'SUBMITTED', $5, $6, $7, NOW(), $8, 100, $9, 'FULLY_GRADED', $10)
     RETURNING id`,
    [
      targetId,
      candidate.id,
      session.vacancy_id,
      session.company_id,
      session.time_limit_minutes,
      session.started_at,
      session.expires_at,
      scorePct,
      JSON.stringify(answers),
      `Official Assessment ${passFail} (${scorePct}%). Objective and domain questions verified.`,
    ]
  );
  const attemptId = attemptRes.rows[0].id;

  const reqEntries = Object.entries(requirementScoreMap);
  if (reqEntries.length > 0) {
    const reqIds = reqEntries.map(([reqId]) => reqId);
    const reqScores = reqEntries.map(([, scores]) => (
      scores.total > 0 ? Math.round((scores.earned / scores.total) * 10000) / 100 : 0
    ));
    await pool.query(
      `INSERT INTO assessment_requirement_scores
         (attempt_id, requirement_id, score, max_score, objective_score, objective_max_score, evaluation_status, scoring_source)
       SELECT $1, req_id, req_score, 100, req_score, 100, 'EVALUATED', 'OFFICIAL_ASSESSMENT'
       FROM UNNEST($2::uuid[], $3::numeric[]) AS t(req_id, req_score)`,
      [attemptId, reqIds, reqScores]
    );
  }

  const updatedCoverage = await recomputeTargetCoverage(pool, targetId);

  return {
    success: true,
    sessionId: session.id,
    status: finalStatus,
    errorCode,
    score: scorePct,
    passFail,
    timeTakenSeconds,
    resultSummary,
    coverage: updatedCoverage ? { ...updatedCoverage, coverage_pct: updatedCoverage.coveragePct } : null,
  };
}

module.exports = {
  HttpError,
  getEligibility,
  listSessions,
  getSession,
  autosaveSession,
  startSession,
  submitSession,
};
