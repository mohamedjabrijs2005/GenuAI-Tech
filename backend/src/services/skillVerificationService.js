const { redactRow, REVEAL_DECISIONS_SQL } = require('../config/blindScreening');
const pool = require('../database/pool');
const { normalizeSkill } = require('../config/skillNormalize');
const { loadSkillLibrary, lookupSkillKey } = require('./skillLibraryService');
const { computeTargetSkillProof, ASSESSMENT_PASS_RATIO, PROVISIONAL_RATIO } = require('./skillProofService');
const { recomputeTargetCoverage } = require('./evidenceService');
const { logAudit } = require('./auditService');
const realtime = require('./realtimeService');
const { createCandidateNotification, createCompanyNotification } = require('./notificationService');
const {
  VERIFICATION_STATUSES,
  EVIDENCE_TYPES,
  NON_VERIFIABLE_EVIDENCE_TYPES,
  VERIFICATION_METHODS,
  PROOF_DIMENSIONS,
  EVIDENCE_VISIBILITY,
  REVIEWER_DECISIONS,
  inferProofDimension,
  inferVerificationMethod,
  assertValidEvidenceTransition,
  isAuthorizedReviewer,
  isPlatformVerificationAdmin,
  isSafeHttpUrl,
  toV1ProofStatus,
  evaluateEvidenceSignals,
  buildEvidenceDuplicateKey,
} = require('../config/skillVerification');
const { validateEvidenceUrl, inspectEvidenceLink } = require('../utils/evidenceLinkChecker');

function makeError(message, statusCode = 400, code = 'VERIFICATION_ERROR', details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  if (details) err.details = details;
  return err;
}

function buildCategoryMap(skills) {
  const map = new Map();
  for (const s of skills || []) {
    const key = String(s.skill_key || '').trim().toLowerCase();
    if (key) {
      map.set(key, {
        displayName: s.display_name || s.skill_key,
        category: s.category || 'General',
      });
    }
  }
  return map;
}

function computeNextActionForSkill(entry) {
  if (entry.verificationStatus === VERIFICATION_STATUSES.VERIFIED) {
    return 'Verified — keep evidence up to date if needed';
  }
  if (entry.verificationStatus === VERIFICATION_STATUSES.REJECTED) {
    return entry.openAppeals?.length > 0
      ? 'Appeal under review — wait for reviewer decision'
      : 'Review rejection reason, then resubmit updated evidence or submit an appeal';
  }
  if (entry.verificationStatus === VERIFICATION_STATUSES.ASSESSED) {
    if (entry.projectOwnership?.status !== 'VERIFIED') {
      return 'Assessment recorded — submit project or GitHub evidence to verify project ownership separately';
    }
    return 'Assessment completed — awaiting reviewer verification';
  }
  if (entry.verificationStatus === VERIFICATION_STATUSES.CLAIMED) {
    const hasPending = (entry.supportingEvidence || []).some((e) =>
      ['SUBMITTED', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUESTED'].includes(String(e.reviewStatus || '').toUpperCase())
    );
    if (hasPending) return 'Evidence submitted — awaiting reviewer decision';
    return 'Submit supporting evidence or complete a practical assessment';
  }
  return 'Confirm skill claim and submit supporting evidence or take an assessment';
}

function summarizeSkills(skills) {
  const counts = {
    total: skills.length,
    claimed: 0,
    assessed: 0,
    verified: 0,
    rejected: 0,
    notAssessed: 0,
  };
  for (const s of skills) {
    switch (s.verificationStatus) {
      case VERIFICATION_STATUSES.VERIFIED: counts.verified += 1; break;
      case VERIFICATION_STATUSES.ASSESSED: counts.assessed += 1; break;
      case VERIFICATION_STATUSES.CLAIMED: counts.claimed += 1; break;
      case VERIFICATION_STATUSES.REJECTED: counts.rejected += 1; break;
      default: counts.notAssessed += 1; break;
    }
  }
  return counts;
}

/**
 * Pure aggregation builder for the centralized Candidate Skill Profile.
 * Reused by both HTTP routes and automated unit tests.
 */
function buildCandidateSkillProfile({
  claims = [],
  evidence = [],
  assessments = [],
  appeals = [],
  skillLibrary = [],
  viewer = 'candidate',
  companyId = null,
}) {
  const categoryMap = buildCategoryMap(skillLibrary);
  const byKey = new Map();

  const ensureEntry = (rawName, explicitKey = null, explicitCategory = null) => {
    const cleanedName = String(rawName || '').trim();
    const resolvedKey = explicitKey
      ? String(explicitKey).trim().toLowerCase()
      : normalizeSkill(cleanedName) || cleanedName.toLowerCase();
    if (!resolvedKey) return null;

    if (!byKey.has(resolvedKey)) {
      const libMeta = categoryMap.get(resolvedKey);
      byKey.set(resolvedKey, {
        skillKey: resolvedKey,
        skillName: libMeta?.displayName || cleanedName || resolvedKey,
        category: explicitCategory || libMeta?.category || 'General',
        claimSources: new Set(),
        claimIds: [],
        confirmedClaim: false,
        rawClaims: [],
        rawEvidence: [],
        rawAssessments: [],
        rawAppeals: [],
      });
    }
    return byKey.get(resolvedKey);
  };

  for (const c of claims) {
    if (c.withdrawn_at) continue;
    const entry = ensureEntry(c.skill_name, c.skill_key, c.skill_category);
    if (!entry) continue;
    entry.claimSources.add(c.source || 'manual');
    entry.claimIds.push(c.id);
    if (c.confirmed_by_candidate) entry.confirmedClaim = true;
    entry.rawClaims.push(c);
  }

  for (const ev of evidence) {
    const status = String(ev.review_status || 'SUBMITTED').toUpperCase();
    if (status === 'WITHDRAWN') continue;
    // Strict privacy boundary: company viewers MUST NOT receive private evidence
    if (viewer === 'company') {
      const vis = String(ev.visibility || EVIDENCE_VISIBILITY.SHARED).toUpperCase();
      if (vis === EVIDENCE_VISIBILITY.PRIVATE) continue;
      if (companyId && ev.company_id && ev.company_id !== companyId) continue;
    }
    const label = ev.requirement_name || ev.skill_name || ev.skill_key || ev.title;
    const entry = ensureEntry(label, ev.skill_key || ev.requirement_skill_key);
    if (!entry) continue;
    entry.rawEvidence.push(ev);
  }

  for (const a of assessments) {
    if (viewer === 'company' && companyId && a.company_id && a.company_id !== companyId) continue;
    const label = a.requirement_name || a.skill_name || a.skill_key;
    const entry = ensureEntry(label, a.skill_key || a.requirement_skill_key);
    if (!entry) continue;
    entry.rawAssessments.push(a);
  }

  const appealsByEvidenceId = new Map();
  for (const ap of appeals) {
    if (viewer === 'company' && companyId && ap.company_id && ap.company_id !== companyId) continue;
    const list = appealsByEvidenceId.get(ap.evidence_id) || [];
    list.push({
      id: ap.id,
      evidenceId: ap.evidence_id,
      reason: ap.reason,
      supportingUrl: ap.supporting_url || null,
      status: ap.status,
      resolutionNote: ap.resolution_note || null,
      resolvedAt: ap.resolved_at || null,
      createdAt: ap.created_at || null,
    });
    appealsByEvidenceId.set(ap.evidence_id, list);
  }

  const skills = [];
  for (const entry of byKey.values()) {
    // 1. Assessment Performance (strictly separate from project ownership)
    const sortedAssessments = [...entry.rawAssessments].sort((a, b) => {
      const rA = Number(a.score) / (Number(a.max_score) || 100);
      const rB = Number(b.score) / (Number(b.max_score) || 100);
      return rB - rA;
    });
    const bestAssessment = sortedAssessments[0] || null;
    const bestRatio = bestAssessment
      ? Number(bestAssessment.score) / (Number(bestAssessment.max_score) || 100)
      : null;

    const assessmentPerformance = bestAssessment
      ? {
          status: bestRatio >= PROVISIONAL_RATIO ? VERIFICATION_STATUSES.ASSESSED : VERIFICATION_STATUSES.NOT_ASSESSED,
          passed: bestRatio >= ASSESSMENT_PASS_RATIO,
          score: Math.round(bestRatio * 10000) / 100,
          rawScore: Number(bestAssessment.score),
          maxScore: Number(bestAssessment.max_score) || 100,
          attemptId: bestAssessment.attempt_id || bestAssessment.id || null,
          date: bestAssessment.submitted_at || bestAssessment.evaluated_at || bestAssessment.created_at || null,
          gradingStatus: bestAssessment.grading_status || null,
          details: bestAssessment.assessment_notes || null,
        }
      : {
          status: VERIFICATION_STATUSES.NOT_ASSESSED,
          passed: false,
          score: null,
          rawScore: null,
          maxScore: null,
          attemptId: null,
          date: null,
          gradingStatus: null,
          details: null,
        };

    // 2. Supporting Evidence (sanitized for viewer)
    const supportingEvidence = entry.rawEvidence
      .sort((a, b) => new Date(b.submitted_at || b.created_at || 0).getTime() - new Date(a.submitted_at || a.created_at || 0).getTime())
      .map((e) => ({
        id: e.id,
        title: e.title || e.evidence_type || 'Evidence Item',
        evidenceType: e.evidence_type || 'OTHER',
        proofDimension: e.proof_dimension || inferProofDimension(e.evidence_type),
        visibility: String(e.visibility || EVIDENCE_VISIBILITY.SHARED).toUpperCase(),
        reviewStatus: String(e.review_status || 'SUBMITTED').toUpperCase(),
        externalUrl: e.external_url || null,
        fileUrl: e.file_url || null,
        description: e.description || null,
        verificationMethod: e.verification_method || null,
        reviewerNote: e.reviewer_note || null,
        reviewerName: e.reviewer_name || null,
        reviewedBy: e.reviewed_by || null,
        reviewedAt: e.reviewed_at || null,
        submittedAt: e.submitted_at || e.created_at || null,
        integritySignals: Array.isArray(e.integrity_signals) ? e.integrity_signals : [],
        targetId: e.target_id || null,
        requirementId: e.requirement_id || null,
        appeals: appealsByEvidenceId.get(e.id) || [],
      }));

    // 3. Project Ownership (strictly separate from assessment performance!)
    const projectEvidence = supportingEvidence.filter(
      (e) => e.proofDimension !== PROOF_DIMENSIONS.ASSESSMENT_PERFORMANCE
        && !NON_VERIFIABLE_EVIDENCE_TYPES.has(String(e.evidenceType || '').toUpperCase())
    );
    const acceptedProjectEv = projectEvidence.find((e) => e.reviewStatus === 'ACCEPTED') || null;
    const rejectedProjectEv = projectEvidence.find((e) => e.reviewStatus === 'REJECTED') || null;
    const pendingProjectEv = projectEvidence.find((e) => ['SUBMITTED', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUESTED'].includes(e.reviewStatus)) || null;

    const projectOwnership = {
      status: acceptedProjectEv
        ? VERIFICATION_STATUSES.VERIFIED
        : rejectedProjectEv && !pendingProjectEv
          ? VERIFICATION_STATUSES.REJECTED
          : pendingProjectEv
            ? 'PENDING_REVIEW'
            : 'NOT_VERIFIED',
      evidenceCount: projectEvidence.length,
      acceptedEvidence: acceptedProjectEv,
      verificationMethod: acceptedProjectEv?.verificationMethod || null,
      verifiedAt: acceptedProjectEv?.reviewedAt || null,
      reviewer: acceptedProjectEv?.reviewerName || acceptedProjectEv?.reviewedBy || null,
    };

    // 4. Overall Skill Verification Status (deterministic precedence)
    // Resume mention or claim NEVER auto-marks ASSESSED or VERIFIED.
    const acceptedEvidence = supportingEvidence.find(
      (e) => e.reviewStatus === 'ACCEPTED' && !NON_VERIFIABLE_EVIDENCE_TYPES.has(String(e.evidenceType || '').toUpperCase())
    ) || null;
    const latestRejected = supportingEvidence.find((e) => e.reviewStatus === 'REJECTED') || null;
    const hasPendingEvidence = supportingEvidence.some((e) =>
      ['SUBMITTED', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUESTED'].includes(e.reviewStatus)
    );

    let verificationStatus = VERIFICATION_STATUSES.NOT_ASSESSED;
    let verificationMethod = null;
    let verificationDate = null;
    let reviewer = null;
    let rejectionReason = null;

    if (acceptedEvidence) {
      verificationStatus = VERIFICATION_STATUSES.VERIFIED;
      verificationMethod = acceptedEvidence.verificationMethod || inferVerificationMethod(acceptedEvidence.evidenceType);
      verificationDate = acceptedEvidence.reviewedAt;
      reviewer = acceptedEvidence.reviewerName || acceptedEvidence.reviewedBy || null;
    } else if (bestAssessment && bestRatio >= PROVISIONAL_RATIO) {
      verificationStatus = VERIFICATION_STATUSES.ASSESSED;
      verificationMethod = 'PRACTICAL_ASSESSMENT';
      verificationDate = assessmentPerformance.date;
    } else if (latestRejected && !hasPendingEvidence) {
      verificationStatus = VERIFICATION_STATUSES.REJECTED;
      verificationDate = latestRejected.reviewedAt;
      reviewer = latestRejected.reviewerName || latestRejected.reviewedBy || null;
      rejectionReason = latestRejected.reviewerNote || 'Submitted evidence was not accepted.';
    } else if (entry.rawClaims.length > 0 || hasPendingEvidence) {
      verificationStatus = VERIFICATION_STATUSES.CLAIMED;
    }

    const openAppeals = supportingEvidence.flatMap((e) =>
      (e.appeals || []).filter((ap) => ap.status === 'OPEN' || ap.status === 'UNDER_REVIEW')
    );

    const sources = Array.from(entry.claimSources);
    const skillObj = {
      skillKey: entry.skillKey,
      skillName: entry.skillName,
      category: entry.category,
      claimIds: entry.claimIds,
      source: sources.length > 0 ? sources.join(', ') : (supportingEvidence.length > 0 ? 'evidence' : 'assessment'),
      claimSources: sources,
      confirmedByCandidate: entry.confirmedClaim,
      verificationStatus,
      assessmentScore: assessmentPerformance.score,
      assessmentPerformance,
      projectOwnership,
      supportingEvidence,
      verificationMethod,
      verificationDate,
      reviewer,
      rejectionReason,
      openAppeals,
      needsVerification: verificationStatus !== VERIFICATION_STATUSES.VERIFIED,
      canResubmit: verificationStatus === VERIFICATION_STATUSES.REJECTED || verificationStatus === VERIFICATION_STATUSES.CLAIMED || verificationStatus === VERIFICATION_STATUSES.NOT_ASSESSED,
      canAppeal: Boolean(latestRejected && openAppeals.length === 0 && verificationStatus === VERIFICATION_STATUSES.REJECTED),
      latestRejectedEvidenceId: latestRejected?.id || null,
    };
    skillObj.nextAction = computeNextActionForSkill(skillObj);
    skills.push(skillObj);
  }

  const order = { VERIFIED: 0, ASSESSED: 1, REJECTED: 2, CLAIMED: 3, NOT_ASSESSED: 4 };
  skills.sort((a, b) => (order[a.verificationStatus] ?? 9) - (order[b.verificationStatus] ?? 9) || a.skillName.localeCompare(b.skillName));

  return {
    skills,
    summary: summarizeSkills(skills),
    viewer,
  };
}

/**
 * Load candidate skill profile from DB (enforces tenant authorization for company callers).
 */
async function getCandidateSkillProfile(candidateId, { viewer = 'candidate', companyId = null } = {}) {
  const lib = await loadSkillLibrary(pool);

  if (viewer === 'company') {
    if (!companyId) {
      throw makeError('Company context required', 403, 'FORBIDDEN');
    }
    const authCheck = await pool.query(
      `SELECT 1 FROM targets WHERE candidate_id = $1 AND company_id = $2
       UNION
       SELECT 1 FROM applications WHERE candidate_id = $1 AND company_id = $2
       LIMIT 1`,
      [candidateId, companyId]
    );
    if (authCheck.rowCount === 0) {
      throw makeError('Candidate is not associated with your company workspace.', 403, 'FORBIDDEN');
    }
  }

  const evidencePrivacyClause = viewer === 'company'
    ? `AND COALESCE(e.visibility, 'SHARED') != 'PRIVATE' AND e.company_id = $2`
    : '';
  const evidenceParams = viewer === 'company' ? [candidateId, companyId] : [candidateId];

  const assessmentCompanyClause = viewer === 'company' ? `AND aa.company_id = $2` : '';
  const assessmentParams = viewer === 'company' ? [candidateId, companyId] : [candidateId];

  const appealsCompanyClause = viewer === 'company' ? `AND a.company_id = $2` : '';
  const appealsParams = viewer === 'company' ? [candidateId, companyId] : [candidateId];

  const [claimsRes, evidenceRes, assessmentsRes, appealsRes] = await Promise.all([
    pool.query(
      `SELECT id, skill_name, skill_key, skill_category, claim_text, source, confidence,
              confirmed_by_candidate, confirmed_at, withdrawn_at, verification_status,
              project_ownership_status, created_at, updated_at
       FROM skill_claims
       WHERE candidate_id = $1 AND withdrawn_at IS NULL
       ORDER BY created_at DESC`,
      [candidateId]
    ),
    pool.query(
      `SELECT e.id, e.target_id, e.company_id, e.requirement_id, e.skill_key, e.skill_claim_id,
              e.evidence_type, e.proof_dimension, e.visibility, e.verification_method,
              e.title, e.description, e.external_url, e.file_url, e.file_hash,
              e.review_status, e.reviewer_note, e.reviewed_by, e.reviewed_at,
              e.submitted_at, e.integrity_signals, e.created_at, e.updated_at,
              r.name AS requirement_name, r.skill_key AS requirement_skill_key,
              NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), '') AS reviewer_name
       FROM evidence e
       LEFT JOIN requirements r ON r.id = e.requirement_id
       LEFT JOIN users u ON u.id = e.reviewed_by
       WHERE e.candidate_id = $1
         AND e.review_status != 'WITHDRAWN'
         ${evidencePrivacyClause}
       ORDER BY e.created_at DESC`,
      evidenceParams
    ),
    pool.query(
      `SELECT ars.requirement_id, ars.score, ars.max_score, ars.assessment_notes,
              aa.id AS attempt_id, aa.company_id, aa.grading_status,
              aa.submitted_at, aa.evaluated_at, aa.created_at,
              r.name AS requirement_name, r.skill_key AS requirement_skill_key
       FROM assessment_requirement_scores ars
       JOIN assessment_attempts aa ON aa.id = ars.attempt_id
       LEFT JOIN requirements r ON r.id = ars.requirement_id
       WHERE aa.candidate_id = $1
         AND aa.status IN ('SUBMITTED', 'GRADED')
         ${assessmentCompanyClause}
       ORDER BY aa.submitted_at DESC NULLS LAST, aa.created_at DESC`,
      assessmentParams
    ),
    pool.query(
      `SELECT a.id, a.evidence_id, a.skill_claim_id, a.company_id, a.reason,
              a.supporting_url, a.status, a.resolution_note, a.resolved_by,
              a.resolved_at, a.created_at
       FROM skill_verification_appeals a
       WHERE a.candidate_id = $1
         ${appealsCompanyClause}
       ORDER BY a.created_at DESC`,
      appealsParams
    ),
  ]);

  return buildCandidateSkillProfile({
    claims: claimsRes.rows,
    evidence: evidenceRes.rows,
    assessments: assessmentsRes.rows,
    appeals: appealsRes.rows,
    skillLibrary: lib.skills,
    viewer,
    companyId,
  });
}

/**
 * Submit skill verification evidence (standalone or tied to a target/requirement).
 * Enforces input validation, URL safety, duplicate detection, and initial SUBMITTED status.
 */
async function submitSkillEvidence(candidateId, user, payload = {}) {
  const skillName = String(payload.skillName || '').trim();
  const title = String(payload.title || '').trim();
  const description = payload.description ? String(payload.description).trim() : null;
  const externalUrl = payload.externalUrl ? String(payload.externalUrl).trim() : null;
  const fileUrl = payload.fileUrl ? String(payload.fileUrl).trim() : null;
  const fileHash = payload.fileHash ? String(payload.fileHash).trim() : null;
  const evidenceType = String(payload.evidenceType || 'PROJECT_SUBMISSION').toUpperCase();
  const visibility = String(payload.visibility || EVIDENCE_VISIBILITY.SHARED).toUpperCase();
  const targetId = payload.targetId || null;
  const requirementId = payload.requirementId || null;

  if (!title) throw makeError('Evidence title is required.', 400, 'INVALID_INPUT');
  if (title.length > 255) throw makeError('Evidence title must be 255 characters or fewer.', 400, 'INVALID_INPUT');
  if (description && description.length > 4000) throw makeError('Description must be 4000 characters or fewer.', 400, 'INVALID_INPUT');
  if (!EVIDENCE_TYPES.includes(evidenceType)) {
    throw makeError(`Unsupported evidenceType. Allowed: ${EVIDENCE_TYPES.join(', ')}`, 400, 'INVALID_EVIDENCE_TYPE');
  }
  if (!['PRIVATE', 'SHARED'].includes(visibility)) {
    throw makeError('visibility must be PRIVATE or SHARED.', 400, 'INVALID_VISIBILITY');
  }
  if (externalUrl) {
    const extCheck = validateEvidenceUrl(externalUrl);
    if (!extCheck.valid) {
      throw makeError(extCheck.reason || 'externalUrl must be a valid https:// URL.', 400, 'INVALID_URL');
    }
  }
  if (fileUrl) {
    const fileCheck = validateEvidenceUrl(fileUrl);
    if (!fileCheck.valid) {
      throw makeError(fileCheck.reason || 'fileUrl must be a valid https:// URL.', 400, 'INVALID_URL');
    }
  }
  if (!skillName && !requirementId) {
    throw makeError('Either skillName or requirementId is required.', 400, 'INVALID_INPUT');
  }

  const lib = await loadSkillLibrary(pool);
  const canonicalKey = skillName
    ? (lookupSkillKey(skillName, lib.aliasMap, lib.skillKeys) || normalizeSkill(skillName))
    : null;
  const proofDimension = payload.proofDimension && Object.values(PROOF_DIMENSIONS).includes(String(payload.proofDimension).toUpperCase())
    ? String(payload.proofDimension).toUpperCase()
    : inferProofDimension(evidenceType);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let companyId = null;
    let vacancyId = null;
    let vacancyVersionId = null;
    let resolvedReqName = skillName;
    let resolvedSkillKey = canonicalKey;

    if (targetId) {
      const targetRes = await client.query(
        `SELECT id, candidate_id, company_id, vacancy_id, vacancy_version_id
         FROM targets WHERE id = $1 AND candidate_id = $2`,
        [targetId, candidateId]
      );
      if (targetRes.rowCount === 0) {
        await client.query('ROLLBACK');
        throw makeError('Target not found or access denied.', 404, 'NOT_FOUND');
      }
      const target = targetRes.rows[0];
      companyId = target.company_id;
      vacancyId = target.vacancy_id;
      vacancyVersionId = target.vacancy_version_id;
    }

    if (requirementId) {
      const reqRes = await client.query(
        `SELECT id, name, skill_key, role_id FROM requirements WHERE id = $1`,
        [requirementId]
      );
      if (reqRes.rowCount === 0) {
        await client.query('ROLLBACK');
        throw makeError('Requirement not found.', 404, 'NOT_FOUND');
      }
      if (vacancyId && reqRes.rows[0].role_id !== vacancyId) {
        await client.query('ROLLBACK');
        throw makeError('Specified requirement does not belong to the selected target vacancy.', 400, 'INVALID_REQUIREMENT');
      }
      resolvedReqName = resolvedReqName || reqRes.rows[0].name;
      resolvedSkillKey = resolvedSkillKey || reqRes.rows[0].skill_key || normalizeSkill(reqRes.rows[0].name);
    }

    // Ensure matching skill_claim exists (strictly as CLAIMED — never auto-verified)
    let skillClaimId = payload.skillClaimId || null;
    if (!skillClaimId && resolvedReqName) {
      const existingClaim = await client.query(
        `SELECT id FROM skill_claims
         WHERE candidate_id = $1 AND LOWER(TRIM(skill_name)) = LOWER(TRIM($2)) AND withdrawn_at IS NULL
         LIMIT 1`,
        [candidateId, resolvedReqName]
      );
      if (existingClaim.rowCount > 0) {
        skillClaimId = existingClaim.rows[0].id;
      } else {
        const libItem = lib.skills.find((s) => s.skill_key === resolvedSkillKey);
        const insClaim = await client.query(
          `INSERT INTO skill_claims
             (candidate_id, skill_name, skill_key, skill_category, source, confirmed_by_candidate, confirmed_at, verification_status)
           VALUES ($1, $2, $3, $4, 'manual', TRUE, NOW(), 'CLAIMED')
           RETURNING id`,
          [candidateId, resolvedReqName, resolvedSkillKey, libItem?.category || 'General']
        );
        skillClaimId = insClaim.rows[0].id;
      }
    }

    // Duplicate evidence guard (active non-withdrawn items only)
    const fp = buildEvidenceDuplicateKey({ skillKey: resolvedSkillKey, requirementId, title, externalUrl, fileHash });
    const dupRes = await client.query(
      `SELECT id, review_status, title FROM evidence
       WHERE candidate_id = $1
         AND review_status NOT IN ('WITHDRAWN', 'REJECTED')
         AND COALESCE(requirement_id::text, skill_key, '') = COALESCE($2, '')
         AND (
           LOWER(TRIM(title)) = $3
           OR ($4 != '' AND LOWER(TRIM(COALESCE(external_url, ''))) = $4)
           OR ($5 != '' AND LOWER(TRIM(COALESCE(file_hash, ''))) = $5)
         )
       LIMIT 1`,
      [candidateId, requirementId ? String(requirementId) : (resolvedSkillKey || ''), fp.normTitle, fp.normUrl, fp.normHash]
    );
    if (dupRes.rowCount > 0) {
      await client.query('ROLLBACK');
      throw makeError(
        `Duplicate evidence detected: "${dupRes.rows[0].title}" is already submitted (${dupRes.rows[0].review_status}).`,
        409,
        'DUPLICATE_EVIDENCE'
      );
    }

    // Check if candidate previously had rejected evidence for this skill (for non-accusatory review signal)
    const prevRejected = await client.query(
      `SELECT id FROM evidence
       WHERE candidate_id = $1
         AND review_status = 'REJECTED'
         AND COALESCE(requirement_id::text, skill_key, '') = COALESCE($2, '')
       LIMIT 1`,
      [candidateId, requirementId ? String(requirementId) : (resolvedSkillKey || '')]
    );

    const signals = evaluateEvidenceSignals({
      evidenceType,
      title,
      description,
      externalUrl,
      fileUrl,
      isResubmission: prevRejected.rowCount > 0,
    });

    const linkWarnings = [];
    let linkCheck = null;
    if (externalUrl) {
      try {
        linkCheck = await inspectEvidenceLink(
          { url: externalUrl, evidenceType },
          { probeGitHub: false }
        );
        if (linkCheck && Array.isArray(linkCheck.signals)) {
          for (const sig of linkCheck.signals) {
            if (sig.severity === 'review' || sig.severity === 'warning') {
              linkWarnings.push(sig.message);
            }
          }
        }
      } catch (linkErr) {
        linkWarnings.push(`Link check could not complete: ${linkErr.message}`);
      }
    }

    const metadata = {
      ...(payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {}),
      ...(linkWarnings.length > 0 ? { linkWarnings } : {}),
    };
    const ins = await client.query(
      `INSERT INTO evidence
         (target_id, candidate_id, company_id, vacancy_id, vacancy_version_id,
          requirement_id, skill_key, skill_claim_id, evidence_type, proof_dimension,
          visibility, title, description, external_url, file_url, file_hash,
          metadata, integrity_signals, review_status, submitted_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb,'SUBMITTED',NOW(),NOW(),NOW())
       RETURNING id, target_id, requirement_id, skill_key, skill_claim_id, evidence_type,
                 proof_dimension, visibility, title, description, external_url, file_url,
                 integrity_signals, review_status, submitted_at, created_at`,
      [
        targetId,
        candidateId,
        companyId,
        vacancyId,
        vacancyVersionId,
        requirementId,
        resolvedSkillKey,
        skillClaimId,
        evidenceType,
        proofDimension,
        visibility,
        title,
        description,
        externalUrl,
        fileUrl,
        fileHash,
        JSON.stringify(metadata),
        JSON.stringify(signals),
      ]
    );
    const evidenceItem = ins.rows[0];

    await logAudit(client, {
      companyId,
      user,
      actorRole: 'CANDIDATE',
      action: 'SKILL_EVIDENCE_SUBMITTED',
      entityType: 'Evidence',
      entityId: evidenceItem.id,
      newStatus: 'SUBMITTED',
      reason: `Candidate submitted ${evidenceType} evidence for ${resolvedReqName}`,
      details: {
        candidateId,
        skillKey: resolvedSkillKey,
        requirementId,
        evidenceType,
        proofDimension,
        visibility,
        signalCount: signals.length,
      },
    });

    if (targetId) {
      await computeTargetSkillProof(client, targetId).catch(() => {});
      await recomputeTargetCoverage(client, targetId).catch(() => {});
    }

    await client.query('COMMIT');
    try {
      realtime.emitToCandidate(candidateId, 'evidence:updated', {
        evidenceId: evidenceItem?.id,
        candidateId,
        skillKey: resolvedSkillKey,
        status: 'SUBMITTED',
      });
      if (companyId && visibility !== 'PRIVATE') {
        realtime.emitToCompany(companyId, 'evidence:updated', {
          evidenceId: evidenceItem?.id,
          candidateId,
          skillKey: resolvedSkillKey,
          status: 'SUBMITTED',
        });
        await createCompanyNotification(pool, {
          companyId,
          type: 'evidence_gap',
          title: 'New skill evidence submitted',
          message: `A candidate submitted "${title}" for verification.`,
          entityType: 'evidence',
          entityId: evidenceItem?.id,
        }).catch(() => {});
      }
    } catch (_) {}
    return {
      ...evidenceItem,
      v1ProofStatus: toV1ProofStatus({ verification_status: 'CLAIMED' }, [evidenceItem], null),
      warnings: linkWarnings,
      ...(linkCheck ? { linkCheck } : {}),
    };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Authorized reviewer accepts/rejects/requests more info on submitted evidence.
 * Enforces role authorization, tenant isolation, state machine, verification method, and audit log.
 */
async function reviewEvidenceDecision(evidenceId, reviewerUser, {
  companyMembership = null,
  decision,
  verificationMethod = null,
  reviewerNote = null,
  viaAppeal = false,
} = {}) {
  if (!isAuthorizedReviewer(reviewerUser, companyMembership)) {
    throw makeError('Forbidden: You are not authorized to verify or reject candidate evidence.', 403, 'FORBIDDEN_REVIEWER');
  }

  const rawDecision = String(decision || '').trim().toUpperCase();
  const normalizedDecision = rawDecision === 'ACCEPT'
    ? 'ACCEPTED'
    : rawDecision === 'REJECT'
      ? 'REJECTED'
      : rawDecision;
  if (!REVIEWER_DECISIONS.includes(normalizedDecision)) {
    throw makeError(`Decision must be one of: ACCEPT, REJECT, ${REVIEWER_DECISIONS.join(', ')}`, 400, 'INVALID_DECISION');
  }

  const trimmedNote = reviewerNote ? String(reviewerNote).trim() : '';

  const platformAdmin = isPlatformVerificationAdmin(reviewerUser);
  const companyId = companyMembership?.company_id || null;
  if (!platformAdmin && !companyId) {
    throw makeError('Company membership required to review evidence.', 403, 'FORBIDDEN');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const evRes = await client.query(
      `SELECT e.id, e.target_id, e.candidate_id, e.company_id, e.requirement_id,
              e.skill_key, e.skill_claim_id, e.evidence_type, e.proof_dimension,
              e.visibility, e.review_status, e.title
       FROM evidence e
       WHERE e.id = $1`,
      [evidenceId]
    );
    if (evRes.rowCount === 0) {
      await client.query('ROLLBACK');
      throw makeError('Evidence record not found.', 404, 'NOT_FOUND');
    }
    const ev = evRes.rows[0];

    // Prevent self-review (candidate cannot review their own evidence)
    if (reviewerUser?.candidate_id && String(reviewerUser.candidate_id) === String(ev.candidate_id)) {
      await client.query('ROLLBACK');
      throw makeError('Forbidden: Reviewers cannot review their own evidence.', 403, 'SELF_REVIEW_BLOCKED');
    }
    if (ev.candidate_id && String(ev.candidate_id) === String(reviewerUser?.id)) {
      await client.query('ROLLBACK');
      throw makeError('Forbidden: Reviewers cannot review their own evidence.', 403, 'SELF_REVIEW_BLOCKED');
    }

    // Enforce tenant isolation and private evidence protection
    if (!platformAdmin) {
      if (ev.company_id !== companyId) {
        await client.query('ROLLBACK');
        throw makeError('Evidence record not found or access denied.', 404, 'NOT_FOUND');
      }
      if (String(ev.visibility || 'SHARED').toUpperCase() === EVIDENCE_VISIBILITY.PRIVATE) {
        await client.query('ROLLBACK');
        throw makeError('Forbidden: Private candidate evidence cannot be accessed or reviewed by a company.', 403, 'PRIVATE_EVIDENCE');
      }
    }

    // Prevent self-claims from ever becoming VERIFIED
    if (normalizedDecision === 'ACCEPTED' && NON_VERIFIABLE_EVIDENCE_TYPES.has(String(ev.evidence_type || '').toUpperCase())) {
      await client.query('ROLLBACK');
      throw makeError('Self-declared claims or resume mentions cannot be accepted as verified evidence.', 400, 'SELF_CLAIM_NOT_VERIFIABLE');
    }

    // Enforce state machine
    assertValidEvidenceTransition(ev.review_status, normalizedDecision, { viaAppeal });

    if (trimmedNote.length < 5) {
      await client.query('ROLLBACK');
      throw makeError(
        normalizedDecision === 'REJECTED'
          ? 'A clear reason (at least 5 characters) is required when rejecting evidence.'
          : 'A reviewer note of at least 5 characters is required.',
        400,
        normalizedDecision === 'REJECTED' ? 'REJECTION_REASON_REQUIRED' : 'REVIEW_NOTE_REQUIRED'
      );
    }

    let resolvedMethod = null;
    if (normalizedDecision === 'ACCEPTED') {
      resolvedMethod = verificationMethod
        ? String(verificationMethod).toUpperCase()
        : inferVerificationMethod(ev.evidence_type);
      if (!VERIFICATION_METHODS.includes(resolvedMethod)) {
        await client.query('ROLLBACK');
        throw makeError(`verificationMethod must be one of: ${VERIFICATION_METHODS.join(', ')}`, 400, 'INVALID_METHOD');
      }
    }

    const upd = await client.query(
      `UPDATE evidence
       SET review_status = $1,
           verification_method = COALESCE($2, verification_method),
           reviewed_by = $3,
           reviewed_at = NOW(),
           reviewer_note = $4,
           updated_at = NOW()
       WHERE id = $5
       RETURNING id, target_id, candidate_id, company_id, requirement_id, skill_key,
                 skill_claim_id, evidence_type, proof_dimension, review_status,
                 verification_method, reviewed_by, reviewed_at, reviewer_note`,
      [normalizedDecision, resolvedMethod, reviewerUser.id, trimmedNote || null, evidenceId]
    );
    const updated = upd.rows[0];

    // Keep linked skill_claim synchronized (assessment performance never verifies project ownership!)
    if (ev.skill_claim_id) {
      if (normalizedDecision === 'ACCEPTED') {
        const updatesProjectOwnership = String(ev.proof_dimension || '').toUpperCase() !== PROOF_DIMENSIONS.ASSESSMENT_PERFORMANCE;
        await client.query(
          `UPDATE skill_claims
           SET verification_status = 'VERIFIED',
               verified_evidence_id = $1,
               verification_method = $2,
               verified_by = $3,
               verified_at = NOW(),
               rejection_reason = NULL,
               project_ownership_status = CASE WHEN $4 THEN 'VERIFIED' ELSE project_ownership_status END,
               updated_at = NOW()
           WHERE id = $5`,
          [evidenceId, resolvedMethod, reviewerUser.id, updatesProjectOwnership, ev.skill_claim_id]
        );
      } else if (normalizedDecision === 'REJECTED') {
        await client.query(
          `UPDATE skill_claims
           SET verification_status = CASE WHEN verification_status = 'VERIFIED' THEN verification_status ELSE 'REJECTED' END,
               rejection_reason = $1,
               project_ownership_status = CASE WHEN project_ownership_status = 'VERIFIED' THEN project_ownership_status ELSE 'REJECTED' END,
               updated_at = NOW()
           WHERE id = $2`,
          [trimmedNote, ev.skill_claim_id]
        );
      }
    }

    const oldV1Status = toV1ProofStatus({ verification_status: 'CLAIMED' }, [ev], null);
    const newV1Status = normalizedDecision === 'ACCEPTED'
      ? toV1ProofStatus({ verification_status: 'VERIFIED' }, [updated], null)
      : normalizedDecision === 'REJECTED'
        ? toV1ProofStatus({ verification_status: 'REJECTED' }, [updated], null)
        : toV1ProofStatus({ verification_status: 'CLAIMED' }, [updated], null);

    await logAudit(client, {
      companyId: ev.company_id,
      user: reviewerUser,
      actorRole: companyMembership?.member_role || reviewerUser.role,
      action: normalizedDecision === 'ACCEPTED'
        ? 'SKILL_EVIDENCE_VERIFIED'
        : normalizedDecision === 'REJECTED'
          ? 'SKILL_EVIDENCE_REJECTED'
          : `EVIDENCE_${normalizedDecision}`,
      entityType: 'Evidence',
      entityId: evidenceId,
      oldStatus: ev.review_status,
      newStatus: normalizedDecision,
      reason: trimmedNote,
      details: {
        actorId: reviewerUser?.id || null,
        candidateId: ev.candidate_id,
        targetId: ev.target_id,
        requirementId: ev.requirement_id,
        skillKey: ev.skill_key,
        verificationMethod: resolvedMethod,
        oldV1Status,
        newV1Status,
        note: trimmedNote,
        viaAppeal,
      },
    });

    let coverage = null;
    let proof = null;
    if (ev.target_id) {
      proof = await computeTargetSkillProof(client, ev.target_id).catch(() => null);
      coverage = await recomputeTargetCoverage(client, ev.target_id).catch(() => null);
    }

    await client.query('COMMIT');
    try {
      const targetRooms = [];
      if (ev.candidate_id) targetRooms.push(`candidate:${ev.candidate_id}`);
      if (ev.company_id) targetRooms.push(`company:${ev.company_id}`);
      realtime.emitToRooms(targetRooms, 'evidence:updated', {
        evidenceId,
        candidateId: ev.candidate_id,
        skillKey: ev.skill_key,
        status: normalizedDecision,
        viaAppeal,
      });
      if (ev.candidate_id) {
        const statusWord = normalizedDecision === 'ACCEPTED'
          ? 'accepted and verified'
          : normalizedDecision === 'REJECTED'
            ? 'rejected'
            : normalizedDecision.toLowerCase().replace(/_/g, ' ');
        await createCandidateNotification(pool, {
          candidateId: ev.candidate_id,
          title: `Evidence ${statusWord}`,
          message: trimmedNote
            ? `Reviewer decision on "${ev.title || 'your submission'}": ${trimmedNote}`
            : `Your submission "${ev.title || 'skill evidence'}" was ${statusWord}.`,
          type: normalizedDecision === 'ACCEPTED' ? 'SUCCESS' : normalizedDecision === 'REJECTED' ? 'WARNING' : 'INFO',
          link: '/candidate/profile',
        }).catch(() => {});
      }
    } catch (_) {}
    return { evidence: updated, coverage, proof };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Candidate submits a correction/appeal for a rejected or limited verification decision.
 */
async function createVerificationAppeal(evidenceId, candidateId, user, { reason, supportingUrl = null } = {}) {
  const trimmedReason = String(reason || '').trim();
  if (!trimmedReason || trimmedReason.length < 10) {
    throw makeError('Please provide an explanation of at least 10 characters for your appeal.', 400, 'INVALID_INPUT');
  }
  if (!isSafeHttpUrl(supportingUrl)) {
    throw makeError('supportingUrl must be a valid http or https URL.', 400, 'INVALID_URL');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const evRes = await client.query(
      `SELECT id, candidate_id, company_id, skill_claim_id, review_status, title
       FROM evidence WHERE id = $1 AND candidate_id = $2`,
      [evidenceId, candidateId]
    );
    if (evRes.rowCount === 0) {
      await client.query('ROLLBACK');
      throw makeError('Evidence record not found or access denied.', 404, 'NOT_FOUND');
    }
    const ev = evRes.rows[0];

    if (!['REJECTED', 'LIMITED'].includes(String(ev.review_status || '').toUpperCase())) {
      await client.query('ROLLBACK');
      throw makeError('Only REJECTED or LIMITED verification decisions can be appealed.', 400, 'APPEAL_NOT_ALLOWED');
    }

    const existing = await client.query(
      `SELECT id FROM skill_verification_appeals
       WHERE evidence_id = $1 AND status IN ('OPEN', 'UNDER_REVIEW')
       LIMIT 1`,
      [evidenceId]
    );
    if (existing.rowCount > 0) {
      await client.query('ROLLBACK');
      throw makeError('An open appeal already exists for this evidence item.', 409, 'DUPLICATE_OPEN_APPEAL');
    }

    const ins = await client.query(
      `INSERT INTO skill_verification_appeals
         (evidence_id, skill_claim_id, candidate_id, company_id, reason, supporting_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'OPEN')
       RETURNING id, evidence_id, skill_claim_id, status, reason, supporting_url, created_at`,
      [evidenceId, ev.skill_claim_id, candidateId, ev.company_id, trimmedReason, supportingUrl ? String(supportingUrl).trim() : null]
    );

    await logAudit(client, {
      companyId: ev.company_id,
      user,
      actorRole: 'CANDIDATE',
      action: 'VERIFICATION_APPEAL_SUBMITTED',
      entityType: 'SkillVerificationAppeal',
      entityId: ins.rows[0].id,
      newStatus: 'OPEN',
      reason: trimmedReason,
      details: { evidenceId, candidateId, title: ev.title },
    });

    await client.query('COMMIT');
    try {
      const appealRow = ins.rows[0];
      const targetRooms = [`candidate:${candidateId}`];
      if (ev.company_id) targetRooms.push(`company:${ev.company_id}`);
      realtime.emitToRooms(targetRooms, 'appeal:updated', {
        appealId: appealRow.id,
        evidenceId,
        candidateId,
        status: 'OPEN',
      });
      if (ev.company_id) {
        await createCompanyNotification(pool, {
          companyId: ev.company_id,
          type: 'evidence_gap',
          title: 'Verification appeal submitted',
          message: `A candidate appealed the review decision on "${ev.title || 'submitted evidence'}".`,
          entityType: 'evidence',
          entityId: evidenceId,
        }).catch(() => {});
      }
    } catch (_) {}
    return ins.rows[0];
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

async function listCandidateAppeals(candidateId) {
  const res = await pool.query(
    `SELECT a.id, a.evidence_id, a.skill_claim_id, a.reason, a.supporting_url,
            a.status, a.resolution_note, a.resolved_at, a.created_at,
            e.title AS evidence_title, e.review_status AS evidence_status
     FROM skill_verification_appeals a
     JOIN evidence e ON e.id = a.evidence_id
     WHERE a.candidate_id = $1
     ORDER BY a.created_at DESC`,
    [candidateId]
  );
  return res.rows;
}

async function listCompanyAppeals(companyId) {
  const res = await pool.query(
    `SELECT a.id, a.evidence_id, a.skill_claim_id, a.candidate_id, a.reason,
            a.supporting_url, a.status, a.resolution_note, a.resolved_at, a.created_at,
            e.title AS evidence_title, e.review_status AS evidence_status,
            e.skill_key, c.first_name, c.last_name, c.email,
            EXISTS (SELECT 1 FROM targets rt WHERE rt.candidate_id = a.candidate_id AND rt.company_id = $1 AND rt.recruiter_decision IN (${REVEAL_DECISIONS_SQL})) AS identity_revealed
     FROM skill_verification_appeals a
     JOIN evidence e ON e.id = a.evidence_id
     JOIN candidates c ON c.id = a.candidate_id
     WHERE a.company_id = $1
       AND COALESCE(e.visibility, 'SHARED') != 'PRIVATE'
     ORDER BY CASE WHEN a.status IN ('OPEN', 'UNDER_REVIEW') THEN 0 ELSE 1 END, a.created_at DESC`,
    [companyId]
  );
  return res.rows.map((r) => redactRow(r, { revealed: r.identity_revealed, idField: 'candidate_id' }));
}

async function resolveVerificationAppeal(appealId, reviewerUser, {
  companyMembership = null,
  decision,
  resolutionNote,
  verificationMethod = null,
} = {}) {
  if (!isAuthorizedReviewer(reviewerUser, companyMembership)) {
    throw makeError('Forbidden: You are not authorized to resolve verification appeals.', 403, 'FORBIDDEN_REVIEWER');
  }
  const normalized = String(decision || '').toUpperCase();
  if (!['UPHELD', 'REVERSED'].includes(normalized)) {
    throw makeError('decision must be UPHELD or REVERSED.', 400, 'INVALID_DECISION');
  }
  const note = String(resolutionNote || '').trim();
  if (!note) {
    throw makeError('A resolution note explaining the appeal decision is required.', 400, 'RESOLUTION_NOTE_REQUIRED');
  }

  const platformAdmin = isPlatformVerificationAdmin(reviewerUser);
  const companyId = companyMembership?.company_id || null;

  const client = await pool.connect();
  let updatedAppeal = null;
  let evidenceResult = null;
  try {
    await client.query('BEGIN');
    const apRes = await client.query(
      `SELECT a.id, a.evidence_id, a.company_id, a.candidate_id, a.status,
              e.target_id, e.requirement_id, e.skill_key, e.skill_claim_id,
              e.evidence_type, e.proof_dimension, e.visibility, e.review_status, e.title
       FROM skill_verification_appeals a
       JOIN evidence e ON e.id = a.evidence_id
       WHERE a.id = $1`,
      [appealId]
    );
    if (apRes.rowCount === 0) {
      await client.query('ROLLBACK');
      throw makeError('Appeal not found.', 404, 'NOT_FOUND');
    }
    const ap = apRes.rows[0];
    if (!platformAdmin && ap.company_id !== companyId) {
      await client.query('ROLLBACK');
      throw makeError('Appeal not found or access denied.', 404, 'NOT_FOUND');
    }
    if (!platformAdmin && String(ap.visibility || 'SHARED').toUpperCase() === EVIDENCE_VISIBILITY.PRIVATE) {
      await client.query('ROLLBACK');
      throw makeError('Forbidden: Private candidate evidence appeals cannot be resolved by a company.', 403, 'PRIVATE_EVIDENCE');
    }
    if (!['OPEN', 'UNDER_REVIEW'].includes(ap.status)) {
      await client.query('ROLLBACK');
      throw makeError(`Appeal is already resolved (${ap.status}).`, 409, 'APPEAL_ALREADY_RESOLVED');
    }

    if (normalized === 'REVERSED') {
      if (NON_VERIFIABLE_EVIDENCE_TYPES.has(String(ap.evidence_type || '').toUpperCase())) {
        await client.query('ROLLBACK');
        throw makeError('Self-declared claims or resume mentions cannot be accepted as verified evidence.', 400, 'SELF_CLAIM_NOT_VERIFIABLE');
      }
      assertValidEvidenceTransition(ap.review_status, 'ACCEPTED', { viaAppeal: true });

      const resolvedMethod = verificationMethod
        ? String(verificationMethod).toUpperCase()
        : inferVerificationMethod(ap.evidence_type);
      if (!VERIFICATION_METHODS.includes(resolvedMethod)) {
        await client.query('ROLLBACK');
        throw makeError(`verificationMethod must be one of: ${VERIFICATION_METHODS.join(', ')}`, 400, 'INVALID_METHOD');
      }

      const evUpd = await client.query(
        `UPDATE evidence
         SET review_status = $1,
             verification_method = COALESCE($2, verification_method),
             reviewed_by = $3,
             reviewed_at = NOW(),
             reviewer_note = $4,
             updated_at = NOW()
         WHERE id = $5
         RETURNING id, target_id, candidate_id, company_id, requirement_id, skill_key,
                   skill_claim_id, evidence_type, proof_dimension, review_status,
                   verification_method, reviewed_by, reviewed_at, reviewer_note`,
        ['ACCEPTED', resolvedMethod, reviewerUser.id, `Appeal reversed: ${note}`, ap.evidence_id]
      );

      if (ap.skill_claim_id) {
        const updatesProjectOwnership = String(ap.proof_dimension || '').toUpperCase() !== PROOF_DIMENSIONS.ASSESSMENT_PERFORMANCE;
        await client.query(
          `UPDATE skill_claims
           SET verification_status = 'VERIFIED',
               verified_evidence_id = $1,
               verification_method = $2,
               verified_by = $3,
               verified_at = NOW(),
               rejection_reason = NULL,
               project_ownership_status = CASE WHEN $4 THEN 'VERIFIED' ELSE project_ownership_status END,
               updated_at = NOW()
           WHERE id = $5`,
          [ap.evidence_id, resolvedMethod, reviewerUser.id, updatesProjectOwnership, ap.skill_claim_id]
        );
      }

      await logAudit(client, {
        companyId: ap.company_id,
        user: reviewerUser,
        actorRole: companyMembership?.member_role || reviewerUser.role,
        action: 'SKILL_EVIDENCE_VERIFIED',
        entityType: 'Evidence',
        entityId: ap.evidence_id,
        oldStatus: ap.review_status,
        newStatus: 'ACCEPTED',
        reason: `Appeal reversed: ${note}`,
        details: {
          candidateId: ap.candidate_id,
          targetId: ap.target_id,
          requirementId: ap.requirement_id,
          skillKey: ap.skill_key,
          verificationMethod: resolvedMethod,
          viaAppeal: true,
        },
      });

      let coverage = null;
      let proof = null;
      if (ap.target_id) {
        proof = await computeTargetSkillProof(client, ap.target_id).catch(() => null);
        coverage = await recomputeTargetCoverage(client, ap.target_id).catch(() => null);
      }
      evidenceResult = { evidence: evUpd.rows[0], coverage, proof };
    }

    const upd = await client.query(
      `UPDATE skill_verification_appeals
       SET status = $1, resolution_note = $2, resolved_by = $3, resolved_at = NOW(), updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [normalized, note, reviewerUser.id, appealId]
    );
    updatedAppeal = upd.rows[0];

    await logAudit(client, {
      companyId: ap.company_id,
      user: reviewerUser,
      actorRole: companyMembership?.member_role || reviewerUser.role,
      action: normalized === 'REVERSED' ? 'VERIFICATION_APPEAL_REVERSED' : 'VERIFICATION_APPEAL_UPHELD',
      entityType: 'SkillVerificationAppeal',
      entityId: appealId,
      oldStatus: ap.status,
      newStatus: normalized,
      reason: note,
      details: { evidenceId: ap.evidence_id, candidateId: ap.candidate_id },
    });

    await client.query('COMMIT');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }

  try {
    const targetRooms = [];
    if (updatedAppeal?.candidate_id) targetRooms.push(`candidate:${updatedAppeal.candidate_id}`);
    if (updatedAppeal?.company_id) targetRooms.push(`company:${updatedAppeal.company_id}`);
    realtime.emitToRooms(targetRooms, 'appeal:updated', {
      appealId,
      evidenceId: updatedAppeal?.evidence_id,
      candidateId: updatedAppeal?.candidate_id,
      status: updatedAppeal?.status,
    });
    if (evidenceResult?.evidence) {
      realtime.emitToRooms(targetRooms, 'evidence:updated', {
        evidenceId: updatedAppeal?.evidence_id,
        candidateId: updatedAppeal?.candidate_id,
        skillKey: evidenceResult.evidence.skill_key,
        status: 'ACCEPTED',
        viaAppeal: true,
      });
    }
    if (updatedAppeal?.candidate_id) {
      await createCandidateNotification(pool, {
        candidateId: updatedAppeal.candidate_id,
        title: `Appeal ${String(updatedAppeal.status || '').toLowerCase()}`,
        message: `Reviewer resolved your verification appeal: ${note}`,
        type: updatedAppeal.status === 'REVERSED' ? 'SUCCESS' : 'INFO',
        link: '/candidate/profile',
      }).catch(() => {});
    }
  } catch (_) {}

  return { appeal: updatedAppeal, evidenceResult };
}

module.exports = {
  buildCandidateSkillProfile,
  getCandidateSkillProfile,
  submitSkillEvidence,
  reviewEvidenceDecision,
  createVerificationAppeal,
  listCandidateAppeals,
  listCompanyAppeals,
  resolveVerificationAppeal,
};
