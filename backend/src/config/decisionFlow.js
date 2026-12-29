'use strict';

/**
 * Hiring decision flow (pure). One place defines which decision may follow which.
 * Used by the server (to refuse invalid moves) and by the company screen (to show
 * only the next valid actions).
 */

const NEXT = Object.freeze({
  PENDING_REVIEW: ['SHORTLISTED', 'REQUEST_MORE_EVIDENCE', 'ON_HOLD', 'REJECTED'],
  REQUEST_MORE_EVIDENCE: ['SHORTLISTED', 'ON_HOLD', 'REJECTED'],
  ON_HOLD: ['SHORTLISTED', 'REJECTED'],
  SHORTLISTED: ['INTERVIEW_SCHEDULED', 'ON_HOLD', 'REJECTED'],
  INTERVIEW_SCHEDULED: ['INTERVIEWED', 'REJECTED'],
  INTERVIEWED: ['OFFERED', 'REJECTED'],
  OFFERED: ['HIRED', 'REJECTED'],
  HIRED: [],
  REJECTED: [],
});

/** Maps stored values (including older ones such as TARGETED) to a flow state. */
function normalizeState(value) {
  const v = String(value || '').toUpperCase();
  if (NEXT[v] !== undefined) return v;
  if (v === 'JOINED') return 'HIRED';
  return 'PENDING_REVIEW';
}

function allowedNext(current) {
  return NEXT[normalizeState(current)] || [];
}

function canMove(current, next) {
  return allowedNext(current).includes(String(next || '').toUpperCase());
}

module.exports = { NEXT, normalizeState, allowedNext, canMove };
