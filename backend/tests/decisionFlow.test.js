'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { canMove, allowedNext, normalizeState } = require('../src/config/decisionFlow');

describe('Hiring decision flow', () => {
  test('a candidate cannot be hired without an offer first', () => {
    assert.equal(canMove('SHORTLISTED', 'HIRED'), false);
    assert.equal(canMove('OFFERED', 'HIRED'), true);
  });
  test('interview steps follow in order', () => {
    assert.equal(canMove('SHORTLISTED', 'INTERVIEW_SCHEDULED'), true);
    assert.equal(canMove('INTERVIEW_SCHEDULED', 'INTERVIEWED'), true);
    assert.equal(canMove('INTERVIEW_SCHEDULED', 'OFFERED'), false);
  });
  test('hired and rejected are final', () => {
    assert.deepEqual(allowedNext('HIRED'), []);
    assert.deepEqual(allowedNext('REJECTED'), []);
  });
  test('older stored values map to a flow state', () => {
    assert.equal(normalizeState('TARGETED'), 'PENDING_REVIEW');
    assert.equal(normalizeState('joined'), 'HIRED');
    assert.equal(normalizeState(null), 'PENDING_REVIEW');
  });
});
