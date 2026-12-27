'use strict';

/**
 * Career-target quota policy (pure, no I/O).
 *
 * Free plan:  at most 1 ACTIVE target at a time.
 * Paid plan:  at most 3 targets CREATED within any rolling 90-day window.
 *
 * Inputs are plain numbers so the rule is unit-testable and enforced the same
 * way wherever it is called.
 */

const PLAN_LIMITS = Object.freeze({
  free: { maxActive: 1, maxCreatedInWindow: null, windowDays: null },
  pro: { maxActive: null, maxCreatedInWindow: 3, windowDays: 90 },
});

const ACTIVE_STATUSES = Object.freeze(['TARGETED', 'ACTIVE', 'IN_PROGRESS']);

function normalizePlan(plan) {
  const key = String(plan || 'free').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(PLAN_LIMITS, key) ? key : 'free';
}

/**
 * @param {object} input
 * @param {string} input.plan               'free' | 'pro' (unknown values fall back to free)
 * @param {number} input.activeTargets      targets currently in an active status
 * @param {number} input.createdInWindow    targets created within the plan's window
 * @returns {{ allowed: boolean, code: string|null, message: string|null, plan: string }}
 */
function evaluateTargetQuota({ plan, activeTargets = 0, createdInWindow = 0 } = {}) {
  const key = normalizePlan(plan);
  const limits = PLAN_LIMITS[key];

  if (limits.maxActive !== null && activeTargets >= limits.maxActive) {
    return {
      allowed: false,
      code: 'TARGET_LIMIT_REACHED',
      plan: key,
      message: `Your ${key} plan allows ${limits.maxActive} active career target. Withdraw or complete your current target, or upgrade to add another.`,
    };
  }

  if (limits.maxCreatedInWindow !== null && createdInWindow >= limits.maxCreatedInWindow) {
    return {
      allowed: false,
      code: 'TARGET_LIMIT_REACHED',
      plan: key,
      message: `Your ${key} plan allows ${limits.maxCreatedInWindow} new career targets every ${limits.windowDays} days. Try again later.`,
    };
  }

  return { allowed: true, code: null, message: null, plan: key };
}

module.exports = { evaluateTargetQuota, normalizePlan, PLAN_LIMITS, ACTIVE_STATUSES };
