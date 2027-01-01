'use strict';

const { normalizeSkill } = require('../config/skillNormalize');

const MAX_MUST_HAVES = 3;

function isMustHaveType(req = {}) {
  const raw = String(req.req_type ?? req.reqType ?? req.type ?? req.importance ?? 'REQUIRED')
    .trim()
    .toUpperCase()
    .replace(/[-\s]+/g, '_');
  if (raw.includes('PREFERRED') || raw.includes('GOOD') || raw.includes('OPTIONAL') || raw.includes('NICE')) {
    return false;
  }
  return true;
}

function canonicalSkillName(req = {}, aliasMap) {
  const raw = req.skill_key ?? req.skillKey ?? req.name ?? req.title ?? '';
  return normalizeSkill(raw, aliasMap);
}

/**
 * Validate a proposed set of requirements for a vacancy:
 * - At most 3 must-have requirements (nice-to-haves do not count toward the cap).
 * - No duplicate normalized skill names within the vacancy.
 */
function validateVacancyRequirements(existingReqs = [], incomingReqs = [], { aliasMap } = {}) {
  const seen = new Set();
  let mustHaveCount = 0;

  for (const r of existingReqs) {
    const key = canonicalSkillName(r, aliasMap);
    if (key) seen.add(key);
    if (isMustHaveType(r)) mustHaveCount += 1;
  }

  const normalizedIncoming = [];
  for (const r of incomingReqs) {
    const rawName = String(r.name ?? r.title ?? '').trim();
    if (!rawName) {
      return { ok: false, statusCode: 400, code: 'INVALID_REQUIREMENT', error: 'Requirement name is required.' };
    }
    const normKey = canonicalSkillName({ ...r, name: rawName }, aliasMap);
    if (!normKey) {
      return { ok: false, statusCode: 400, code: 'INVALID_REQUIREMENT', error: 'Requirement name is required.' };
    }
    if (seen.has(normKey)) {
      return {
        ok: false,
        statusCode: 400,
        code: 'DUPLICATE_REQUIREMENT',
        error: `Duplicate skill requirement "${rawName}" (normalized: "${normKey}").`,
      };
    }
    seen.add(normKey);

    const mustHave = isMustHaveType(r);
    if (mustHave) {
      mustHaveCount += 1;
      if (mustHaveCount > MAX_MUST_HAVES) {
        return {
          ok: false,
          statusCode: 400,
          code: 'MAX_MUST_HAVES_EXCEEDED',
          error: `A vacancy can have at most ${MAX_MUST_HAVES} must-have skills.`,
        };
      }
    }

    normalizedIncoming.push({
      ...r,
      name: rawName,
      normalizedSkillKey: normKey,
      isMustHave: mustHave,
    });
  }

  return { ok: true, mustHaveCount, normalized: normalizedIncoming };
}

module.exports = {
  MAX_MUST_HAVES,
  isMustHaveType,
  canonicalSkillName,
  validateVacancyRequirements,
};
