'use strict';

/**
 * Requirement calibration (pure). For each Required requirement of a role, counts how many
 * interested candidates are missing a skill that maps to it, and suggests a change when a
 * requirement blocks most of the pool. Decisions stay with the company.
 */

function calibrate({ requirements, candidateIds, candidateSkillKeys }) {
  const total = candidateIds.length;
  return requirements
    .filter(r => r.req_type === 'Required' && r.skill_key)
    .map(r => {
      const missing = candidateIds.filter(id => !(candidateSkillKeys.get(id) || new Set()).has(r.skill_key)).length;
      const missingPct = total === 0 ? 0 : Math.round((missing / total) * 100);
      let suggestion = null;
      if (total > 0 && missingPct >= 80) suggestion = 'Very few candidates have this. Consider making it Preferred.';
      else if (total > 0 && missingPct >= 50) suggestion = 'Half or more candidates lack this. Confirm it is truly required.';
      return {
        requirementId: r.id,
        name: r.name,
        skillKey: r.skill_key,
        candidatesMissing: missing,
        candidatesTotal: total,
        missingPct,
        suggestion,
      };
    })
    .sort((a, b) => b.missingPct - a.missingPct);
}

module.exports = { calibrate };
