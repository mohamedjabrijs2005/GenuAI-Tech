const express = require('express');
const pool = require('../database/pool');
const { authenticate, requireCompany } = require('../middleware/auth');

const { isRevealed, redactRow, REVEAL_DECISIONS_SQL } = require('../config/blindScreening');
const { validateReschedule } = require('../config/rescheduleRules');
const { CRITERIA, RECOMMENDATIONS, validateScorecard, computeOverall } = require('../config/scorecard');
const { logAudit } = require('../services/auditService');
const { buildInterviewIcs } = require('../utils/icsCalendar');
const { buildInterviewPrepPacket } = require('../config/interviewPrep');
const router = express.Router();
router.use(authenticate, requireCompany);

// GET /api/interviews  — All interviews for company
router.get('/', async (req, res) => {
  try {
    const companyId = req.companyMembership.company_id;
    const { status } = req.query;

    let query = `
      SELECT i.*,
             c.id AS candidate_id, c.first_name AS candidate_first, c.last_name AS candidate_last, c.email AS candidate_email,
             EXISTS (SELECT 1 FROM targets rt WHERE rt.candidate_id = a.candidate_id AND rt.vacancy_id = a.role_id AND rt.recruiter_decision IN (${REVEAL_DECISIONS_SQL})) AS identity_revealed,
             cr.title AS vacancy_title,
             u.first_name AS interviewer_first, u.last_name AS interviewer_last
      FROM interviews i
      JOIN applications a ON a.id = i.application_id
      JOIN candidates c ON c.id = a.candidate_id
      JOIN company_roles cr ON cr.id = a.role_id
      LEFT JOIN users u ON u.id = i.interviewer_id
      WHERE i.company_id = $1
    `;
    const params = [companyId];

    if (status) { query += ` AND i.status = $${params.length + 1}`; params.push(status); }
    query += ' ORDER BY i.scheduled_at DESC LIMIT 200';

    const result = await pool.query(query, params);
    return res.json({ interviews: result.rows.map((r) => redactRow(r, { revealed: r.identity_revealed })) });
  } catch (err) {
    if (err.code === 'ECONNREFUSED' || err.message?.includes('connect ECONNREFUSED')) {
      return res.json({ interviews: [] });
    }
    console.error('List interviews error:', err);
    return res.status(500).json({ error: 'Failed to fetch interviews' });
  }
});

// PATCH /api/interviews/:id/feedback  — Submit interview feedback
router.patch('/:id/feedback', async (req, res) => {
  try {
    const companyId = req.companyMembership.company_id;
    const { id } = req.params;
    const { feedback, commScore, problemScore, overallScore, status, notes } = req.body;

    const validStatuses = ['Scheduled', 'Completed', 'Cancelled', 'No Show'];
    if (status !== undefined && status !== null && !validStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }
    for (const [label, val] of [['commScore', commScore], ['problemScore', problemScore], ['overallScore', overallScore]]) {
      if (val !== undefined && val !== null) {
        const num = Number(val);
        if (!Number.isFinite(num) || num < 0 || num > 100) {
          return res.status(400).json({ error: `${label} must be a number between 0 and 100.` });
        }
      }
    }

    const result = await pool.query(
      `UPDATE interviews
       SET feedback = COALESCE($1, feedback),
           comm_score = COALESCE($2, comm_score),
           problem_score = COALESCE($3, problem_score),
           overall_score = COALESCE($4, overall_score),
           status = COALESCE($5, status),
           notes = COALESCE($6, notes),
           updated_at = NOW()
       WHERE id = $7 AND company_id = $8 RETURNING *`,
      [feedback, commScore, problemScore, overallScore, status, notes, id, companyId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Interview not found' });

    // Update application status if completed
    if (status === 'Completed') {
      await pool.query(
        `UPDATE applications SET status = 'Decision', updated_at = NOW() WHERE id = $1 AND company_id = $2`,
        [result.rows[0].application_id, companyId]
      );
    }

    await logAudit(pool, {
      companyId,
      user: req.user,
      actorRole: req.companyMembership?.member_role || 'RECRUITER',
      action: 'feedback_submitted',
      entityType: 'interview',
      entityId: id,
      newStatus: status || null,
      details: { status, overallScore },
      ipAddress: req.ip || null,
    });

    return res.json({ interview: result.rows[0] });
  } catch (err) {
    console.error('Submit feedback error:', err);
    return res.status(500).json({ error: 'Failed to submit feedback' });
  }
});

// PATCH /api/interviews/:id/cancel  — Cancel interview (cannot cancel Completed interviews)
router.patch('/:id/cancel', async (req, res) => {
  try {
    const companyId = req.companyMembership.company_id;
    const current = await pool.query(
      `SELECT id, status FROM interviews WHERE id = $1 AND company_id = $2`,
      [req.params.id, companyId]
    );
    if (!current.rows[0]) return res.status(404).json({ error: 'Interview not found' });
    if (current.rows[0].status === 'Completed') {
      return res.status(409).json({ error: 'Completed interviews cannot be cancelled.' });
    }

    const result = await pool.query(
      `UPDATE interviews SET status = 'Cancelled', updated_at = NOW()
       WHERE id = $1 AND company_id = $2 RETURNING *`,
      [req.params.id, companyId]
    );

    await logAudit(pool, {
      companyId,
      user: req.user,
      actorRole: req.companyMembership?.member_role || 'RECRUITER',
      action: 'interview_cancelled',
      entityType: 'interview',
      entityId: req.params.id,
      oldStatus: current.rows[0].status,
      newStatus: 'Cancelled',
      ipAddress: req.ip || null,
    });

    return res.json({ interview: result.rows[0] });
  } catch (err) {
    console.error('Cancel interview error:', err);
    return res.status(500).json({ error: 'Failed to cancel interview' });
  }
});

// GET /api/interviews/:id/ics — RFC 5545 calendar invite download (blind-screening safe)
router.get('/:id/ics', async (req, res) => {
  try {
    const companyId = req.companyMembership.company_id;
    const result = await pool.query(
      `SELECT i.id, i.scheduled_at, i.duration_mins, i.status, i.notes, i.video_link, i.updated_at,
              c.id AS candidate_id, c.first_name AS candidate_first, c.last_name AS candidate_last,
              cr.title AS vacancy_title,
              EXISTS (SELECT 1 FROM targets rt WHERE rt.candidate_id = a.candidate_id AND rt.vacancy_id = a.role_id AND rt.recruiter_decision IN (${REVEAL_DECISIONS_SQL})) AS identity_revealed
       FROM interviews i
       JOIN applications a ON a.id = i.application_id
       JOIN candidates c ON c.id = a.candidate_id
       JOIN company_roles cr ON cr.id = a.role_id
       WHERE i.id = $1 AND i.company_id = $2`,
      [req.params.id, companyId]
    );
    const row = result.rows[0];
    if (!row) return res.status(404).json({ error: 'Interview not found' });

    const safe = redactRow(row, { revealed: row.identity_revealed });
    const candidateDisplayName = safe.identity_revealed
      ? `${safe.candidate_first || ''} ${safe.candidate_last || ''}`.trim() || safe.candidate_label
      : safe.candidate_label;

    const ics = buildInterviewIcs({
      interviewId: row.id,
      vacancyTitle: row.vacancy_title,
      candidateDisplayName,
      scheduledAt: row.scheduled_at,
      durationMins: row.duration_mins,
      status: row.status,
      meetingUrl: row.video_link || '',
      notes: row.notes || '',
      updatedAt: row.updated_at,
    });

    const safeId = String(row.id).replace(/[^a-zA-Z0-9_-]/g, '');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="genuai-interview-${safeId}.ics"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(ics);
  } catch (err) {
    console.error('Export interview ICS error:', err);
    return res.status(500).json({ error: 'Could not generate calendar invite' });
  }
});

// GET /api/interviews/:id/prep-packet — Evidence-driven structured interview brief (blind-screening safe)
router.get('/:id/prep-packet', async (req, res) => {
  try {
    const companyId = req.companyMembership.company_id;
    const { id } = req.params;
    const intRes = await pool.query(
      `SELECT i.id, i.application_id, i.scheduled_at, i.duration_mins, i.status, i.video_link,
              a.candidate_id, a.role_id,
              c.first_name AS candidate_first, c.last_name AS candidate_last,
              cr.title AS vacancy_title,
              EXISTS (SELECT 1 FROM targets rt WHERE rt.candidate_id = a.candidate_id AND rt.vacancy_id = a.role_id AND rt.recruiter_decision IN (${REVEAL_DECISIONS_SQL})) AS identity_revealed
         FROM interviews i
         JOIN applications a ON a.id = i.application_id
         JOIN candidates c ON c.id = a.candidate_id
         JOIN company_roles cr ON cr.id = a.role_id
        WHERE i.id = $1 AND i.company_id = $2`,
      [id, companyId]
    );
    const row = intRes.rows[0];
    if (!row) return res.status(404).json({ error: 'Interview not found' });

    const [reqRes, evRes, assessRes, scorecardRes] = await Promise.all([
      pool.query(
        `SELECT id, name, category, req_type, priority
           FROM requirements
          WHERE role_id = $1 AND company_id = $2
          ORDER BY priority DESC, req_type DESC, name ASC`,
        [row.role_id, companyId]
      ),
      pool.query(
        `SELECT id, requirement_id, status, review_status, visibility, evidence_type, title, external_url
           FROM evidence
          WHERE application_id = $1 AND company_id = $2
            AND COALESCE(visibility, 'SHARED') != 'PRIVATE'
            AND COALESCE(review_status, 'SUBMITTED') != 'WITHDRAWN'`,
        [row.application_id, companyId]
      ),
      pool.query(
        `SELECT overall_score
           FROM assessment_results
          WHERE application_id = $1 AND company_id = $2 AND status = 'Completed'
          ORDER BY completed_at DESC NULLS LAST LIMIT 1`,
        [row.application_id, companyId]
      ),
      pool.query(
        `SELECT overall, recommendation, submitted_at
           FROM interview_scorecards s
           JOIN interviews i ON i.id = s.interview_id
          WHERE s.interview_id = $1 AND i.company_id = $2`,
        [id, companyId]
      ).catch(() => ({ rows: [] })),
    ]);

    const safe = redactRow(row, { revealed: row.identity_revealed });
    const candidateDisplayName = safe.identity_revealed
      ? `${safe.candidate_first || ''} ${safe.candidate_last || ''}`.trim() || safe.candidate_label
      : safe.candidate_label;

    const packet = buildInterviewPrepPacket({
      interview: row,
      candidateDisplayName,
      identityRevealed: safe.identity_revealed,
      vacancyTitle: row.vacancy_title,
      requirements: reqRes.rows,
      evidence: evRes.rows,
      assessmentScore: assessRes.rows[0]?.overall_score ?? null,
      scorecards: scorecardRes.rows,
    });

    return res.json(packet);
  } catch (err) {
    console.error('Interview prep packet error:', err);
    return res.status(500).json({ error: 'Could not generate interview brief' });
  }
});

// PATCH /api/interviews/:id/reschedule — move a scheduled interview to a new time
router.patch('/:id/reschedule', async (req, res) => {
  try {
    const companyId = req.companyMembership.company_id;
    const { id } = req.params;
    const current = await pool.query(
      `SELECT id, status, scheduled_at, duration_mins FROM interviews WHERE id = $1 AND company_id = $2`,
      [id, companyId]
    );
    if (current.rowCount === 0) return res.status(404).json({ error: 'Interview not found' });
    const row = current.rows[0];

    const checked = validateReschedule({
      scheduledAt: req.body?.scheduledAt,
      durationMins: req.body?.durationMins,
      currentStatus: row.status,
    });
    if (!checked.ok) return res.status(400).json({ error: checked.errors.join('; ') });

    const duration = req.body?.durationMins != null ? Number(req.body.durationMins) : row.duration_mins;
    const updated = await pool.query(
      `UPDATE interviews SET scheduled_at = $1, duration_mins = $2, updated_at = NOW()
       WHERE id = $3 AND company_id = $4 RETURNING *`,
      [checked.scheduledAt, duration, id, companyId]
    );

    await logAudit(pool, {
      companyId,
      user: req.user,
      actorRole: 'RECRUITER',
      action: 'interview_rescheduled',
      entityType: 'interview',
      entityId: id,
      details: { from: row.scheduled_at, to: checked.scheduledAt, durationMins: duration },
    });

    return res.json({ interview: updated.rows[0] });
  } catch (err) {
    console.error('Reschedule interview error:', err);
    return res.status(500).json({ error: 'Could not reschedule the interview' });
  }
});

// GET /api/interviews/:id/scorecard — the rubric, plus this interviewer's own scorecard
router.get('/:id/scorecard', async (req, res) => {
  try {
    const companyId = req.companyMembership.company_id;
    const { id } = req.params;
    const own = await pool.query(
      `SELECT s.scores, s.overall, s.recommendation, s.notes, s.submitted_at
         FROM interview_scorecards s
         JOIN interviews i ON i.id = s.interview_id
        WHERE s.interview_id = $1 AND s.interviewer_id = $2 AND i.company_id = $3`,
      [id, req.user.id, companyId]
    );
    return res.json({ criteria: CRITERIA, recommendations: RECOMMENDATIONS, scorecard: own.rows[0] || null });
  } catch (err) {
    console.error('Get scorecard error:', err);
    return res.status(500).json({ error: 'Could not load the scorecard' });
  }
});

// POST /api/interviews/:id/scorecard — save or update this interviewer's scorecard
router.post('/:id/scorecard', async (req, res) => {
  const checked = validateScorecard(req.body);
  if (!checked.ok) return res.status(400).json({ error: checked.errors.join('; ') });
  try {
    const companyId = req.companyMembership.company_id;
    const { id } = req.params;
    const owned = await pool.query(`SELECT id FROM interviews WHERE id = $1 AND company_id = $2`, [id, companyId]);
    if (owned.rowCount === 0) return res.status(404).json({ error: 'Interview not found' });
    const overall = computeOverall(checked.value.scores);
    await pool.query(
      `INSERT INTO interview_scorecards (interview_id, interviewer_id, scores, overall, recommendation, notes)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6)
       ON CONFLICT (interview_id, interviewer_id)
       DO UPDATE SET scores = EXCLUDED.scores, overall = EXCLUDED.overall,
                     recommendation = EXCLUDED.recommendation, notes = EXCLUDED.notes,
                     submitted_at = NOW()`,
      [id, req.user.id, JSON.stringify(checked.value.scores), overall, checked.value.recommendation, checked.value.notes]
    );
    await logAudit(pool, {
      companyId,
      user: req.user,
      actorRole: req.companyMembership?.member_role || 'RECRUITER',
      action: 'scorecard_submitted',
      entityType: 'interview',
      entityId: id,
      details: { overall, recommendation: checked.value.recommendation },
      ipAddress: req.ip || null,
    });
    return res.json({ overall, recommendation: checked.value.recommendation });
  } catch (err) {
    console.error('Save scorecard error:', err);
    return res.status(500).json({ error: 'Could not save the scorecard' });
  }
});

module.exports = router;
