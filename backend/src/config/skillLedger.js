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

function buildLedger(rows) {
  const items = (rows || [])
    .filter((r) => !String(r.verification_status || '').toUpperCase().includes('REJECTED'))
    .map((r) => {
      const level = levelOf(r);
      return { skill: r.skill_name, level, nextStep: NEXT_STEP[level] };
    })
    .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.skill.localeCompare(b.skill));
  const summary = Object.fromEntries(LEVELS.map((l) => [l, items.filter((i) => i.level === l).length]));
  return { items, summary };
}

module.exports = { buildLedger, levelOf, LEVELS };
