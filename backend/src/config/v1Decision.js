'use strict';

/**
 * Decision mapping and validation for v1 HR decisions.
 *
 * Stored value in targets.recruiter_decision remains 'ON_HOLD'
 * (preserving singleDecisionSource.test.js and decisionFlow.js).
 * API/UI boundary exposes 'HOLD' and candidate tracker exposes 'On Hold'.
 */
const V1_DECISIONS = Object.freeze(['SHORTLISTED', 'REJECTED', 'HOLD']);
const MIN_DECISION_REASON_LENGTH = 5;

function toStoredDecision(rawDecision) {
  const d = String(rawDecision || '').trim().toUpperCase().replace(/\s+/g, '_');
  if (d === 'HOLD' || d === 'ON_HOLD') return 'ON_HOLD';
  if (d === 'SHORTLISTED' || d === 'SHORTLIST') return 'SHORTLISTED';
  if (d === 'REJECTED' || d === 'REJECT') return 'REJECTED';
  if (d === 'JOINED') return 'HIRED';
  return d;
}

function toPublicDecision(storedDecision) {
  const d = String(storedDecision || '').trim().toUpperCase();
  if (d === 'ON_HOLD' || d === 'HOLD') return 'HOLD';
  if (d === 'SHORTLISTED') return 'SHORTLISTED';
  if (d === 'REJECTED') return 'REJECTED';
  if (!d || d === 'TARGETED' || d === 'PREPARING' || d === 'PENDING_REVIEW') return 'APPLIED';
  return d;
}

function toCandidateTrackerLabel(storedDecision) {
  const pub = toPublicDecision(storedDecision);
  switch (pub) {
    case 'SHORTLISTED':
      return 'Shortlisted';
    case 'REJECTED':
      return 'Rejected';
    case 'HOLD':
      return 'On Hold';
    default:
      return 'Applied';
  }
}

function validateV1Decision({ decision, reason, notes } = {}) {
  const publicInput = toPublicDecision(decision);
  if (!V1_DECISIONS.includes(publicInput)) {
    return {
      ok: false,
      error: `Invalid decision. Allowed: ${V1_DECISIONS.join(', ')}`,
      code: 'INVALID_DECISION',
    };
  }

  const rawReason = reason !== undefined && reason !== null ? reason : notes;
  const trimmedReason = String(rawReason || '').trim();
  if (trimmedReason.length < MIN_DECISION_REASON_LENGTH) {
    return {
      ok: false,
      error: `Decision reason is required and must be at least ${MIN_DECISION_REASON_LENGTH} characters.`,
      code: 'REASON_REQUIRED',
    };
  }

  return {
    ok: true,
    publicDecision: publicInput,
    storedDecision: toStoredDecision(publicInput),
    reason: trimmedReason,
  };
}

module.exports = {
  V1_DECISIONS,
  MIN_DECISION_REASON_LENGTH,
  toStoredDecision,
  toPublicDecision,
  toCandidateTrackerLabel,
  validateV1Decision,
};
