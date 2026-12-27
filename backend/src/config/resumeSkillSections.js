'use strict';

/**
 * Pure resume helper (no I/O): reads skills listed under a "Skills" heading,
 * including bullet lists on the lines below it. Works for any profession,
 * not only tech, because it reads the candidate's own words.
 */

const SKILL_HEADING = /^(technical\s+|core\s+|key\s+|professional\s+)?(skills?|competencies|core competencies|skills?\s*(&|and)\s*(tools|technologies|expertise))\s*:?$/i;
const SECTION_HEADING = /^(experience|work history|employment|professional experience|education|projects|certifications?|languages|summary|profile|objective|awards|interests|references|achievements)\b/i;
const MIN_LEN = 2;
const MAX_LEN = 45;

/**
 * @param {string[]} lines  trimmed, non-empty resume lines in order
 * @returns {string[]}      skill items as written in the resume (deduplicated case-insensitively)
 */
function extractSkillSectionItems(lines) {
  const seen = new Map();
  let inSkills = false;

  for (const raw of lines || []) {
    const line = String(raw || '').trim();
    if (!line) continue;

    if (SKILL_HEADING.test(line)) {
      inSkills = true;
      continue;
    }

    if (inSkills) {
      if (line.length < 40 && SECTION_HEADING.test(line)) {
        inSkills = false;
        continue;
      }
      const body = line.replace(/^[-•*·▪●►]+\s*/, '');
      for (const token of body.split(/[,|•;·]+/)) {
        const clean = token.trim();
        if (clean.length >= MIN_LEN && clean.length <= MAX_LEN) {
          const key = clean.toLowerCase();
          if (!seen.has(key)) seen.set(key, clean);
        }
      }
    }
  }

  return Array.from(seen.values());
}

module.exports = { extractSkillSectionItems };
