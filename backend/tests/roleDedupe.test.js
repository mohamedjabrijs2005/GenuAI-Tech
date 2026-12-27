'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recommendRoles } = require('../src/services/roleRecommendationService');

test('a skill listed twice in a role counts and appears once', () => {
  const roles = [{
    id: 'r1', title: 'Backend',
    requirements: [
      { skill_key: 'oauth', importance: 'REQUIRED' },
      { skill_key: 'oauth', importance: 'REQUIRED' },
      { skill_key: 'algorithms', importance: 'REQUIRED' },
      { skill_key: 'algorithms', importance: 'REQUIRED' },
    ],
  }];
  const [r] = recommendRoles({ oauth: 'verified' }, roles);
  assert.equal(r.requiredCount, 2);
  assert.deepEqual(r.missingSkills.map((m) => m.skillKey), ['algorithms']);
});
