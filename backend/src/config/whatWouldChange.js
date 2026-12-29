'use strict';

/**
 * "What would change this" (pure). For one role, works out how much coverage each missing
 * skill would add if the candidate proved it. Coverage = matched required skills / required.
 */

function requiredKeys(requirements) {
  const keys = new Set();
  for (const r of requirements || []) {
    const imp = String(r.importance ?? 'REQUIRED').toUpperCase();
    if (imp.includes('PREFERRED') || imp.includes('GOOD') || imp.includes('OPTIONAL')) continue;
    if (!r.skill_key || String(r.mapping_status || '').toLowerCase() === 'non_skill') continue;
    keys.add(r.skill_key);
  }
  return [...keys];
}

/**
 * @returns {{ title, currentPct, suggestions: Array<{skill, newPct, gainPct, message}> }}
 */
function whatWouldChange(role, confirmedKeys) {
  const required = requiredKeys(role.requirements);
  const have = new Set(confirmedKeys || []);
  const matched = required.filter((k) => have.has(k));
  const missing = required.filter((k) => !have.has(k));
  const pct = (n) => (required.length ? Math.round((n / required.length) * 100) : 0);
  const currentPct = pct(matched.length);
  const newPct = pct(matched.length + 1);
  const gainPct = newPct - currentPct;
  const suggestions = missing.map((skill) => ({
    skill,
    newPct,
    gainPct,
    message: `Proving ${skill} moves ${role.title} from ${currentPct}% to ${newPct}%.`,
  }));
  return { title: role.title, currentPct, suggestions };
}

module.exports = { whatWouldChange, requiredKeys };
