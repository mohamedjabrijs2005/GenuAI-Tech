/**
 * Canonical rules for the Candidate Skill Verification System.
 *
 * Core integrity principles:
 * - Assessment Score != Evidence != Hiring Decision.
 * - Resume mentions and candidate declarations are CLAIMED only (never ASSESSED/VERIFIED).
 * - Completing an assessment verifies ASSESSMENT_PERFORMANCE only — never PROJECT_OWNERSHIP.
 * - Automated checks produce review signals only — never automatic accusations or rejections.
 */

const VERIFICATION_STATUSES = Object.freeze({
  NOT_ASSESSED: 'NOT_ASSESSED',
  CLAIMED: 'CLAIMED',
  ASSESSED: 'ASSESSED',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
});

const EVIDENCE_TYPES = Object.freeze([
  'PRACTICAL_ASSESSMENT',
  'CODING_CHALLENGE',
  'TECHNICAL_TASK',
  'PROJECT_SUBMISSION',
  'GITHUB_REPO',
  'LIVE_DEMO',
  'REVIEWER_APPROVED',
  'PROJECT',
  'CERTIFICATE',
  'WORK_SAMPLE',
  'REFERENCE',
  'PORTFOLIO',
  'OTHER',
]);

const NON_VERIFIABLE_EVIDENCE_TYPES = new Set(['SELF_CLAIM', 'RESUME_MENTION']);

const VERIFICATION_METHODS = Object.freeze([
  'PRACTICAL_ASSESSMENT',
  'CODE_REVIEW',
  'PROJECT_DEMO',
  'GITHUB_HISTORY_REVIEW',
  'CREDENTIAL_CHECK',
  'EMPLOYER_REFERENCE',
  'PORTFOLIO_REVIEW',
  'MANUAL_REVIEWER',
]);

const PROOF_DIMENSIONS = Object.freeze({
  ASSESSMENT_PERFORMANCE: 'ASSESSMENT_PERFORMANCE',
  PROJECT_OWNERSHIP: 'PROJECT_OWNERSHIP',
  REVIEWER_VERIFICATION: 'REVIEWER_VERIFICATION',
});

const EVIDENCE_VISIBILITY = Object.freeze({
  PRIVATE: 'PRIVATE',
  SHARED: 'SHARED',
});

const EVIDENCE_REVIEW_STATUSES = Object.freeze([
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'MORE_INFORMATION_REQUESTED',
  'ACCEPTED',
  'LIMITED',
  'REJECTED',
  'WITHDRAWN',
]);

const REVIEWER_DECISIONS = Object.freeze([
  'ACCEPTED',
  'LIMITED',
  'REJECTED',
  'MORE_INFORMATION_REQUESTED',
]);

const ALLOWED_REVIEWER_ROLES = new Set([
  'COMPANY_OWNER',
  'COMPANY_ADMIN',
  'HIRING_MANAGER',
  'RECRUITER',
  'COMPANY_RECRUITER',
  'ADMIN',
  'VERIFICATION_ADMIN',
  'SUPER_ADMIN',
  'GENUAI_ADMIN',
]);

/**
 * Valid evidence status transitions (server-side state machine).
 */
const EVIDENCE_TRANSITIONS = Object.freeze({
  DRAFT: new Set(['SUBMITTED', 'WITHDRAWN']),
  SUBMITTED: new Set(['UNDER_REVIEW', 'ACCEPTED', 'LIMITED', 'REJECTED', 'MORE_INFORMATION_REQUESTED', 'WITHDRAWN']),
  UNDER_REVIEW: new Set(['ACCEPTED', 'LIMITED', 'REJECTED', 'MORE_INFORMATION_REQUESTED', 'WITHDRAWN']),
  MORE_INFORMATION_REQUESTED: new Set(['SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'LIMITED', 'REJECTED', 'WITHDRAWN']),
  LIMITED: new Set(['SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED', 'MORE_INFORMATION_REQUESTED']),
  REJECTED: new Set(['SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED']), // via appeal reversal or resubmission
  ACCEPTED: new Set(['ACCEPTED', 'UNDER_REVIEW', 'REJECTED', 'LIMITED']), // correction/appeal reversal only
  WITHDRAWN: new Set([]),
});

/**
 * Infer default proof dimension from evidence type.
 * Assessment performance and project ownership stay strictly separated.
 */
function inferProofDimension(evidenceType) {
  const t = String(evidenceType || '').toUpperCase();
  if (t === 'PRACTICAL_ASSESSMENT' || t === 'CODING_CHALLENGE') {
    return PROOF_DIMENSIONS.ASSESSMENT_PERFORMANCE;
  }
  if (t === 'REVIEWER_APPROVED' || t === 'CERTIFICATE' || t === 'REFERENCE') {
    return PROOF_DIMENSIONS.REVIEWER_VERIFICATION;
  }
  return PROOF_DIMENSIONS.PROJECT_OWNERSHIP;
}

/**
 * Infer default verification method from evidence type when reviewer accepts.
 */
function inferVerificationMethod(evidenceType) {
  const t = String(evidenceType || '').toUpperCase();
  switch (t) {
    case 'PRACTICAL_ASSESSMENT':
    case 'CODING_CHALLENGE':
      return 'PRACTICAL_ASSESSMENT';
    case 'TECHNICAL_TASK':
      return 'CODE_REVIEW';
    case 'GITHUB_REPO':
      return 'GITHUB_HISTORY_REVIEW';
    case 'LIVE_DEMO':
      return 'PROJECT_DEMO';
    case 'CERTIFICATE':
      return 'CREDENTIAL_CHECK';
    case 'REFERENCE':
      return 'EMPLOYER_REFERENCE';
    case 'PORTFOLIO':
    case 'PROJECT':
    case 'PROJECT_SUBMISSION':
    case 'WORK_SAMPLE':
      return 'PORTFOLIO_REVIEW';
    default:
      return 'MANUAL_REVIEWER';
  }
}

/**
 * Validate whether an evidence review_status transition is allowed.
 */
function canTransitionEvidenceStatus(currentStatus, nextStatus, { viaAppeal = false } = {}) {
  const cur = String(currentStatus || 'SUBMITTED').toUpperCase();
  const next = String(nextStatus || '').toUpperCase();
  if (!EVIDENCE_REVIEW_STATUSES.includes(next)) return false;
  if (cur === 'WITHDRAWN') return false;
  // Changing a finalized ACCEPTED or REJECTED status to another verdict requires an appeal/correction
  if ((cur === 'ACCEPTED' || cur === 'REJECTED') && next !== cur && !viaAppeal) {
    return false;
  }
  const allowed = EVIDENCE_TRANSITIONS[cur];
  return Boolean(allowed && allowed.has(next));
}

function assertValidEvidenceTransition(currentStatus, nextStatus, options = {}) {
  if (!canTransitionEvidenceStatus(currentStatus, nextStatus, options)) {
    const err = new Error(
      `Invalid status transition from "${currentStatus || 'UNKNOWN'}" to "${nextStatus}".` +
      ((currentStatus === 'ACCEPTED' || currentStatus === 'REJECTED') && !options.viaAppeal
        ? ' Use the appeal/correction workflow to revisit a finalized decision.'
        : '')
    );
    err.statusCode = 409;
    err.code = 'INVALID_STATUS_TRANSITION';
    throw err;
  }
}

/**
 * Check whether user has authorization to review/verify evidence.
 */
function isAuthorizedReviewer(user, companyMembership) {
  const userRole = String(user?.role || '').toUpperCase();
  const memberRole = String(companyMembership?.member_role || '').toUpperCase();
  return ALLOWED_REVIEWER_ROLES.has(userRole) || ALLOWED_REVIEWER_ROLES.has(memberRole);
}

function isPlatformVerificationAdmin(user) {
  const role = String(user?.role || '').toUpperCase();
  return role === 'VERIFICATION_ADMIN' || role === 'SUPER_ADMIN' || role === 'GENUAI_ADMIN';
}

/**
 * Reject unsafe and non-HTTPS URL schemes (e.g., http:, javascript:, data:).
 * Only allow https: URLs.
 */
function isSafeHttpUrl(rawUrl) {
  if (!rawUrl) return true;
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Pure mapping from stored canonical statuses to the narrow v1 proof status set:
 *   VERIFIED | PENDING | UNCONFIRMED | CLAIMED | NO_CLAIM
 *
 * Rules:
 * - No claim -> NO_CLAIM
 * - VERIFIED -> VERIFIED
 * - ASSESSED with passed assessment -> VERIFIED; otherwise -> UNCONFIRMED
 * - CLAIMED with evidence in SUBMITTED status -> PENDING
 * - CLAIMED without submitted evidence -> CLAIMED
 * - REJECTED -> UNCONFIRMED
 */
function toV1ProofStatus(claim, evidence = null, assessment = null) {
  if (!claim) {
    return 'NO_CLAIM';
  }

  const status = String(
    claim.verification_status ?? claim.verificationStatus ?? 'CLAIMED'
  ).trim().toUpperCase();

  if (status === VERIFICATION_STATUSES.VERIFIED) {
    return 'VERIFIED';
  }

  if (status === VERIFICATION_STATUSES.ASSESSED) {
    const passed = Boolean(
      assessment === true ||
      assessment?.passed === true ||
      assessment?.status === 'PASSED' ||
      (typeof assessment?.score === 'number' &&
        typeof assessment?.max_score === 'number' &&
        assessment.max_score > 0 &&
        assessment.score / assessment.max_score >= 0.7)
    );
    return passed ? 'VERIFIED' : 'UNCONFIRMED';
  }

  if (status === VERIFICATION_STATUSES.REJECTED) {
    return 'UNCONFIRMED';
  }

  const evList = Array.isArray(evidence) ? evidence : (evidence ? [evidence] : []);
  const hasAccepted = evList.some(
    (e) =>
      String(e?.review_status ?? e?.reviewStatus ?? '').toUpperCase() === 'ACCEPTED' &&
      !NON_VERIFIABLE_EVIDENCE_TYPES.has(String(e?.evidence_type ?? e?.evidenceType ?? '').toUpperCase())
  );
  if (hasAccepted) {
    return 'VERIFIED';
  }

  const hasSubmitted = evList.some(
    (e) => String(e?.review_status ?? e?.reviewStatus ?? '').toUpperCase() === 'SUBMITTED'
  );
  if (hasSubmitted) {
    return 'PENDING';
  }

  return 'CLAIMED';
}

/**
 * Generate non-accusatory automated review signals for human reviewers.
 * These are signals ONLY — never automatic accusations or rejections.
 */
function evaluateEvidenceSignals({
  evidenceType,
  title,
  description,
  externalUrl,
  fileUrl,
  isResubmission = false,
  githubRepoCount = null,
}) {
  const signals = [];
  const t = String(evidenceType || '').toUpperCase();

  if (NON_VERIFIABLE_EVIDENCE_TYPES.has(t)) {
    signals.push({
      code: 'SELF_CLAIM_NOT_PROOF',
      severity: 'INFO',
      message: 'Self-declared claim cannot be accepted as independent verification proof.',
    });
  }

  if (['GITHUB_REPO', 'LIVE_DEMO', 'PORTFOLIO', 'PROJECT_SUBMISSION'].includes(t) && !externalUrl && !fileUrl) {
    signals.push({
      code: 'MISSING_ARTIFACT_LINK',
      severity: 'REVIEW',
      message: 'No external link or uploaded file attached. Reviewer should request supporting artifact.',
    });
  }

  if (t === 'GITHUB_REPO' && externalUrl) {
    try {
      const host = new URL(externalUrl).hostname.toLowerCase();
      if (!host.includes('github.com') && !host.includes('gitlab.com') && !host.includes('bitbucket.org')) {
        signals.push({
          code: 'NON_CODE_HOST_URL',
          severity: 'REVIEW',
          message: 'Repository link does not point to a recognized code hosting domain. Please verify manually.',
        });
      }
    } catch {
      signals.push({
        code: 'INVALID_ARTIFACT_URL',
        severity: 'REVIEW',
        message: 'Artifact URL could not be parsed cleanly.',
      });
    }
  }

  if (!description || String(description).trim().length < 20) {
    signals.push({
      code: 'LIMITED_CONTEXT',
      severity: 'INFO',
      message: 'Short description provided. Reviewer may want to ask for role/contribution details.',
    });
  }

  if (isResubmission) {
    signals.push({
      code: 'RESUBMISSION_AFTER_REJECTION',
      severity: 'INFO',
      message: 'Candidate resubmitted updated evidence following a prior rejection.',
    });
  }

  if (githubRepoCount !== null && githubRepoCount > 0 && githubRepoCount < 2) {
    signals.push({
      code: 'LIMITED_CONTRIBUTION_HISTORY',
      severity: 'INFO',
      message: 'Limited repository history visible — review ownership context directly with candidate.',
    });
  }

  return signals;
}

/**
 * Derive a normalized fingerprint for duplicate evidence detection.
 */
function buildEvidenceDuplicateKey({ skillKey, requirementId, title, externalUrl, fileHash }) {
  const scope = requirementId || skillKey || 'general';
  const normUrl = String(externalUrl || '').trim().toLowerCase().replace(/\/+$/, '');
  const normHash = String(fileHash || '').trim().toLowerCase();
  const normTitle = String(title || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return { scope, normUrl, normHash, normTitle };
}

module.exports = {
  VERIFICATION_STATUSES,
  EVIDENCE_TYPES,
  NON_VERIFIABLE_EVIDENCE_TYPES,
  VERIFICATION_METHODS,
  PROOF_DIMENSIONS,
  EVIDENCE_VISIBILITY,
  EVIDENCE_REVIEW_STATUSES,
  REVIEWER_DECISIONS,
  ALLOWED_REVIEWER_ROLES,
  inferProofDimension,
  inferVerificationMethod,
  canTransitionEvidenceStatus,
  assertValidEvidenceTransition,
  isAuthorizedReviewer,
  isPlatformVerificationAdmin,
  isSafeHttpUrl,
  toV1ProofStatus,
  evaluateEvidenceSignals,
  buildEvidenceDuplicateKey,
};
