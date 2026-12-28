'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { evaluateTargetQuota, normalizePlan } = require('../src/services/targetQuotaPolicy');
const { recommendRoles } = require('../src/services/roleRecommendationService');

describe('Target quota policy', () => {
  test('free plan allows the first active target', () => {
    const r = evaluateTargetQuota({ plan: 'free', activeTargets: 0 });
    assert.equal(r.allowed, true);
  });

  test('free plan blocks a second active target', () => {
    const r = evaluateTargetQuota({ plan: 'free', activeTargets: 1 });
    assert.equal(r.allowed, false);
    assert.equal(r.code, 'TARGET_LIMIT_REACHED');
  });

  test('paid plan allows up to 3 targets created in the window', () => {
    assert.equal(evaluateTargetQuota({ plan: 'pro', activeTargets: 5, createdInWindow: 2 }).allowed, true);
    const blocked = evaluateTargetQuota({ plan: 'pro', activeTargets: 0, createdInWindow: 3 });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.code, 'TARGET_LIMIT_REACHED');
  });

  test('unknown or missing plan falls back to free', () => {
    assert.equal(normalizePlan(undefined), 'free');
    assert.equal(normalizePlan('platinum'), 'free');
    assert.equal(normalizePlan('PRO'), 'pro');
    assert.equal(evaluateTargetQuota({ plan: 'platinum', activeTargets: 1 }).allowed, false);
  });
});

describe('Role recommendation', () => {
  const roles = [
    {
      id: 'analyst', title: 'Data Analyst', company_name: 'Acme',
      requirements: [
        { skill_key: 'sql', importance: 'REQUIRED' },
        { skill_key: 'excel', importance: 'REQUIRED' },
        { skill_key: 'tableau', importance: 'PREFERRED' },
      ],
    },
    {
      id: 'backend', title: 'Backend Developer',
      requirements: [
        { skill_key: 'nodejs', importance: 'REQUIRED' },
        { skill_key: 'sql', importance: 'REQUIRED' },
      ],
    },
    {
      id: 'nurse', title: 'Staff Nurse',
      requirements: [{ skill_key: 'patient_care', importance: 'REQUIRED' }],
    },
  ];

  test('ranks the role with the highest share of required skills first', () => {
    const top = recommendRoles({ sql: 'verified', excel: 'verified' }, roles);
    assert.equal(top[0].roleId, 'analyst');
    assert.equal(top[0].score, 100);
  });

  test('verified proof outweighs a plain claim', () => {
    const verified = recommendRoles({ sql: 'verified' }, roles).find((r) => r.roleId === 'backend');
    const claimed = recommendRoles({ sql: 'claimed' }, roles).find((r) => r.roleId === 'backend');
    assert.ok(verified.score > claimed.score);
  });

  test('preferred skills do not count toward required coverage', () => {
    const r = recommendRoles({ sql: 'verified', tableau: 'verified' }, roles).find((x) => x.roleId === 'analyst');
    assert.equal(r.requiredCount, 2);
    assert.equal(r.score, 50);
  });

  test('roles with no matching skill are excluded', () => {
    const ids = recommendRoles({ sql: 'verified' }, roles).map((r) => r.roleId);
    assert.equal(ids.includes('nurse'), false);
  });

  test('returns at most the requested number of roles', () => {
    const top = recommendRoles({ sql: 'verified', excel: 'verified', nodejs: 'assessed' }, roles, { limit: 1 });
    assert.equal(top.length, 1);
  });

  test('missing skills are reported so the candidate knows what to close', () => {
    const r = recommendRoles({ sql: 'verified' }, roles).find((x) => x.roleId === 'analyst');
    assert.deepEqual(r.missingSkills.map((m) => m.skillKey), ['excel']);
  });
});

describe('Recommendation coverage matches job alerts', () => {
  test('coverage is matched ÷ required, regardless of proof level', () => {
    const roles = [{ id: 'x', title: 'Role', requirements: [
      { skill_key: 'a', importance: 'REQUIRED' }, { skill_key: 'b', importance: 'REQUIRED' },
      { skill_key: 'c', importance: 'REQUIRED' }, { skill_key: 'd', importance: 'REQUIRED' },
      { skill_key: 'e', importance: 'REQUIRED' }, { skill_key: 'f', importance: 'REQUIRED' },
    ] }];
    const [r] = recommendRoles({ a: 'claimed', b: 'claimed', c: 'claimed' }, roles);
    assert.equal(r.coverage, 50);
    assert.ok(r.score < r.coverage, 'proof-weighted score is kept for ordering');
  });
});
