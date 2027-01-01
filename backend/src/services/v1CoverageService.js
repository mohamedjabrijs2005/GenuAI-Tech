'use strict';

const pool = require('../database/pool');
const { isRevealed, redactRow } = require('../config/blindScreening');
const { toPublicDecision, toCandidateTrackerLabel } = require('../config/v1Decision');
const { toV1ProofStatus } = require('../config/skillVerification');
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
 * Collect unique evidence IDs referenced inside an application snapshot payload.
 */
function collectSnapshotEvidenceIds(payload) {
  const ids = new Set();
  const payloadEv = Array.isArray(payload?.evidence) ? payload.evidence : [];
  for (const e of payloadEv) {
    if (e?.id) ids.add(String(e.id));
  }
  const skills = Array.isArray(payload?.skills) ? payload.skills : [];
  for (const s of skills) {
    const links = Array.isArray(s?.evidenceLinks) ? s.evidenceLinks : [];
    for (const l of links) {
      if (l?.id) ids.add(String(l.id));
    }
  }
  return [...ids];
}

/**
 * Pure informational live_review computation comparing live review_status of the
 * exact evidence rows referenced by the immutable snapshot.
 *
 * NEVER used for snapshot summary, sort order, or decision eligibility.
 */
function computeLiveReviewFromSnapshot(payload, liveEvidenceMap = new Map()) {
  const skills = Array.isArray(payload?.skills) ? payload.skills : [];
  const payloadClaims = Array.isArray(payload?.claims) ? payload.claims : [];
  const payloadEvidence = Array.isArray(payload?.evidence) ? payload.evidence : [];
  const total = skills.length;

  let reviewedAfterApply = false;
  const evById = new Map();
  for (const e of payloadEvidence) {
    if (e?.id) evById.set(String(e.id), e);
  }
  for (const s of skills) {
    for (const l of (Array.isArray(s?.evidenceLinks) ? s.evidenceLinks : [])) {
      if (l?.id && !evById.has(String(l.id))) {
        evById.set(String(l.id), {
          id: l.id,
          evidenceType: l.evidenceType || 'PROJECT_SUBMISSION',
          reviewStatus: l.reviewStatus || 'SUBMITTED',
        });
      }
    }
  }

  for (const [id, snapEv] of evById.entries()) {
    const liveRow = liveEvidenceMap.get(String(id));
    if (!liveRow) continue;
    const snapStatus = String(snapEv.reviewStatus || snapEv.review_status || 'SUBMITTED').toUpperCase();
    const liveStatus = String(liveRow.review_status || liveRow.reviewStatus || '').toUpperCase();
    if (liveStatus && liveStatus !== snapStatus) {
      reviewedAfterApply = true;
    }
  }

  let verified = 0;
  let pending = 0;
  let gaps = 0;

  for (const s of skills) {
    const snapStatus = String(s.status || 'NO_CLAIM').toUpperCase();
    const key = s.skillKey || null;
    const reqId = s.requirementId || null;
    const nameLower = String(s.name || '').trim().toLowerCase();

    const matchedClaim = payloadClaims.find(
      (c) =>
        (key && (c.skillKey || c.skill_key) === key) ||
        String(c.skillName || c.skill_name || '').trim().toLowerCase() === nameLower
    ) || null;

    const linkIds = new Set(
      (Array.isArray(s.evidenceLinks) ? s.evidenceLinks : [])
        .map((l) => (l?.id ? String(l.id) : null))
        .filter(Boolean)
    );

    const matchedSnapEv = [];
    const seenEvIds = new Set();
    for (const e of payloadEvidence) {
      const idStr = e?.id ? String(e.id) : null;
      const matchesSkill =
        (idStr && linkIds.has(idStr)) ||
        (reqId && (e.requirementId || e.requirement_id) && String(e.requirementId || e.requirement_id) === String(reqId)) ||
        (matchedClaim?.id && (e.skillClaimId || e.skill_claim_id) && String(e.skillClaimId || e.skill_claim_id) === String(matchedClaim.id)) ||
        (key && (e.skillKey || e.skill_key) && (e.skillKey || e.skill_key) === key);
      if (matchesSkill) {
        if (idStr) seenEvIds.add(idStr);
        matchedSnapEv.push(e);
      }
    }
    for (const l of (Array.isArray(s.evidenceLinks) ? s.evidenceLinks : [])) {
      const idStr = l?.id ? String(l.id) : null;
      if (idStr && !seenEvIds.has(idStr)) {
        seenEvIds.add(idStr);
        matchedSnapEv.push({
          id: l.id,
          evidenceType: l.evidenceType || 'PROJECT_SUBMISSION',
          reviewStatus: l.reviewStatus || 'SUBMITTED',
        });
      }
    }

    const liveEvList = matchedSnapEv.map((e) => {
      const liveRow = e?.id ? liveEvidenceMap.get(String(e.id)) : null;
      return {
        review_status: String(
          liveRow?.review_status || liveRow?.reviewStatus || e.reviewStatus || e.review_status || 'SUBMITTED'
        ).toUpperCase(),
        evidence_type: String(
          liveRow?.evidence_type || liveRow?.evidenceType || e.evidenceType || e.evidence_type || 'PROJECT_SUBMISSION'
        ).toUpperCase(),
      };
    });

    const effectiveClaim = matchedClaim
      ? { verification_status: matchedClaim.verificationStatus || matchedClaim.verification_status || 'CLAIMED' }
      : snapStatus === 'NO_CLAIM'
        ? null
        : {
            verification_status:
              snapStatus === 'VERIFIED' ? 'VERIFIED' : snapStatus === 'UNCONFIRMED' ? 'REJECTED' : 'CLAIMED',
          };

    const liveStatus = toV1ProofStatus(effectiveClaim, liveEvList, null);
    if (liveStatus === 'VERIFIED') {
      verified += 1;
    } else if (liveStatus === 'PENDING') {
      pending += 1;
    } else {
      gaps += 1;
    }
  }

  return {
    verified,
    pending,
    gaps,
    summary: `${verified} of ${total} VERIFIED`,
    label: 'Reviewed after apply',
    reviewed_after_apply: reviewedAfterApply,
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
 * Snapshot summary and sort order NEVER read live tables.
 * Adds informational live_review computed only from the evidence IDs referenced by each snapshot.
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

  // Batch-load live statuses ONLY for evidence rows referenced in snapshots (informational live_review)
  const allSnapshotEvIds = new Set();
  for (const row of targetsRes.rows) {
    if (row.snapshot_payload) {
      for (const id of collectSnapshotEvidenceIds(row.snapshot_payload)) {
        allSnapshotEvIds.add(id);
      }
    }
  }
  const liveEvidenceByCandAndId = new Map();
  if (allSnapshotEvIds.size > 0) {
    const evIds = [...allSnapshotEvIds];
    const evRes = await pool.query(
      `SELECT id, candidate_id, review_status, evidence_type
         FROM evidence
        WHERE id = ANY($1::uuid[])`,
      [evIds]
    );
    for (const ev of evRes.rows) {
      liveEvidenceByCandAndId.set(`${ev.candidate_id}:${ev.id}`, ev);
    }
  }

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
    const candLiveMap = new Map();
    if (row.snapshot_payload) {
      for (const id of collectSnapshotEvidenceIds(row.snapshot_payload)) {
        const ev = liveEvidenceByCandAndId.get(`${row.candidate_id}:${id}`);
        if (ev) candLiveMap.set(String(id), ev);
      }
    }
    const liveReview = computeLiveReviewFromSnapshot(payload, candLiveMap);

    const revealed = isRevealed(row.recruiter_decision);
    const redacted = redactRow(
      {
        candidate_id: row.candidate_id,
        first_name: row.first_name,
        last_name: row.last_name,
        email: row.email,
        phone: row.phone,
        location: row.location,
        live_review: redactRow(liveReview, { revealed, idField: 'candidate_id' }),
      },
      { revealed, idField: 'candidate_id' }
    );

    // Strip helper keys injected by nested redactRow on live_review so live_review keeps its exact public shape
    const safeLiveReview = {
      verified: redacted.live_review.verified,
      pending: redacted.live_review.pending,
      gaps: redacted.live_review.gaps,
      summary: redacted.live_review.summary,
      label: redacted.live_review.label,
      reviewed_after_apply: Boolean(redacted.live_review.reviewed_after_apply),
    };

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
        : redacted.display_name || redacted.candidate_label || `Candidate ${String(row.candidate_id || '').slice(0, 6)}`,
      first_name: redacted.first_name,
      last_name: redacted.last_name,
      email: redacted.email,
      decision: publicDecision,
      statusLabel: toCandidateTrackerLabel(row.recruiter_decision),
      decisionReason: publicDecision !== 'APPLIED' ? (row.recruiter_notes || null) : null,
      decidedAt: publicDecision !== 'APPLIED' ? row.recruiter_decided_at : null,
      ...coverage,
      live_review: safeLiveReview,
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
  computeLiveReviewFromSnapshot,
  collectSnapshotEvidenceIds,
  sortV1CoverageRows,
  getVacancyV1Coverage,
};
