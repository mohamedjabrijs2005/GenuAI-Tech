'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateScorecard, computeOverall, CRITERIA } = require('../src/config/scorecard');

describe('Interview scorecard rules', () => {
  test('weights add up to 100', () => {
    assert.equal(CRITERIA.reduce((s, c) => s + c.weight, 0), 100);
  });
  test('all five-out-of-five scores give 100, all ones give 20', () => {
    assert.equal(computeOverall({ technical: 5, problem_solving: 5, communication: 5, evidence: 5 }), 100);
    assert.equal(computeOverall({ technical: 1, problem_solving: 1, communication: 1, evidence: 1 }), 20);
  });
  test('scores outside 1 to 5 or non-whole are rejected', () => {
    const r = validateScorecard({ scores: { technical: 6, problem_solving: 3, communication: 2.5, evidence: 4 }, recommendation: 'YES' });
    assert.equal(r.ok, false);
    assert.equal(r.errors.length, 2);
  });
  test('an unknown recommendation is rejected', () => {
    const r = validateScorecard({ scores: { technical: 3, problem_solving: 3, communication: 3, evidence: 3 }, recommendation: 'MAYBE' });
    assert.equal(r.ok, false);
  });
  test('a valid scorecard is accepted and notes are capped', () => {
    const r = validateScorecard({ scores: { technical: 4, problem_solving: 3, communication: 4, evidence: 5 }, recommendation: 'YES', notes: 'x'.repeat(5000) });
    assert.equal(r.ok, true);
    assert.equal(r.value.notes.length, 2000);
  });
});

test('scorecard routes check the interview belongs to the company', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'interviews.js'), 'utf8');
  assert.match(src, /SELECT id FROM interviews WHERE id = \$1 AND company_id = \$2/);
  assert.match(src, /ON CONFLICT \(interview_id, interviewer_id\)/);
});
