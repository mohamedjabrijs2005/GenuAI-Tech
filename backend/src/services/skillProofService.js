const pool = require('../database/pool');

/**
 * skillProofService — deterministic proof-level engine (new GenuAI core).
 *
 * Proof levels per target × requirement:
 *   verified     — trusted evidence ACCEPTED (reviewer-verified credential/referee/employer)
 *   assessed     — passing official assessment (>= 70% fully graded) or accepted evidence
 *   claimed      — candidate-confirmed skill claim exists, no proof yet
 *   not_assessed — nothing at all
 *
 * Status per checklist item:
 *   meets / partial / missing / trainable
 *
 * Rules are deterministic on purpose (Phase 1). No external AI dependency.
 * AI-generated explanations can later fill match_explanations with generated_by='ai'.
 */

const { DEFAULT_PASS_MARK } = require('../config/passMark');
const { classifyRequirementMapping, MAPPING_STATES } = require('../config/requirementMapping');
const { normalizeSkill } = require('../config/skillNormalize');
const ASSESSMENT_PASS_RATIO = DEFAULT_PASS_MARK / 100;
const PROVISIONAL_RATIO = 0.40;

// Skills considered "adjacent" for trainable-gap classification (Phase 1 heuristic).
// Trainable = candidate shows strong adjacent evidence on other must-have skills.
const TRAINABLE_ADJACENCY = {
  'docker': ['git', 'linux', 'devops', 'node.js', 'python', 'backend'],
  'kubernetes': ['docker', 'devops', 'linux'],
  'sql': ['python', 'excel', 'data'],
  'react': ['javascript', 'html', 'css'],
  'typescript': ['javascript'],
  'aws': ['linux', 'docker', 'devops'],
};

function normalize(name) {
  return String(name || '').trim().toLowerCase();
}

/**
 * Compute the proof level for one requirement given target-scoped data.
 */
function computeProofForRequirement(requirement, {
  evidence = [],
  assessments = [],
  confirmedClaims = [],
  hasStrongAdjacentEvidence = false,
  claimStrength = null, // TODO(ai): parsed resume confidence once LLM parsing exists
}) {
  const mappingState = classifyRequirementMapping(requirement);
  if (mappingState === MAPPING_STATES.NON_SKILL) {
    return {
      requirementId: requirement.id,
      skillName: requirement.name,
      importance: requirement.importance || requirement.requirement_type || 'REQUIRED',
      mappingStatus: MAPPING_STATES.NON_SKILL,
      nonSkillReason: requirement.non_skill_reason || requirement.nonSkillReason || null,
      proofLevel: 'not_a_skill',
      status: 'not_a_skill',
      score: null,
      maxScore: null,
      evidenceId: null,
      assessmentResultId: null,
      trainable: false,
      reason: `Not a skill requirement: ${requirement.non_skill_reason || requirement.nonSkillReason || 'documented non-skill item'}.`,
    };
  }
  if (mappingState === MAPPING_STATES.NEEDS_MAPPING) {
    return {
      requirementId: requirement.id,
      skillName: requirement.name,
      importance: requirement.importance || requirement.requirement_type || 'REQUIRED',
      mappingStatus: MAPPING_STATES.NEEDS_MAPPING,
      nonSkillReason: null,
      proofLevel: 'needs_mapping',
      status: 'needs_mapping',
      score: null,
      maxScore: null,
      evidenceId: null,
      assessmentResultId: null,
      trainable: false,
      reason: 'Needs skill mapping review — not counted as a candidate gap.',
    };
  }

  const viewer = arguments[1]?.viewer || 'candidate';
  const reqEvidenceAll = evidence.filter((e) => e.requirement_id === requirement.id);
  const reqEvidence = viewer === 'company'
    ? reqEvidenceAll.filter((e) => String(e.visibility || 'SHARED').toUpperCase() !== 'PRIVATE')
    : reqEvidenceAll;
  const reqAssessments = assessments.filter((a) => a.requirement_id === requirement.id);

  // Sort assessments by best score ratio descending so score, attempt_id, and date match the exact winning attempt
  const sortedAssessments = [...reqAssessments].sort((a, b) => {
    const ratioA = Number(a.score) / (Number(a.max_score) || 100);
    const ratioB = Number(b.score) / (Number(b.max_score) || 100);
    return ratioB - ratioA;
  });
  const bestAssessment = sortedAssessments[0] || null;
  const bestRatio = bestAssessment
    ? Number(bestAssessment.score) / (Number(bestAssessment.max_score) || 100)
    : null;

  // Strictly block SELF_CLAIM / RESUME_MENTION from ever counting as VERIFIED evidence
  const verifiedEvidence = reqEvidence.find(
    (e) => e.review_status === 'ACCEPTED'
      && e.evidence_type !== 'SELF_CLAIM'
      && e.evidence_type !== 'RESUME_MENTION'
  );
  const rejectedEvidence = reqEvidence
    .filter((e) => e.review_status === 'REJECTED')
    .sort((a, b) => new Date(b.reviewed_at || b.updated_at || b.created_at || 0).getTime() - new Date(a.reviewed_at || a.updated_at || a.created_at || 0).getTime())[0] || null;
  const pendingEvidence = reqEvidence.find(
    (e) => ['SUBMITTED', 'UNDER_REVIEW', 'PENDING_REVIEW', 'MORE_INFORMATION_REQUESTED'].includes(e.review_status)
  ) || null;

  // Separate proof dimension 1: Assessment Performance (never auto-verifies project ownership)
  const assessmentPerformance = bestAssessment
    ? {
        status: bestRatio >= ASSESSMENT_PASS_RATIO ? 'ASSESSED' : bestRatio >= PROVISIONAL_RATIO ? 'ASSESSED' : 'NOT_ASSESSED',
        passed: bestRatio >= ASSESSMENT_PASS_RATIO,
        score: Math.round(bestRatio * 10000) / 100,
        rawScore: Number(bestAssessment.score),
        maxScore: Number(bestAssessment.max_score) || 100,
        attemptId: bestAssessment.attempt_id || null,
        date: bestAssessment.submitted_at || bestAssessment.evaluated_at || bestAssessment.created_at || null,
        gradingStatus: bestAssessment.grading_status || null,
      }
    : {
        status: 'NOT_ASSESSED',
        passed: false,
        score: null,
        rawScore: null,
        maxScore: null,
        attemptId: null,
        date: null,
        gradingStatus: null,
      };

  // Separate proof dimension 2: Project Ownership (never auto-verified by an assessment pass)
  const projectEvidence = reqEvidence.filter(
    (e) => String(e.proof_dimension || '').toUpperCase() !== 'ASSESSMENT_PERFORMANCE'
      && !['PRACTICAL_ASSESSMENT', 'CODING_CHALLENGE', 'SELF_CLAIM', 'RESUME_MENTION'].includes(String(e.evidence_type || '').toUpperCase())
  );
  const verifiedProjectEvidence = projectEvidence.find((e) => e.review_status === 'ACCEPTED') || null;
  const rejectedProjectEvidence = projectEvidence.find((e) => e.review_status === 'REJECTED') || null;
  const pendingProjectEvidence = projectEvidence.find((e) => ['SUBMITTED', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUESTED'].includes(e.review_status)) || null;
  const projectOwnership = {
    status: verifiedProjectEvidence
      ? 'VERIFIED'
      : rejectedProjectEvidence && !pendingProjectEvidence
        ? 'REJECTED'
        : pendingProjectEvidence
          ? 'PENDING_REVIEW'
          : 'NOT_VERIFIED',
    evidenceId: verifiedProjectEvidence?.id || rejectedProjectEvidence?.id || pendingProjectEvidence?.id || null,
    evidenceType: verifiedProjectEvidence?.evidence_type || rejectedProjectEvidence?.evidence_type || null,
    verificationMethod: verifiedProjectEvidence?.verification_method || null,
    verifiedAt: verifiedProjectEvidence?.reviewed_at || null,
    reviewer: verifiedProjectEvidence?.reviewer_name || verifiedProjectEvidence?.reviewed_by || null,
    evidenceCount: projectEvidence.length,
  };

  let proofLevel = 'not_assessed';
  let status = 'missing';
  let reason = '';
  let score = null;
  let maxScore = null;
  let evidenceId = null;
  let assessmentResultId = null;
  let verificationMethod = null;
  let verifiedAt = null;
  let verifiedBy = null;
  let rejectionReason = null;

  if (verifiedEvidence) {
    proofLevel = 'verified';
    status = 'meets';
    reason = `Verified evidence accepted: "${verifiedEvidence.title || verifiedEvidence.evidence_type}" (reviewer-accepted).`;
    evidenceId = verifiedEvidence.id;
    verificationMethod = verifiedEvidence.verification_method || null;
    verifiedAt = verifiedEvidence.reviewed_at || null;
    verifiedBy = verifiedEvidence.reviewed_by || null;
    if (bestAssessment) {
      score = Math.round(bestRatio * 10000) / 100;
      maxScore = 100;
      assessmentResultId = bestAssessment.attempt_id;
    }
  } else if (bestRatio !== null && bestRatio >= ASSESSMENT_PASS_RATIO) {
    proofLevel = 'assessed';
    status = 'meets';
    score = bestRatio * 100;
    maxScore = 100;
    assessmentResultId = bestAssessment.attempt_id;
    verificationMethod = 'PRACTICAL_ASSESSMENT';
    reason = `Official assessment passed with ${Math.round(bestRatio * 100)}% (threshold ${ASSESSMENT_PASS_RATIO * 100}%). Project ownership remains separate and requires project evidence.`;
  } else if (bestRatio !== null && bestRatio >= PROVISIONAL_RATIO) {
    proofLevel = 'assessed';
    status = 'partial';
    score = bestRatio * 100;
    maxScore = 100;
    assessmentResultId = bestAssessment.attempt_id;
    verificationMethod = 'PRACTICAL_ASSESSMENT';
    reason = `Official assessment scored ${Math.round(bestRatio * 100)}% — below the ${ASSESSMENT_PASS_RATIO * 100}% pass threshold; partial proof only.`;
  } else if (rejectedEvidence && !pendingEvidence) {
    proofLevel = 'rejected';
    status = 'rejected';
    evidenceId = rejectedEvidence.id;
    rejectionReason = rejectedEvidence.reviewer_note || 'Evidence was not accepted by the reviewer.';
    verifiedAt = rejectedEvidence.reviewed_at || null;
    verifiedBy = rejectedEvidence.reviewed_by || null;
    reason = `Submitted evidence was rejected: ${rejectionReason} You may resubmit updated evidence or request an appeal.`;
  } else {
    const targetKey = normalizeSkill(requirement.skill_key || requirement.skillKey || requirement.name);
    const claim = confirmedClaims.find(
      (c) => normalizeSkill(c.skill_name) === targetKey || normalize(c.skill_name) === normalize(requirement.name)
    );
    if (claim) {
      proofLevel = 'claimed';
      status = 'partial';
      reason = `Candidate-confirmed ${claim.source === 'resume' ? 'resume' : 'profile'} claim "${claim.skill_name}"; not yet assessed.`;
      evidenceId = claim.id;
    } else {
      proofLevel = 'not_assessed';
      // Trainable gap: no proof, but adjacent must-have skills show strong proof
      const reqKey = normalize(requirement.name);
      const adjacency = TRAINABLE_ADJACENCY[reqKey] || [];
      const adjacentKey = adjacency[0];
      const isTrainableByType = String(requirement.importance || '').toUpperCase() === 'PREFERRED'
        || String(requirement.requirement_type || '').toUpperCase() === 'PREFERRED';
      if (hasStrongAdjacentEvidence || isTrainableByType || adjacentKey) {
        status = 'trainable';
        reason = adjacentKey
          ? `No proof for "${requirement.name}", but adjacent skill "${adjacentKey}" shows proof — trainable gap.`
          : 'No proof yet, but the requirement is marked preferred/trainable in the approved checklist.';
      } else {
        status = 'missing';
        reason = `No claim, evidence, or assessment result for "${requirement.name}".`;
      }
    }
  }

  return {
    requirementId: requirement.id,
    skillName: requirement.name,
    importance: requirement.importance || requirement.requirement_type || 'REQUIRED',
    mappingStatus: MAPPING_STATES.MAPPED,
    skillKey: requirement.skill_key || requirement.skillKey || null,
    proofLevel,
    status,
    score,
    maxScore,
    evidenceId,
    assessmentResultId,
    assessmentAttemptId: bestAssessment?.attempt_id || null,
    assessmentPerformance,
    projectOwnership,
    verificationMethod,
    verifiedAt,
    verifiedBy,
    rejectionReason,
    evidenceTypes: [...new Set(reqEvidence.map((e) => e.evidence_type).filter(Boolean))],
    trainable: status === 'trainable',
    reason,
  };
}

/**
 * Compute and persist proof levels for every checklist item on a target.
 * Called after evidence review, assessment grading, or claim confirmation.
 */
async function computeTargetSkillProof(dbOrPool, targetId, options = {}) {
  const db = dbOrPool || pool;
  const viewer = options.viewer || 'candidate';

  const targetRes = await db.query(
    `SELECT id, candidate_id, company_id, vacancy_id FROM targets WHERE id = $1`,
    [targetId]
  );
  if (targetRes.rowCount === 0) throw new Error(`Target ${targetId} not found`);
  const target = targetRes.rows[0];

  const reqsRes = await db.query(
    `SELECT id, name, importance, requirement_type, skill_key, mapping_status, non_skill_reason FROM requirements
     WHERE role_id = $1 ORDER BY created_at ASC`,
    [target.vacancy_id]
  );
  const requirements = reqsRes.rows;

  const evidenceRes = await db.query(
    `SELECT e.id, e.requirement_id, e.review_status, e.evidence_type, e.title,
            e.proof_dimension, e.visibility, e.verification_method,
            e.reviewer_note, e.reviewed_by, e.reviewed_at, e.updated_at, e.created_at,
            NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), '') AS reviewer_name
     FROM evidence e
     LEFT JOIN users u ON u.id = e.reviewed_by
     WHERE e.target_id = $1
       AND e.review_status != 'WITHDRAWN'
       AND COALESCE(e.visibility, 'SHARED') != 'PRIVATE'`,
    [targetId]
  );
  const assessmentsRes = await db.query(
    `SELECT ars.requirement_id, ars.score, ars.max_score, aa.id AS attempt_id,
            aa.grading_status, aa.submitted_at, aa.evaluated_at, aa.created_at
     FROM assessment_requirement_scores ars
     JOIN assessment_attempts aa ON aa.id = ars.attempt_id
     WHERE aa.target_id = $1 AND aa.status IN ('SUBMITTED', 'GRADED')`,
    [targetId]
  );
  const claimsRes = await db.query(
    `SELECT id, skill_name, source FROM skill_claims
     WHERE candidate_id = $1 AND confirmed_by_candidate = TRUE AND withdrawn_at IS NULL`,
    [target.candidate_id]
  );

  const evidence = evidenceRes.rows;
  const assessments = assessmentsRes.rows;
  const confirmedClaims = claimsRes.rows;

  // Adjacency check: does the candidate have strong (assessed/verified) proof on any skill?
  const strongSkills = new Set(
    requirements.filter((r) => {
      const p = computeProofForRequirement(r, { evidence, assessments, confirmedClaims, viewer });
      return p.proofLevel === 'verified' || (p.proofLevel === 'assessed' && p.status === 'meets');
    }).map((r) => normalize(r.name))
  );
  const hasStrongAdjacentEvidence = (reqName) => {
    const adjacency = TRAINABLE_ADJACENCY[normalize(reqName)] || [];
    return adjacency.some((a) => strongSkills.has(a));
  };

  const results = requirements.map((req) =>
    computeProofForRequirement(req, {
      evidence,
      assessments,
      confirmedClaims,
      viewer,
      hasStrongAdjacentEvidence: hasStrongAdjacentEvidence(req.name),
    })
  );

  // Only persist authoritative target_skill_proof when computing with full candidate-side data
  if (viewer !== 'company') {
    for (const r of results) {
      await db.query(
        `INSERT INTO target_skill_proof
           (target_id, vacancy_id, requirement_id, skill_name, proof_level, status,
            score, max_score, evidence_id, assessment_result_id, assessment_attempt_id,
            assessment_status, project_ownership_status, verification_method,
            verified_at, verified_by, rejection_reason, evidence_types, trainable, reason, computed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb, $19, $20, NOW())
         ON CONFLICT (target_id, requirement_id) DO UPDATE SET
           skill_name = EXCLUDED.skill_name,
           proof_level = EXCLUDED.proof_level,
           status = EXCLUDED.status,
           score = EXCLUDED.score,
           max_score = EXCLUDED.max_score,
           evidence_id = EXCLUDED.evidence_id,
           assessment_result_id = EXCLUDED.assessment_result_id,
           assessment_attempt_id = EXCLUDED.assessment_attempt_id,
           assessment_status = EXCLUDED.assessment_status,
           project_ownership_status = EXCLUDED.project_ownership_status,
           verification_method = EXCLUDED.verification_method,
           verified_at = EXCLUDED.verified_at,
           verified_by = EXCLUDED.verified_by,
           rejection_reason = EXCLUDED.rejection_reason,
           evidence_types = EXCLUDED.evidence_types,
           trainable = EXCLUDED.trainable,
           reason = EXCLUDED.reason,
           computed_at = NOW()`,
        [
          targetId, target.vacancy_id, r.requirementId, r.skillName, r.proofLevel, r.status,
          r.score, r.maxScore, r.evidenceId, r.assessmentResultId, r.assessmentAttemptId || null,
          r.assessmentPerformance?.status || 'NOT_ASSESSED',
          r.projectOwnership?.status || 'NOT_VERIFIED',
          r.verificationMethod || null,
          r.verifiedAt || null,
          r.verifiedBy || null,
          r.rejectionReason || null,
          JSON.stringify(r.evidenceTypes || []),
          r.trainable, r.reason,
        ]
      );

      await db.query(
        `INSERT INTO match_explanations
           (target_id, vacancy_id, requirement_id, proof_level, reason, evidence_reference, interview_focus, generated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'rules')`,
        [targetId, target.vacancy_id, r.requirementId, r.proofLevel, r.reason,
          r.evidenceId ? `evidence:${r.evidenceId}` : (r.assessmentResultId ? `assessment:${r.assessmentResultId}` : null),
          r.status === 'partial' || r.status === 'trainable' || r.status === 'rejected'
            ? `Validate "${r.skillName}" through a practical task in the interview`
            : null]
      );
    }
  }

  return { targetId, vacancyId: target.vacancy_id, skills: results };
}

/**
 * Overall fit category for a candidate against ONE vacancy (never a universal score).
 */
function computeOverallFit(skills) {
  const mapped = skills.filter((s) => s.status !== 'not_a_skill' && s.status !== 'needs_mapping');
  if (mapped.length === 0) return 'partial';
  const must = mapped.filter((s) => String(s.importance).toUpperCase().includes('REQUIRED') || String(s.importance).toUpperCase().includes('MUST'));
  const check = must.length > 0 ? must : mapped;
  const meets = check.filter((s) => s.status === 'meets').length;
  const partial = check.filter((s) => s.status === 'partial').length;
  const missing = check.filter((s) => s.status === 'missing').length;

  if (meets === check.length) return 'strong';
  if (meets + partial === check.length) return 'promising';
  if (missing < check.length / 2) return 'partial';
  return 'not_ready';
}

module.exports = {
  computeTargetSkillProof,
  computeProofForRequirement,
  computeOverallFit,
  TRAINABLE_ADJACENCY,
  normalize,
  ASSESSMENT_PASS_RATIO,
  PROVISIONAL_RATIO,
};
