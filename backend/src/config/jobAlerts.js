'use strict';

/**
 * Job alerts (pure, no I/O).
 *
 * A candidate is alerted about a published vacancy when they confirmed at least
 * ALERT_THRESHOLD of the vacancy's required skills. Only confirmed, non-withdrawn
 * skills count, and unmapped or preferred-only requirements are ignored, the
 * same rules the role recommender uses.
 */

const ALERT_THRESHOLD = 0.5;
const DIGEST_FREQUENCIES = Object.freeze(['daily', 'off']);

function requiredSkillKeys(requirements) {
  const keys = new Set();
  for (const r of requirements || []) {
    const imp = String(r.importance ?? 'REQUIRED').toUpperCase();
    if (imp.includes('PREFERRED') || imp.includes('GOOD') || imp.includes('OPTIONAL')) continue;
    if (!r.skill_key) continue;
    if (String(r.mapping_status || '').toLowerCase() === 'non_skill') continue;
    keys.add(r.skill_key);
  }
  return [...keys];
}

/**
 * @param {Iterable<string>} confirmedSkillKeys  the candidate's confirmed skill keys
 * @param {Array<object>} requirements           the vacancy's requirements
 * @returns {{ matches: boolean, score: number, matched: string[], missing: string[] }}
 */
function evaluateAlert(confirmedSkillKeys, requirements) {
  const confirmed = new Set(confirmedSkillKeys || []);
  const required = requiredSkillKeys(requirements);
  if (required.length === 0) return { matches: false, score: 0, matched: [], missing: [] };

  const matched = required.filter((k) => confirmed.has(k));
  const missing = required.filter((k) => !confirmed.has(k));
  const score = matched.length / required.length;
  return { matches: score >= ALERT_THRESHOLD, score: Math.round(score * 100), matched, missing };
}

module.exports = { ALERT_THRESHOLD, DIGEST_FREQUENCIES, evaluateAlert, requiredSkillKeys };
