'use strict';

/**
 * Role recommendation (pure, no I/O).
 *
 * Ranks roles by how many of their REQUIRED skills the candidate already has.
 * Only skills the candidate has actually confirmed count; plain claims are
 * weighted lower than assessed or verified proof. Non-skill and unmapped
 * requirements are ignored so they cannot inflate or deflate a score.
 */

const PROOF_WEIGHT = Object.freeze({
  verified: 1.0,
  assessed: 0.75,
  claimed: 0.4,
});

/** Anything not explicitly preferred/optional counts as required (matches the proof engine). */
function isRequired(requirement) {
  const imp = String(requirement.importance ?? requirement.requirement_type ?? 'REQUIRED')
    .trim()
    .toUpperCase();
  return !(imp.includes('PREFERRED') || imp.includes('GOOD') || imp.includes('OPTIONAL'));
}

/**
 * @param {Map<string, string>|Object<string,string>} candidateProof  skillKey -> 'verified'|'assessed'|'claimed'
 * @param {Array<{ id: string, title: string, company_name?: string, requirements: Array<{ skill_key?: string|null, importance?: string, mapping_status?: string }> }>} roles
 * @param {{ limit?: number }} [options]
 * @returns {Array<{ roleId, title, companyName, score, matchedCount, requiredCount, matchedSkills, missingSkills }>}
 */
function recommendRoles(candidateProof, roles, { limit = 3 } = {}) {
  const proof = candidateProof instanceof Map
    ? candidateProof
    : new Map(Object.entries(candidateProof || {}));

  const ranked = [];

  for (const role of roles || []) {
    const requiredRaw = (role.requirements || []).filter((r) => {
      const key = r.skill_key;
      if (!key) return false;
      if (String(r.mapping_status || '').toLowerCase() === 'non_skill') return false;
      return isRequired(r);
    });

    // One entry per skill: a role that lists the same skill twice must not count or list it twice.
    const required = Array.from(new Map(requiredRaw.map((r) => [r.skill_key, r])).values());
    if (required.length === 0) continue;

    const matchedSkills = [];
    const missingSkills = [];
    let earned = 0;

    for (const req of required) {
      const level = proof.get(req.skill_key);
      const weight = PROOF_WEIGHT[level] || 0;
      if (weight > 0) {
        earned += weight;
        matchedSkills.push({ skillKey: req.skill_key, level });
      } else {
        missingSkills.push({ skillKey: req.skill_key });
      }
    }

    // Skip roles where the candidate has nothing relevant, so recommendations stay meaningful.
    if (matchedSkills.length === 0) continue;

    ranked.push({
      roleId: role.id,
      title: role.title,
      companyName: role.company_name || null,
      // coverage is the number everyone sees (matched ÷ required), the same figure job alerts use.
      coverage: Math.round((matchedSkills.length / required.length) * 100),
      // score is proof-weighted and only decides the order of roles.
      score: Math.round((earned / required.length) * 100),
      matchedCount: matchedSkills.length,
      requiredCount: required.length,
      matchedSkills,
      missingSkills,
    });
  }

  ranked.sort((a, b) => b.score - a.score || b.matchedCount - a.matchedCount || a.title.localeCompare(b.title));
  return ranked.slice(0, Math.max(0, limit));
}

module.exports = { recommendRoles, PROOF_WEIGHT };
