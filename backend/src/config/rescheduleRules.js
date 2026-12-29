'use strict';

/**
 * Pure rules for rescheduling an interview. Kept separate from the route so they can be tested.
 * A reschedule must be a real future time, no more than 90 days ahead, and the interview must
 * still be scheduled (completed, cancelled, or no-show interviews cannot move).
 */

const MAX_DAYS_AHEAD = 90;
const MIN_DURATION = 15;
const MAX_DURATION = 240;

function validateReschedule({ scheduledAt, durationMins, currentStatus, now = new Date() }) {
  const errors = [];
  const when = new Date(scheduledAt);
  if (!scheduledAt || Number.isNaN(when.getTime())) {
    errors.push('scheduledAt must be a valid date and time');
  } else {
    if (when.getTime() <= now.getTime()) errors.push('The new time must be in the future');
    const maxMs = MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000;
    if (when.getTime() - now.getTime() > maxMs) errors.push(`The new time must be within ${MAX_DAYS_AHEAD} days`);
  }
  if (durationMins !== undefined && durationMins !== null) {
    const d = Number(durationMins);
    if (!Number.isInteger(d) || d < MIN_DURATION || d > MAX_DURATION) {
      errors.push(`durationMins must be a whole number from ${MIN_DURATION} to ${MAX_DURATION}`);
    }
  }
  if (currentStatus && currentStatus !== 'Scheduled') {
    errors.push(`Only scheduled interviews can be rescheduled (this one is ${currentStatus})`);
  }
  return { ok: errors.length === 0, errors, scheduledAt: errors.length ? null : when.toISOString() };
}

module.exports = { validateReschedule, MAX_DAYS_AHEAD, MIN_DURATION, MAX_DURATION };
