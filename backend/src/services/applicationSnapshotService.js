'use strict';

const { toV1ProofStatus, NON_VERIFIABLE_EVIDENCE_TYPES } = require('../config/skillVerification');
const { normalizeSkill } = require('../config/skillNormalize');
const { isMustHaveType } = require('../validators/v1RequirementRules');

/**
 * Pure snapshot payload builder (no DB calls).
 * Captures the candidate's claims, evidence, assessments, v1 proof statuses,
 * and vacancy must-have list at apply time.
 *
 * Snapshots are strictly immutable: there is NO UPDATE or DELETE path
 * for application_snapshots anywhere in this codebase.
 */
function buildSnapshotPayload({
  mustHaves = [],
  claims = [],
  evidence = [],
  assessments = [],
  appliedAt = new Date().toISOString(),
  aliasMap,
}) {
  const mustHaveReqs = mustHaves
    .filter((r) => isMustHaveType(r))
    .map((r) => ({
      id: r.id,
      name: r.name,
      skillKey: r.skill_key || r.skillKey || normalizeSkill(r.name, aliasMap),
      reqType: r.req_type || r.reqType || r.importance || 'REQUIRED',
    }));

  const normalizedClaims = claims.map((c) => ({
    id: c.id,
    skillName: c.skill_name || c.skillName,
    skillKey: c.skill_key || c.skillKey || normalizeSkill(c.skill_name || c.skillName, aliasMap),
    source: c.source || 'manual',
    verificationStatus: c.verification_status || c.verificationStatus || 'CLAIMED',
    confirmedByCandidate: Boolean(c.confirmed_by_candidate ?? c.confirmedByCandidate),
  }));

  const normalizedEvidence = evidence
    .filter((e) => String(e.review_status || e.reviewStatus || '').toUpperCase() !== 'WITHDRAWN')
    .filter((e) => String(e.visibility || 'SHARED').toUpperCase() !== 'PRIVATE')
    .map((e) => ({
      id: e.id,
      requirementId: e.requirement_id || e.requirementId || null,
      skillClaimId: e.skill_claim_id || e.skillClaimId || null,
      skillKey: e.skill_key || e.skillKey || null,
      evidenceType: e.evidence_type || e.evidenceType || 'PROJECT_SUBMISSION',
      title: e.title || 'Evidence',
      externalUrl: e.external_url || e.externalUrl || null,
      reviewStatus: String(e.review_status || e.reviewStatus || 'SUBMITTED').toUpperCase(),
    }));

  const skills = mustHaveReqs.map((req) => {
    const key = req.skillKey;
    const matchedClaim = normalizedClaims.find(
      (c) => (key && c.skillKey === key) || String(c.skillName || '').trim().toLowerCase() === String(req.name || '').trim().toLowerCase()
    ) || null;

    const matchedEvidence = normalizedEvidence.filter((e) => {
      if (e.requirementId && req.id && String(e.requirementId) === String(req.id)) return true;
      if (matchedClaim?.id && e.skillClaimId && String(e.skillClaimId) === String(matchedClaim.id)) return true;
      if (key && e.skillKey && e.skillKey === key) return true;
      return false;
    });

    const matchedAssessment = assessments.find((a) => {
      const aKey = a.requirement_skill_key || a.skill_key || a.skillKey;
      return (a.requirement_id && req.id && String(a.requirement_id) === String(req.id)) || (key && aKey && aKey === key);
    }) || null;

    const status = toV1ProofStatus(
      matchedClaim ? { verification_status: matchedClaim.verificationStatus } : null,
      matchedEvidence.map((e) => ({ review_status: e.reviewStatus, evidence_type: e.evidenceType })),
      matchedAssessment
    );

    const evidenceLinks = matchedEvidence
      .filter((e) => Boolean(e.externalUrl) && !NON_VERIFIABLE_EVIDENCE_TYPES.has(String(e.evidenceType).toUpperCase()))
      .map((e) => ({
        id: e.id,
        title: e.title,
        url: e.externalUrl,
        reviewStatus: e.reviewStatus,
      }));

    return {
      requirementId: req.id,
      name: req.name,
      skillKey: key,
      status,
      evidenceLinks,
      hasEvidence: matchedEvidence.length > 0,
    };
  });

  return {
    version: 1,
    appliedAt,
    mustHaves: mustHaveReqs,
    claims: normalizedClaims,
    evidence: normalizedEvidence,
    skills,
  };
}

/**
 * Create an immutable application_snapshots row for a newly created target
 * and link targets.snapshot_id (idempotent via UNIQUE(target_id)).
 */
async function createSnapshotForTarget(client, targetId, { candidateId, vacancyId, appliedAt }) {
  const existing = await client.query(
    `SELECT id, payload, created_at FROM application_snapshots WHERE target_id = $1 LIMIT 1`,
    [targetId]
  );
  if (existing.rowCount > 0) {
    return existing.rows[0];
  }

  const [reqsRes, claimsRes, evRes, assessRes] = await Promise.all([
    client.query(
      `SELECT id, name, skill_key, req_type, importance
       FROM requirements
       WHERE role_id = $1
       ORDER BY created_at ASC`,
      [vacancyId]
    ),
    client.query(
      `SELECT id, skill_name, skill_key, source, verification_status, confirmed_by_candidate
       FROM skill_claims
       WHERE candidate_id = $1 AND withdrawn_at IS NULL`,
      [candidateId]
    ),
    client.query(
      `SELECT id, requirement_id, skill_claim_id, skill_key, evidence_type, title, external_url, review_status, visibility
       FROM evidence
       WHERE candidate_id = $1
         AND COALESCE(review_status, 'SUBMITTED') <> 'WITHDRAWN'
         AND COALESCE(visibility, 'SHARED') <> 'PRIVATE'`,
      [candidateId]
    ),
    client.query(
      `SELECT ars.requirement_id, r.skill_key AS requirement_skill_key, ars.score, ars.max_score
       FROM assessment_requirement_scores ars
       LEFT JOIN requirements r ON r.id = ars.requirement_id
       JOIN assessment_attempts aa ON aa.id = ars.attempt_id
       WHERE aa.candidate_id = $1`,
      [candidateId]
    ).catch(() => ({ rows: [] })),
  ]);

  const payload = buildSnapshotPayload({
    mustHaves: reqsRes.rows,
    claims: claimsRes.rows,
    evidence: evRes.rows,
    assessments: assessRes.rows,
    appliedAt: appliedAt || new Date().toISOString(),
  });

  const ins = await client.query(
    `INSERT INTO application_snapshots (target_id, payload)
     VALUES ($1, $2::jsonb)
     ON CONFLICT (target_id) DO NOTHING
     RETURNING id, payload, created_at`,
    [targetId, JSON.stringify(payload)]
  );

  let snapshot = ins.rows[0];
  if (!snapshot) {
    const reread = await client.query(
      `SELECT id, payload, created_at FROM application_snapshots WHERE target_id = $1 LIMIT 1`,
      [targetId]
    );
    snapshot = reread.rows[0];
  }

  if (snapshot?.id) {
    await client.query(
      `UPDATE targets SET snapshot_id = COALESCE(snapshot_id, $1) WHERE id = $2`,
      [snapshot.id, targetId]
    );
  }

  return snapshot;
}

module.exports = {
  buildSnapshotPayload,
  createSnapshotForTarget,
};
