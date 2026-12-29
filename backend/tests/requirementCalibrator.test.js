'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { calibrate } = require('../src/services/requirementCalibrator');

describe('Requirement calibration', () => {
  const reqs = [
    { id: 'r1', name: 'Node.js', skill_key: 'nodejs', req_type: 'Required' },
    { id: 'r2', name: 'Kubernetes', skill_key: 'kubernetes', req_type: 'Required' },
    { id: 'r3', name: 'GraphQL', skill_key: 'graphql', req_type: 'Preferred' },
  ];
  const ids = ['a', 'b', 'c', 'd'];
  const skills = new Map([
    ['a', new Set(['nodejs', 'kubernetes'])],
    ['b', new Set(['nodejs'])],
    ['c', new Set(['nodejs'])],
    ['d', new Set(['nodejs'])],
  ]);

  test('counts candidates missing each required skill', () => {
    const out = calibrate({ requirements: reqs, candidateIds: ids, candidateSkillKeys: skills });
    const k8s = out.find(x => x.skillKey === 'kubernetes');
    assert.equal(k8s.candidatesMissing, 3);
    assert.equal(k8s.missingPct, 75);
  });
  test('preferred requirements are never calibrated', () => {
    const out = calibrate({ requirements: reqs, candidateIds: ids, candidateSkillKeys: skills });
    assert.equal(out.some(x => x.skillKey === 'graphql'), false);
  });
  test('a requirement most candidates lack gets a suggestion, sorted first', () => {
    const out = calibrate({ requirements: reqs, candidateIds: ids, candidateSkillKeys: skills });
    assert.equal(out[0].skillKey, 'kubernetes');
    assert.match(out[0].suggestion, /Half or more/);
    assert.equal(out[1].suggestion, null);
  });
  test('an empty candidate pool returns zero percentages and no suggestions', () => {
    const out = calibrate({ requirements: reqs, candidateIds: [], candidateSkillKeys: new Map() });
    assert.ok(out.every(x => x.missingPct === 0 && x.suggestion === null));
  });
});
