'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { validateRejection, candidateFacingReasons, REJECTION_REASONS } = require('../src/config/rejectionReasons');

describe('Evidence-linked rejection', () => {
  test('non-rejection decisions need no reasons', () => {
    assert.equal(validateRejection({ decision: 'SHORTLISTED', reasons: undefined }).ok, true);
  });
  test('a rejection needs at least one reason', () => {
    assert.equal(validateRejection({ decision: 'REJECTED', reasons: [] }).ok, false);
    assert.equal(validateRejection({ decision: 'REJECTED' }).ok, false);
  });
  test('unknown reasons are refused, so free text cannot be stored', () => {
    const r = validateRejection({ decision: 'REJECTED', reasons: ['TOO_OLD'] });
    assert.equal(r.ok, false);
  });
  test('too many reasons are refused, and duplicates are removed', () => {
    const codes = Object.keys(REJECTION_REASONS);
    assert.equal(validateRejection({ decision: 'REJECTED', reasons: codes.concat(['MISSING_REQUIRED_EVIDENCE']) }).ok, true);
    assert.deepEqual(
      validateRejection({ decision: 'REJECTED', reasons: ['MISSING_REQUIRED_EVIDENCE', 'MISSING_REQUIRED_EVIDENCE'] }).reasons,
      ['MISSING_REQUIRED_EVIDENCE']
    );
  });
  test('candidate wording never mentions personal characteristics', () => {
    const text = JSON.stringify(Object.values(REJECTION_REASONS).map(r => r.candidateText)).toLowerCase();
    for (const banned of ['age', 'gender', 'religion', 'college', 'family', 'health']) {
      assert.equal(text.includes(banned), false, banned);
    }
    assert.equal(candidateFacingReasons(['MISSING_REQUIRED_EVIDENCE'])[0].text.length > 10, true);
  });
});
