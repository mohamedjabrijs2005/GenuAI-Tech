'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { buildLedger, levelOf } = require('../src/config/skillLedger');

describe('Claim-vs-proof ledger', () => {
  test('an unconfirmed skill is never counted as proof', () => {
    assert.equal(levelOf({ verification_status: 'VERIFIED', confirmed_by_candidate: false }), 'unconfirmed');
  });
  test('levels follow the verification status once confirmed', () => {
    assert.equal(levelOf({ verification_status: 'VERIFIED', confirmed_by_candidate: true }), 'verified');
    assert.equal(levelOf({ verification_status: 'ASSESSED', confirmed_by_candidate: true }), 'assessed');
    assert.equal(levelOf({ verification_status: 'CLAIMED', confirmed_by_candidate: true }), 'claimed');
  });
  test('verified skills need no next step, others get one', () => {
    const { items } = buildLedger([
      { skill_name: 'Node.js', verification_status: 'VERIFIED', confirmed_by_candidate: true },
      { skill_name: 'SQL', verification_status: 'CLAIMED', confirmed_by_candidate: true },
    ]);
    assert.equal(items.find((i) => i.skill === 'Node.js').nextStep, null);
    assert.match(items.find((i) => i.skill === 'SQL').nextStep, /Add evidence/);
  });
  test('rejected skills are excluded and the summary counts each level', () => {
    const { items, summary } = buildLedger([
      { skill_name: 'A', verification_status: 'REJECTED', confirmed_by_candidate: true },
      { skill_name: 'B', verification_status: 'VERIFIED', confirmed_by_candidate: true },
      { skill_name: 'C', verification_status: 'CLAIMED', confirmed_by_candidate: false },
    ]);
    assert.equal(items.length, 2);
    assert.equal(summary.verified, 1);
    assert.equal(summary.unconfirmed, 1);
  });
});
