'use strict';

/**
 * Fixed rejection reasons. Each one points at evidence or the role's requirements, never at a
 * personal trait. Candidates see the wording below; companies choose from the same list.
 */

const REJECTION_REASONS = Object.freeze({
  MISSING_REQUIRED_EVIDENCE: {
    label: 'No verified or assessed evidence for a required skill',
    candidateText: 'Evidence for at least one required skill was not verified or assessed.',
    fixable: true,
  },
  BELOW_COVERAGE_THRESHOLD: {
    label: 'Coverage of required skills is below this role\'s threshold',
    candidateText: 'Your proven skills cover less of this role\'s required skills than the threshold.',
    fixable: true,
  },
  ASSESSMENT_NOT_PASSED: {
    label: 'Role assessment not passed',
    candidateText: 'The role assessment was not passed. You can retake it after the waiting period.',
    fixable: true,
  },
  EVIDENCE_NOT_SUBMITTED: {
    label: 'Evidence for required skills not submitted',
    candidateText: 'Evidence for required skills was not submitted before the review.',
    fixable: true,
  },
});

const MAX_REASONS = 4;

function validateRejection({ decision, reasons }) {
  if (decision !== 'REJECTED') return { ok: true, reasons: null };
  if (!Array.isArray(reasons) || reasons.length === 0) {
    return { ok: false, error: 'Choose at least one rejection reason.' };
  }
  const unique = [...new Set(reasons)];
  if (unique.length > MAX_REASONS) return { ok: false, error: `Choose no more than ${MAX_REASONS} reasons.` };
  const unknown = unique.filter(r => !REJECTION_REASONS[r]);
  if (unknown.length) return { ok: false, error: `Unknown rejection reason: ${unknown.join(', ')}` };
  return { ok: true, reasons: unique };
}

function candidateFacingReasons(codes) {
  return (codes || []).map(code => ({ code, text: REJECTION_REASONS[code]?.candidateText || 'Not met.' }));
}

module.exports = { REJECTION_REASONS, validateRejection, candidateFacingReasons };
