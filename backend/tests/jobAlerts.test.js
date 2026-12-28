'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { evaluateAlert, ALERT_THRESHOLD } = require('../src/config/jobAlerts');

const reqs = [
  { skill_key: 'nodejs', importance: 'REQUIRED' },
  { skill_key: 'sql', importance: 'REQUIRED' },
  { skill_key: 'docker', importance: 'REQUIRED' },
  { skill_key: 'graphql', importance: 'PREFERRED' },
];

describe('Job alert matching', () => {
  test('threshold is 50% of required skills', () => {
    assert.equal(ALERT_THRESHOLD, 0.5);
  });

  test('alerts when at least half of the required skills are confirmed', () => {
    const r = evaluateAlert(['nodejs', 'sql'], reqs);
    assert.equal(r.matches, true);
    assert.equal(r.score, 67);
    assert.deepEqual(r.missing, ['docker']);
  });

  test('does not alert below the threshold', () => {
    assert.equal(evaluateAlert(['nodejs'], reqs).matches, false);
  });

  test('preferred skills never count toward the threshold', () => {
    const r = evaluateAlert(['graphql'], reqs);
    assert.equal(r.matches, false);
    assert.equal(r.score, 0);
  });

  test('a vacancy with no mapped required skills never alerts', () => {
    assert.equal(evaluateAlert(['nodejs'], [{ skill_key: null, importance: 'REQUIRED' }]).matches, false);
  });
});
