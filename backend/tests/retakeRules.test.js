'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { canRequestReconsideration } = require('../src/config/retakeRules');

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2027-02-01T00:00:00Z');
const rejectedLongAgo = new Date(now.getTime() - 20 * DAY).toISOString();
const rejectedYesterday = new Date(now.getTime() - 1 * DAY).toISOString();

describe('Rejection reconsideration rules', () => {
  test('allowed after the waiting period with new evidence', () => {
    assert.equal(canRequestReconsideration({ rejectedAt: rejectedLongAgo, newEvidenceCount: 1, now }).ok, true);
  });
  test('refused during the waiting period', () => {
    assert.equal(canRequestReconsideration({ rejectedAt: rejectedYesterday, newEvidenceCount: 3, now }).ok, false);
  });
  test('refused without new evidence', () => {
    assert.equal(canRequestReconsideration({ rejectedAt: rejectedLongAgo, newEvidenceCount: 0, now }).ok, false);
  });
  test('refused after the maximum number of reconsiderations', () => {
    assert.equal(canRequestReconsideration({ rejectedAt: rejectedLongAgo, newEvidenceCount: 2, retakeCount: 3, now }).ok, false);
  });
  test('refused when the role is not rejected', () => {
    assert.equal(canRequestReconsideration({ rejectedAt: null, newEvidenceCount: 2, now }).ok, false);
  });
});
