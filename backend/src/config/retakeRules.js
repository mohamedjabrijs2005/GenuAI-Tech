'use strict';

/**
 * Rules for a candidate asking to be reconsidered after a rejection (pure).
 * - Only after a waiting period (14 days from the rejection).
 * - Only with new evidence added after the rejection.
 * - At most 3 reconsiderations per role.
 */

const WAIT_DAYS = 14;
const MAX_RETAKES = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

function canRequestReconsideration({ rejectedAt, newEvidenceCount, retakeCount = 0, now = new Date() }) {
  if (!rejectedAt) return { ok: false, error: 'This role is not rejected.' };
  if (retakeCount >= MAX_RETAKES) return { ok: false, error: `You can request reconsideration at most ${MAX_RETAKES} times for this role.` };
  const waitedMs = now.getTime() - new Date(rejectedAt).getTime();
  if (waitedMs < WAIT_DAYS * DAY_MS) {
    const left = Math.ceil((WAIT_DAYS * DAY_MS - waitedMs) / DAY_MS);
    return { ok: false, error: `You can request reconsideration in ${left} more day(s).` };
  }
  if (!newEvidenceCount || newEvidenceCount < 1) {
    return { ok: false, error: 'Add new evidence for this role before requesting reconsideration.' };
  }
  return { ok: true };
}

module.exports = { canRequestReconsideration, WAIT_DAYS, MAX_RETAKES };
