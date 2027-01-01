'use strict';

const pool = require('../database/pool');
const { isRevealed, redactRow } = require('../config/blindScreening');
const { toPublicDecision, toCandidateTrackerLabel } = require('../config/v1Decision');
const { buildSnapshotPayload } = require('./applicationSnapshotService');

/**
 * R6 — Pure v1 coverage calculation from an immutable application snapshot payload.
 *
 * Keyword count MUST NOT influence coverage or ordering.
 * Only VERIFIED counts as covered. PENDING is shown for HR review and NOT counted as covered.
 * CLAIMED, UNCONFIRMED, and NO_CLAIM count as gaps.
 */
function computeV1CoverageFromSnapshot(payload) {
  const skills = Array.isArray(payload?.skills) ? payload.skills : [];
  const total = skills.length;
  let verifiedCount = 0;
  let pendingCount = 0;
  let gapsCount = 0;

  const skillRows = skills.map((s) => {
    const status = String(s.status || 'NO_CLAIM').toUpperCase();
    if (status === 'VERIFIED') {
      verifiedCount += 1;
    } else if (status === 'PENDING') {
      pendingCount += 1;
    } else {
      gapsCount += 1;
    }

    return {
      requirementId: s.requirementId || null,
      name: s.name || s.skillKey || 'Skill',
      skillKey: s.skillKey || null,
      status,
      evidenceLinks: Array.isArray(s.evidenceLinks) ? s.evidenceLinks : [],
      hasEvidence: Boolean(s.hasEvidence),
    };
  });

  const summary = `${verifiedCount} of ${total} VERIFIED, ${pendingCount} PENDING, ${gapsCount} gaps`;

  return {
    totalMustHaves: total,
    verifiedCount,
    pendingCount,
    gapsCount,
    summary,
    skills: skillRows,
  };
}

/**
 * Deterministic ordering rule for v1 coverage table:
 * 1. verifiedCount descending (most verified must-have skills first)
 * 2. pendingCount descending (candidates with submitted evidence awaiting review next)
 * 3. appliedAt ascending (earlier applicants first as fair tie-breaker)
 *
 * Keyword count and percentages are never used.
 */
function sortV1CoverageRows(rows) {
  return [...rows].sort((a, b) => {
    if (b.verifiedCount !== a.verifiedCount) return b.verifiedCount - a.verifiedCount;
    if (b.pendingCount !== a.pendingCount) return b.pendingCount - a.pendingCount;
    const aTime = a.appliedAt ? new Date(a.appliedAt).getTime() : Number.MAX_SAFE_INTEGER;
    const bTime = b.appliedAt ? new Date(b.appliedAt).getTime() : Number.MAX_SAFE_INTEGER;
    return aTime - bTime;
  });
}

/**
 * Fetch v1 coverage view for a single company-owned vacancy from immutable snapshots.
 * Enforces blind screening via redactRow until recruiter_decision reaches reveal gate.
 */
async function getVacancyV1Coverage(vacancyId, companyId) {
  const vacRes = await pool.query(
    `SELECT id, title, status FROM company_roles WHERE id = $1 AND company_id = $2`,
    [vacancyId, companyId]
  );
  if (vacRes.rowCount === 0) return null;
  const vacancy = vacRes.rows[0];

  const targetsRes = await pool.query(
    `SELECT t.id AS target_id,
            t.candidate_id,
            t.status AS target_status,
            t.recruiter_decision,
            t.recruiter_notes,
            t.recruiter_decided_at,
            t.targeted_at AS applied_at,
            t.snapshot_id,
            c.first_name,
            c.last_name,
            c.email,
            c.phone,
            c.location,
            s.payload AS snapshot_payload
       FROM targets t
       JOIN candidates c ON c.id = t.candidate_id
       LEFT JOIN application_snapshots s ON s.id = t.snapshot_id
      WHERE t.vacancy_id = $1
        AND t.company_id = $2
        AND t.status NOT IN ('WITHDRAWN', 'CLOSED')
      ORDER BY t.targeted_at ASC`,
    [vacancyId, companyId]
  );

  // Only load live fallback requirements if a legacy pre-v55 target lacks a snapshot
  let fallbackReqs = null;
  const rawRows = [];
  for (const row of targetsRes.rows) {
    let payload = row.snapshot_payload;
    if (!payload) {
      if (fallbackReqs === null) {
        const rRes = await pool.query(
          `SELECT id, name, skill_key, req_type, importance
             FROM requirements
            WHERE role_id = $1
            ORDER BY created_at ASC`,
          [vacancyId]
        );
        fallbackReqs = rRes.rows;
      }
      payload = buildSnapshotPayload({
        mustHaves: fallbackReqs,
        claims: [],
        evidence: [],
        assessments: [],
        appliedAt: row.applied_at,
      });
    }

    const coverage = computeV1CoverageFromSnapshot(payload);
    const revealed = isRevealed(row.recruiter_decision);
    const redacted = redactRow(
      {
        candidate_id: row.candidate_id,
        first_name: row.first_name,
        last_name: row.last_name,
        email: row.email,
        phone: row.phone,
        location: row.location,
      },
      { revealed, idField: 'candidate_id' }
    );

    const publicDecision = toPublicDecision(row.recruiter_decision);
    rawRows.push({
      targetId: row.target_id,
      candidateId: row.candidate_id,
      snapshotId: row.snapshot_id || null,
      snapshotCaptured: Boolean(row.snapshot_payload),
      appliedAt: row.applied_at,
      identityRevealed: revealed,
      candidateLabel: revealed
        ? `${redacted.first_name || ''} ${redacted.last_name || ''}`.trim() || redacted.email || 'Candidate'
        : redacted.display_name || `Candidate ${String(row.candidate_id || '').slice(0, 6)}`,
      first_name: redacted.first_name,
      last_name: redacted.last_name,
      email: redacted.email,
      decision: publicDecision,
      statusLabel: toCandidateTrackerLabel(row.recruiter_decision),
      decisionReason: publicDecision !== 'APPLIED' ? (row.recruiter_notes || null) : null,
      decidedAt: publicDecision !== 'APPLIED' ? row.recruiter_decided_at : null,
      ...coverage,
    });
  }

  const rows = sortV1CoverageRows(rawRows);

  return {
    vacancyId: vacancy.id,
    vacancyTitle: vacancy.title,
    vacancyStatus: vacancy.status,
    sortRule: 'verifiedCount DESC, pendingCount DESC, appliedAt ASC',
    count: rows.length,
    candidates: rows,
  };
}

module.exports = {
  computeV1CoverageFromSnapshot,
  sortV1CoverageRows,
  getVacancyV1Coverage,
};
