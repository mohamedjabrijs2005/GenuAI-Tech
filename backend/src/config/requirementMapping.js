const MAPPING_STATES = Object.freeze({
  MAPPED: 'mapped',
  NON_SKILL: 'non_skill',
  NEEDS_MAPPING: 'needs_mapping',
});

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Determine the canonical three-state mapping status for a requirement:
 * - 'mapped': has a canonical skill_key (and not explicitly marked non_skill)
 * - 'non_skill': explicitly marked non_skill with a documented reason
 * - 'needs_mapping': neither mapped nor documented non_skill (never a candidate gap)
 */
function classifyRequirementMapping(req = {}) {
  const status = String(req.mapping_status ?? req.mappingStatus ?? '').trim().toLowerCase();
  const skillKey = req.skill_key ?? req.skillKey ?? null;
  const nonSkillReason = req.non_skill_reason ?? req.nonSkillReason ?? null;

  if (status === MAPPING_STATES.NON_SKILL && hasText(nonSkillReason)) {
    return MAPPING_STATES.NON_SKILL;
  }
  if (hasText(skillKey)) {
    return MAPPING_STATES.MAPPED;
  }
  return MAPPING_STATES.NEEDS_MAPPING;
}

function isMustHaveRequirement(req = {}) {
  const imp = String(req.importance ?? req.req_type ?? req.reqType ?? 'REQUIRED').trim().toUpperCase();
  if (imp.includes('PREFERRED') || imp.includes('GOOD') || imp.includes('OPTIONAL')) {
    return false;
  }
  return true;
}

/**
 * Return must-have requirements that block locking a NEW checklist version.
 * A requirement blocks lock if it has neither a skill_key nor a documented non-skill reason.
 */
function getLockBlockingRequirements(requirements = []) {
  return requirements
    .filter((req) => isMustHaveRequirement(req))
    .filter((req) => {
      const state = classifyRequirementMapping(req);
      return state === MAPPING_STATES.NEEDS_MAPPING;
    })
    .map((req) => ({
      id: req.id || null,
      name: req.name || 'Unnamed requirement',
      importance: req.importance || req.req_type || 'REQUIRED',
      mappingStatus: MAPPING_STATES.NEEDS_MAPPING,
    }));
}

/**
 * Check whether an existing locked checklist predates the mapping guard
 * and should display the "needs new version" banner.
 */
function checklistNeedsNewVersion(checklist, requirements = []) {
  if (!checklist || checklist.status !== 'locked') return false;
  const guardVersion = Number(checklist.lock_guard_version || 0);
  if (guardVersion >= 2) return false;
  return getLockBlockingRequirements(requirements).length > 0 || guardVersion === 0;
}

module.exports = {
  MAPPING_STATES,
  classifyRequirementMapping,
  isMustHaveRequirement,
  getLockBlockingRequirements,
  checklistNeedsNewVersion,
};
