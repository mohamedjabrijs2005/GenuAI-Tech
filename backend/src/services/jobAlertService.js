'use strict';

/**
 * Instant job alerts. When a vacancy is published, every candidate whose confirmed
 * skills meet the alert threshold receives a live "job_alert" event on their realtime
 * connection. Matching uses the same rule as the alert panel (config/jobAlerts.js).
 */

const pool = require('../database/pool');
const realtime = require('./realtimeService');
const { lookupSkillKey } = require('./skillLibraryService');
const { evaluateAlert } = require('../config/jobAlerts');
const { sendJobAlertEmail } = require('./email');

async function notifyMatchingCandidatesForVacancy(vacancyId) {
  const vacRes = await pool.query(
    `SELECT cr.id, cr.title, cr.status, c.name AS company_name, c.verification_status
       FROM company_roles cr JOIN companies c ON c.id = cr.company_id
      WHERE cr.id = $1`,
    [vacancyId]
  );
  const vac = vacRes.rows[0];
  if (!vac || vac.status !== 'PUBLISHED' || vac.verification_status !== 'APPROVED') {
    return { notified: 0 };
  }

  const [reqRes, claimRes] = await Promise.all([
    pool.query(`SELECT skill_key, importance, mapping_status FROM requirements WHERE role_id = $1`, [vacancyId]),
    pool.query(
      `SELECT candidate_id, skill_name FROM skill_claims
        WHERE confirmed_by_candidate = TRUE AND withdrawn_at IS NULL
          AND UPPER(verification_status) <> 'REJECTED'`
    ),
  ]);

  const keysByCandidate = new Map();
  for (const row of claimRes.rows) {
    const key = lookupSkillKey(row.skill_name);
    if (!key) continue;
    if (!keysByCandidate.has(row.candidate_id)) keysByCandidate.set(row.candidate_id, new Set());
    keysByCandidate.get(row.candidate_id).add(key);
  }

  let notified = 0;
  for (const [candidateId, keys] of keysByCandidate) {
    const result = evaluateAlert([...keys], reqRes.rows);
    if (!result.matches) continue;
    // Record the alert once. A republished vacancy does not alert the same candidate twice.
    const inserted = await pool.query(
      `INSERT INTO job_alerts (candidate_id, vacancy_id, score)
       VALUES ($1, $2, $3)
       ON CONFLICT (candidate_id, vacancy_id) DO NOTHING
       RETURNING id`,
      [candidateId, vac.id, result.score]
    );
    if (inserted.rowCount === 0) continue;
    // Email the candidate too. Failures are logged and never block the alert.
    pool.query(`SELECT email, first_name, job_alert_email FROM candidates WHERE id = $1`, [candidateId])
      .then((r) => r.rows[0] && r.rows[0].job_alert_email && sendJobAlertEmail({
        to: r.rows[0].email,
        name: r.rows[0].first_name,
        title: vac.title,
        companyName: vac.company_name,
        score: result.score,
        dashboardUrl: `${process.env.FRONTEND_URL || ''}/candidate`,
      }))
      .catch((e) => console.warn('Job alert email failed:', e.message));
    realtime.emitToCandidate(candidateId, 'job_alert', {
      vacancyId: vac.id,
      title: vac.title,
      companyName: vac.company_name,
      score: result.score,
      matched: result.matched.length,
      required: result.matched.length + result.missing.length,
    });
    notified++;
  }
  return { notified };
}

module.exports = { notifyMatchingCandidatesForVacancy };
