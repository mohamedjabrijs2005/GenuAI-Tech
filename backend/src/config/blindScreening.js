'use strict';

/**
 * Blind screening (pure, no I/O).
 *
 * A candidate's identity is hidden from company users until the candidate's target
 * reaches a shortlist-or-later decision. The rule is applied on the server, so the
 * browser never receives hidden fields. The anonymous label is derived from the
 * candidate id with a server secret, so it is stable for a candidate but cannot be
 * reversed into a name.
 */

const crypto = require('crypto');

// Decisions that mean "the company has chosen to see this candidate's identity".
const REVEAL_DECISIONS = Object.freeze([
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
  'INTERVIEWED',
  'OFFERED',
  'HIRED',
]);

// Fields that identify a candidate. Hidden until revealed.
const IDENTITY_FIELDS = Object.freeze([
  'first_name', 'last_name', 'email', 'phone', 'location',
  'github_url', 'portfolio_url', 'linkedin_url', 'resume_url',
  'candidate_first', 'candidate_last', 'candidate_email',
]);

function isRevealed(decision) {
  return REVEAL_DECISIONS.includes(String(decision || '').toUpperCase());
}

function candidateLabel(candidateId) {
  const secret = process.env.JWT_SECRET || 'blind-screening';
  const digest = crypto.createHmac('sha256', secret).update(String(candidateId || '')).digest('hex');
  return `Candidate ${digest.slice(0, 6).toUpperCase()}`;
}

/**
 * Returns a copy of the row. When not revealed, identity fields become empty strings
 * (never null, so the UI cannot show "null null").
 */
function redactRow(row, { revealed = false, idField = 'candidate_id' } = {}) {
  const out = {
    ...row,
    candidate_label: candidateLabel(row[idField]),
    identity_revealed: Boolean(revealed),
  };
  if (!revealed) {
    for (const field of IDENTITY_FIELDS) {
      if (field in out) out[field] = '';
    }
  }
  return out;
}

// SQL list for the reveal rule, for use inside queries: rt.recruiter_decision IN (...)
const REVEAL_DECISIONS_SQL = REVEAL_DECISIONS.map((d) => `'${d}'`).join(', ');

module.exports = {
  REVEAL_DECISIONS,
  REVEAL_DECISIONS_SQL,
  IDENTITY_FIELDS,
  isRevealed,
  candidateLabel,
  redactRow,
};
