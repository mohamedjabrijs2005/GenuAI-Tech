'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildLedger } = require('../src/config/skillLedger');

test('the same skill from several sections is one row with the strongest level', () => {
  const { items, duplicatesMerged } = buildLedger([
    { skill_name: 'C', verification_status: 'CLAIMED', confirmed_by_candidate: true },
    { skill_name: 'C', verification_status: 'CLAIMED', confirmed_by_candidate: true },
    { skill_name: 'c', verification_status: 'ASSESSED', confirmed_by_candidate: true, key: 'c' },
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].level, 'assessed');
  assert.equal(items[0].count, 3);
  assert.equal(duplicatesMerged, 2);
});

test('different skills stay separate and the strongest sorts first', () => {
  const { items } = buildLedger([
    { skill_name: 'SQL', verification_status: 'CLAIMED', confirmed_by_candidate: true },
    { skill_name: 'Node.js', verification_status: 'VERIFIED', confirmed_by_candidate: true },
  ]);
  assert.deepEqual(items.map((i) => i.skill), ['Node.js', 'SQL']);
});
