'use strict';

/**
 * Structured interview scorecard (pure). Each criterion is scored 1 to 5 against written
 * anchors, weighted, and turned into a 0 to 100 overall. A human gives the recommendation;
 * the score never decides on its own.
 */

const CRITERIA = Object.freeze([
  { key: 'technical', label: 'Technical depth', weight: 40, anchors: { 1: 'Cannot explain the core idea', 3: 'Explains the core idea with gaps', 5: 'Explains trade-offs and edge cases clearly' } },
  { key: 'problem_solving', label: 'Problem solving', weight: 25, anchors: { 1: 'No structured approach', 3: 'Reaches a workable approach with help', 5: 'Structures the problem and tests the solution' } },
  { key: 'communication', label: 'Communication', weight: 20, anchors: { 1: 'Hard to follow', 3: 'Clear for the most part', 5: 'Clear, concise, and adapts to the listener' } },
  { key: 'evidence', label: 'Evidence quality', weight: 15, anchors: { 1: 'Cannot connect work to submitted evidence', 3: 'Explains most submitted evidence', 5: 'Walks through their own evidence in depth' } },
]);

const RECOMMENDATIONS = Object.freeze(['STRONG_YES', 'YES', 'NO', 'STRONG_NO']);

function validateScorecard(input) {
  const errors = [];
  const scores = {};
  for (const c of CRITERIA) {
    const raw = input?.scores?.[c.key];
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 5) errors.push(`${c.key} must be a whole number from 1 to 5`);
    else scores[c.key] = n;
  }
  if (!RECOMMENDATIONS.includes(input?.recommendation)) errors.push(`recommendation must be one of ${RECOMMENDATIONS.join(', ')}`);
  const notes = String(input?.notes || '').slice(0, 2000);
  return { ok: errors.length === 0, errors, value: { scores, recommendation: input?.recommendation, notes } };
}

function computeOverall(scores) {
  const total = CRITERIA.reduce((sum, c) => sum + ((scores[c.key] || 0) / 5) * c.weight, 0);
  return Math.round(total);
}

module.exports = { CRITERIA, RECOMMENDATIONS, validateScorecard, computeOverall };
