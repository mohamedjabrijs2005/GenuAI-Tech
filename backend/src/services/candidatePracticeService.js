const pool = require('../database/pool');

class HttpError extends Error {
  constructor(statusCode, message, extras = {}) {
    super(message);
    this.statusCode = statusCode;
    this.extras = extras;
  }
}

async function getTargetLearn(candidateId, targetId) {
  const targetRes = await pool.query(
    `SELECT t.id, t.company_id, t.vacancy_id, cr.title AS vacancy_title, c.name AS company_name
     FROM targets t
     JOIN company_roles cr ON cr.id = t.vacancy_id
     JOIN companies c ON c.id = t.company_id
     WHERE t.id = $1 AND t.candidate_id = $2`,
    [targetId, candidateId]
  );

  if (targetRes.rowCount === 0) {
    throw new HttpError(404, 'Target workspace not found or access denied.');
  }

  const target = targetRes.rows[0];

  const reqRes = await pool.query(
    `SELECT id, name, description, requirement_type, importance, weight
     FROM requirements
     WHERE role_id = $1
     ORDER BY created_at ASC`,
    [target.vacancy_id]
  );

  const requirements = reqRes.rows;
  const reqIds = requirements.map((r) => r.id);

  const resourcesRes = reqIds.length > 0 ? await pool.query(
    `SELECT DISTINCT lr.id, lr.requirement_name, lr.title, lr.description, lr.source, lr.resource_type, lr.language, lr.estimated_duration_mins, lr.url,
            COALESCE(lrrm.requirement_id, r.id) as mapped_requirement_id
     FROM learning_resources lr
     LEFT JOIN learning_resource_requirement_map lrrm ON lrrm.resource_id = lr.id AND lrrm.requirement_id = ANY($1)
     LEFT JOIN requirements r ON LOWER(TRIM(r.name)) = LOWER(TRIM(lr.requirement_name)) AND r.id = ANY($1)
     WHERE (lrrm.requirement_id IS NOT NULL OR r.id IS NOT NULL)
       AND (lr.status IS NULL OR lr.status = 'PUBLISHED')
     ORDER BY lr.title ASC`,
    [reqIds]
  ) : { rows: [] };

  const progressRes = await pool.query(
    `SELECT resource_id, status, is_bookmarked, last_accessed_at, completed_at
     FROM target_learning_progress
     WHERE target_id = $1 AND candidate_id = $2`,
    [targetId, candidateId]
  );

  const progressMap = new Map();
  for (const p of progressRes.rows) {
    progressMap.set(p.resource_id, p);
  }

  let totalResources = 0;
  let completedResources = 0;

  const requirementsWithResources = requirements.map((reqItem) => {
    const matchedResources = resourcesRes.rows
      .filter((r) => r.mapped_requirement_id === reqItem.id || r.requirement_name?.toLowerCase() === reqItem.name?.toLowerCase())
      .map((r) => {
        totalResources++;
        const p = progressMap.get(r.id);
        if (p?.status === 'COMPLETED') completedResources++;

        return {
          id: r.id,
          requirementName: reqItem.name,
          title: r.title,
          description: r.description,
          source: r.source,
          resourceType: r.resource_type,
          language: r.language,
          estimatedDurationMins: r.estimated_duration_mins,
          url: r.url,
          status: p?.status || 'NOT_STARTED',
          isBookmarked: Boolean(p?.is_bookmarked),
          lastAccessedAt: p?.last_accessed_at || null,
          completedAt: p?.completed_at || null,
        };
      });

    return {
      id: reqItem.id,
      name: reqItem.name,
      description: reqItem.description,
      importance: reqItem.importance,
      weight: reqItem.weight,
      resources: matchedResources,
    };
  });

  const learningStatus = totalResources === 0
    ? 'NOT_STARTED'
    : (completedResources === totalResources ? 'COMPLETED' : (completedResources > 0 ? 'IN_PROGRESS' : 'NOT_STARTED'));

  return {
    target,
    requirements: requirementsWithResources,
    summary: {
      totalResources,
      completedResources,
      learningStatus,
      summaryLabel: `${completedResources} of ${totalResources} resources completed`,
    },
  };
}

async function updateLearnProgress(candidateId, targetId, { resourceId, action }) {
  if (!resourceId) {
    throw new HttpError(400, 'resourceId is required');
  }

  const targetRes = await pool.query(
    'SELECT id FROM targets WHERE id = $1 AND candidate_id = $2',
    [targetId, candidateId]
  );
  if (targetRes.rowCount === 0) {
    throw new HttpError(404, 'Target workspace not found or access denied.');
  }

  const resourceRes = await pool.query(
    'SELECT id, requirement_name FROM learning_resources WHERE id = $1',
    [resourceId]
  );
  if (resourceRes.rowCount === 0) {
    throw new HttpError(404, 'Learning resource not found');
  }

  const actionQueries = {
    COMPLETE: `
      INSERT INTO target_learning_progress (target_id, candidate_id, resource_id, status, last_accessed_at, completed_at)
      VALUES ($1, $2, $3, 'COMPLETED', NOW(), NOW())
      ON CONFLICT (target_id, resource_id)
      DO UPDATE SET status = 'COMPLETED', completed_at = NOW(), last_accessed_at = NOW()
      RETURNING *`,
    START: `
      INSERT INTO target_learning_progress (target_id, candidate_id, resource_id, status, last_accessed_at)
      VALUES ($1, $2, $3, 'IN_PROGRESS', NOW())
      ON CONFLICT (target_id, resource_id)
      DO UPDATE SET status = CASE WHEN target_learning_progress.status = 'COMPLETED' THEN 'COMPLETED' ELSE 'IN_PROGRESS' END, last_accessed_at = NOW()
      RETURNING *`,
    RESET: `
      INSERT INTO target_learning_progress (target_id, candidate_id, resource_id, status, last_accessed_at, completed_at)
      VALUES ($1, $2, $3, 'NOT_STARTED', NOW(), NULL)
      ON CONFLICT (target_id, resource_id)
      DO UPDATE SET status = 'NOT_STARTED', completed_at = NULL, last_accessed_at = NOW()
      RETURNING *`,
    BOOKMARK: `
      INSERT INTO target_learning_progress (target_id, candidate_id, resource_id, is_bookmarked, last_accessed_at)
      VALUES ($1, $2, $3, TRUE, NOW())
      ON CONFLICT (target_id, resource_id)
      DO UPDATE SET is_bookmarked = NOT target_learning_progress.is_bookmarked, last_accessed_at = NOW()
      RETURNING *`,
  };

  const query = actionQueries[action];
  if (!query) {
    throw new HttpError(400, 'Invalid action. Supported: START, COMPLETE, RESET, BOOKMARK');
  }

  const updated = await pool.query(query, [targetId, candidateId, resourceId]);
  return { success: true, progress: updated.rows[0] };
}

async function getTargetPractice(candidateId, targetId) {
  const targetRes = await pool.query(
    `SELECT t.id, t.company_id, t.vacancy_id, cr.title AS vacancy_title, c.name AS company_name
     FROM targets t
     JOIN company_roles cr ON cr.id = t.vacancy_id
     JOIN companies c ON c.id = t.company_id
     WHERE t.id = $1 AND t.candidate_id = $2`,
    [targetId, candidateId]
  );

  if (targetRes.rowCount === 0) {
    throw new HttpError(404, 'Target workspace not found or access denied.');
  }

  const target = targetRes.rows[0];

  const reqRes = await pool.query(
    `SELECT id, name, description, requirement_type, importance, weight
     FROM requirements
     WHERE role_id = $1
     ORDER BY created_at ASC`,
    [target.vacancy_id]
  );

  const requirements = reqRes.rows;
  const reqIds = requirements.map((r) => r.id);

  const qCountRes = reqIds.length > 0 ? await pool.query(
    `SELECT COALESCE(pqrm.requirement_id, r.id) as requirement_id, COUNT(DISTINCT pq.id) as question_count
     FROM practice_questions pq
     LEFT JOIN practice_question_requirement_map pqrm ON pqrm.question_id = pq.id AND pqrm.requirement_id = ANY($1)
     LEFT JOIN requirements r ON LOWER(TRIM(r.name)) = LOWER(TRIM(pq.requirement_name)) AND r.id = ANY($1)
     WHERE pqrm.requirement_id IS NOT NULL OR r.id IS NOT NULL
     GROUP BY COALESCE(pqrm.requirement_id, r.id)`,
    [reqIds]
  ) : { rows: [] };

  const qCountMap = new Map();
  for (const r of qCountRes.rows) {
    qCountMap.set(r.requirement_id, parseInt(r.question_count, 10));
  }

  const attemptsRes = await pool.query(
    `SELECT id, requirement_name, status, score, max_score, topics_to_revisit, started_at, submitted_at
     FROM practice_attempts
     WHERE target_id = $1 AND candidate_id = $2
     ORDER BY created_at DESC`,
    [targetId, candidateId]
  );

  const attempts = attemptsRes.rows;
  const completedSetNames = new Set(
    attempts.filter((a) => a.status === 'COMPLETED').map((a) => a.requirement_name.toLowerCase())
  );

  const requirementSets = requirements.map((r) => {
    const qCount = qCountMap.get(r.id) || 0;
    const reqAttempts = attempts.filter((a) => a.requirement_name.toLowerCase() === r.name.toLowerCase());
    const bestScore = reqAttempts.reduce((max, a) => Math.max(max, Number(a.score) || 0), 0);
    const isCompleted = completedSetNames.has(r.name.toLowerCase());

    return {
      requirementId: r.id,
      requirementName: r.name,
      importance: r.importance,
      availableQuestions: qCount,
      attemptsCount: reqAttempts.length,
      isCompleted,
      bestScore,
      lastAttempt: reqAttempts[0] || null,
    };
  });

  return {
    target,
    requirementSets,
    attemptsHistory: attempts,
    summary: {
      totalRequirements: requirements.length,
      completedSets: completedSetNames.size,
      totalAttempts: attempts.length,
      practiceStatus: completedSetNames.size === 0 ? 'NOT_STARTED' : (completedSetNames.size >= requirements.length ? 'COMPLETED' : 'IN_PROGRESS'),
      summaryLabel: `${completedSetNames.size} of ${requirements.length} practice sets completed`,
    },
  };
}

async function startPracticeAttempt(candidateId, targetId, { requirementName, requirementId }) {
  if (!requirementName && !requirementId) {
    throw new HttpError(400, 'requirementName or requirementId is required');
  }

  const targetRes = await pool.query(
    'SELECT id FROM targets WHERE id = $1 AND candidate_id = $2',
    [targetId, candidateId]
  );
  if (targetRes.rowCount === 0) {
    throw new HttpError(404, 'Target workspace not found or access denied.');
  }

  const questionsRes = await pool.query(
    `SELECT DISTINCT pq.id, pq.requirement_name, pq.title, pq.prompt, pq.question_type, pq.options, pq.topic_area, pq.difficulty
     FROM practice_questions pq
     LEFT JOIN practice_question_requirement_map pqrm ON pqrm.question_id = pq.id
     WHERE ((pqrm.requirement_id = $1) OR (LOWER(TRIM(pq.requirement_name)) = LOWER(TRIM($2))))
       AND (pq.status IS NULL OR pq.status = 'PUBLISHED')
     ORDER BY pq.title ASC`,
    [requirementId || null, requirementName || '']
  );

  if (questionsRes.rowCount === 0) {
    throw new HttpError(404, `No practice questions available for ${requirementName || requirementId}`);
  }

  const deliveredIds = questionsRes.rows.map((q) => q.id);
  const attemptRes = await pool.query(
    `INSERT INTO practice_attempts (target_id, candidate_id, requirement_name, requirement_id, status, max_score, delivered_question_ids)
     VALUES ($1, $2, $3, $4, 'IN_PROGRESS', $5, $6)
     RETURNING id, requirement_name, requirement_id, started_at`,
    [targetId, candidateId, requirementName || questionsRes.rows[0].requirement_name, requirementId || null, questionsRes.rowCount, JSON.stringify(deliveredIds)]
  );

  return {
    attemptId: attemptRes.rows[0].id,
    requirementName: attemptRes.rows[0].requirement_name,
    requirementId: attemptRes.rows[0].requirement_id,
    startedAt: attemptRes.rows[0].started_at,
    questions: questionsRes.rows,
  };
}

async function submitPracticeAttempt(candidateId, targetId, { attemptId, answers }) {
  if (!attemptId || !answers) {
    throw new HttpError(400, 'attemptId and answers are required');
  }

  const attemptRes = await pool.query(
    `SELECT id, target_id, requirement_name, status, score, max_score, topics_to_revisit, delivered_question_ids
     FROM practice_attempts
     WHERE id = $1 AND target_id = $2 AND candidate_id = $3`,
    [attemptId, targetId, candidateId]
  );

  if (attemptRes.rowCount === 0) {
    throw new HttpError(404, 'Practice attempt not found or access denied.');
  }

  const attempt = attemptRes.rows[0];
  if (attempt.status === 'COMPLETED') {
    return {
      success: true,
      attemptId,
      requirementName: attempt.requirement_name,
      score: Number(attempt.score),
      maxScore: Number(attempt.max_score),
      topicsToRevisit: attempt.topics_to_revisit || [],
      message: 'Practice attempt already submitted. Returning cached evaluation.',
    };
  }

  let answerMap = {};
  if (Array.isArray(answers)) {
    const seen = new Set();
    for (const item of answers) {
      if (!item || !item.questionId) {
        throw new HttpError(400, 'Invalid answer item: missing questionId.');
      }
      if (seen.has(item.questionId)) {
        throw new HttpError(400, `Duplicate answer for question ${item.questionId} rejected.`);
      }
      seen.add(item.questionId);
      answerMap[item.questionId] = item.chosenOption || item.answer;
    }
  } else if (typeof answers === 'object' && answers !== null) {
    answerMap = answers;
  } else {
    throw new HttpError(400, 'answers must be an object or array.');
  }

  const deliveredSet = new Set(Array.isArray(attempt.delivered_question_ids) ? attempt.delivered_question_ids : []);
  const submittedIds = Object.keys(answerMap);
  if (submittedIds.length === 0) {
    throw new HttpError(400, 'At least one question must be answered.');
  }

  for (const qId of submittedIds) {
    if (deliveredSet.size > 0 && !deliveredSet.has(qId)) {
      throw new HttpError(400, `Question ${qId} was not part of this practice attempt.`);
    }
  }

  const answersRes = await pool.query(
    `SELECT pqa.question_id, pqa.correct_option, pqa.explanation,
            pq.title, pq.prompt, pq.options, pq.topic_area
     FROM practice_question_answers pqa
     JOIN practice_questions pq ON pq.id = pqa.question_id
     WHERE pqa.question_id = ANY($1)`,
    [Array.from(deliveredSet.size > 0 ? deliveredSet : new Set(submittedIds))]
  );

  let earnedScore = 0;
  const totalMax = answersRes.rowCount;
  const topicsToRevisit = [];
  const questionResults = [];

  for (const q of answersRes.rows) {
    const chosenKey = (answerMap[q.question_id] || '').trim().toUpperCase();
    const isCorrect = chosenKey === q.correct_option;

    if (isCorrect) {
      earnedScore += 1;
    } else if (q.topic_area && !topicsToRevisit.includes(q.topic_area)) {
      topicsToRevisit.push(q.topic_area);
    }

    questionResults.push({
      questionId: q.question_id,
      title: q.title,
      prompt: q.prompt,
      options: q.options,
      chosenKey,
      correctKey: q.correct_option,
      isCorrect,
      explanation: q.explanation,
      topicArea: q.topic_area,
    });
  }

  await pool.query(
    `UPDATE practice_attempts
     SET answers = $1, score = $2, max_score = $3, explanations_released = TRUE,
         status = 'COMPLETED', topics_to_revisit = $4, submitted_at = NOW()
     WHERE id = $5`,
    [JSON.stringify(answerMap), earnedScore, totalMax, JSON.stringify(topicsToRevisit), attemptId]
  );

  return {
    success: true,
    attemptId,
    requirementName: attempt.requirement_name,
    score: earnedScore,
    maxScore: totalMax,
    percentage: totalMax > 0 ? Math.round((earnedScore / totalMax) * 100) : 0,
    topicsToRevisit,
    results: questionResults,
    message: 'Practice attempt completed. Explanations and topic recommendations unlocked.',
  };
}

async function getPracticeAttemptDetail(candidateId, targetId, attemptId) {
  const attemptRes = await pool.query(
    `SELECT pa.id, pa.target_id, pa.requirement_name, pa.status, pa.answers, pa.score, pa.max_score,
            pa.explanations_released, pa.topics_to_revisit, pa.started_at, pa.submitted_at, pa.delivered_question_ids
     FROM practice_attempts pa
     WHERE pa.id = $1 AND pa.target_id = $2 AND pa.candidate_id = $3`,
    [attemptId, targetId, candidateId]
  );

  if (attemptRes.rowCount === 0) {
    throw new HttpError(404, 'Practice attempt not found or access denied.');
  }

  const attempt = attemptRes.rows[0];
  let questionResults = [];
  if (attempt.explanations_released) {
    const deliveredIds = Array.isArray(attempt.delivered_question_ids) ? attempt.delivered_question_ids : [];
    const qRes = await pool.query(
      `SELECT pqa.question_id, pqa.correct_option, pqa.explanation,
              pq.title, pq.prompt, pq.options, pq.topic_area
       FROM practice_question_answers pqa
       JOIN practice_questions pq ON pq.id = pqa.question_id
       WHERE pqa.question_id = ANY($1)`,
      [deliveredIds.length > 0 ? deliveredIds : [attempt.id]]
    );

    const answersObj = attempt.answers || {};
    questionResults = qRes.rows.map((q) => {
      const chosenKey = (answersObj[q.question_id] || '').trim().toUpperCase();
      return {
        questionId: q.question_id,
        title: q.title,
        prompt: q.prompt,
        options: q.options,
        chosenKey,
        correctKey: q.correct_option,
        isCorrect: chosenKey === q.correct_option,
        explanation: q.explanation,
        topicArea: q.topic_area,
      };
    });
  }

  return { attempt, results: questionResults };
}

module.exports = {
  HttpError,
  getTargetLearn,
  updateLearnProgress,
  getTargetPractice,
  startPracticeAttempt,
  submitPracticeAttempt,
  getPracticeAttemptDetail,
};
