'use strict';

/**
 * Claim-vs-proof ledger (pure). Turns a candidate's skill claims into one honest row
 * per skill: what level of proof exists, and the single next step that would raise it.
 */

const LEVELS = Object.freeze(['verified', 'assessed', 'claimed', 'unconfirmed']);

function levelOf(row) {
  if (!row.confirmed_by_candidate) return 'unconfirmed';
  const status = String(row.verification_status || '').toUpperCase();
  if (status === 'VERIFIED') return 'verified';
  if (status === 'ASSESSED') return 'assessed';
  return 'claimed';
}

const NEXT_STEP = {
  verified: null,
  assessed: 'Submit evidence to move this skill to verified.',
  claimed: 'Take the assessment for this skill to move it to assessed.',
  unconfirmed: 'Confirm this skill if you have it, so it counts toward matches.',
};

const RANK = { verified: 3, assessed: 2, claimed: 1, unconfirmed: 0 };

/**
 * Groups claims for the same skill (one row per skill, however many resume sections
 * or uploads mentioned it) and keeps the strongest proof level.
 * @param {Array<{skill_name:string, verification_status:string, confirmed_by_candidate:boolean, key?:string|null}>} rows
 */
function buildLedger(rows) {
  const groups = new Map();
  for (const r of rows || []) {
    if (String(r.verification_status || '').toUpperCase().includes('REJECTED')) continue;
    const name = String(r.skill_name || '').trim();
    if (!name) continue;
    const key = r.key || name.toLowerCase();
    const level = levelOf(r);
    const g = groups.get(key);
    if (!g) {
      groups.set(key, { skill: name, level, count: 1 });
    } else {
      g.count += 1;
      if (RANK[level] > RANK[g.level]) g.level = level;
    }
  }
  const items = [...groups.values()]
    .map((g) => ({ skill: g.skill, level: g.level, count: g.count, nextStep: NEXT_STEP[g.level] }))
    .sort((a, b) => RANK[b.level] - RANK[a.level] || a.skill.localeCompare(b.skill));
  const summary = Object.fromEntries(LEVELS.map((l) => [l, items.filter((i) => i.level === l).length]));
  const processed = items.reduce((n, i) => n + i.count, 0);
  return { items, summary, duplicatesMerged: processed - items.length };
}

module.exports = { buildLedger, levelOf, LEVELS };
