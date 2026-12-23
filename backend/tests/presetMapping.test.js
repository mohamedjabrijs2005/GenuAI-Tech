process.env.NODE_ENV = 'test';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const {
  ENABLED_ROLE_PRESETS,
  ROLE_PRESETS,
  COMMON_SKILLS,
  isPresetEnabled,
  getPresetAvailability,
  generateRoleBlueprint,
} = require('../src/services/aiRoleBlueprintGenerator');
const { SKILLS } = require('../src/config/skillSeedData');

const VALID_SKILL_KEYS = new Set(SKILLS.map((s) => s.skill_key));

describe('role preset enablement and strict single-skill mapping', () => {
  test('only Backend Developer, Frontend Developer, and Data Analyst are enabled', () => {
    assert.deepEqual(
      Array.from(ENABLED_ROLE_PRESETS).sort(),
      ['Backend Developer', 'Data Analyst', 'Frontend Developer']
    );
    assert.equal(isPresetEnabled('Backend Developer'), true);
    assert.equal(isPresetEnabled('Electrical Design Engineer'), false);
    assert.equal(isPresetEnabled('HR Executive'), false);

    const avail = getPresetAvailability();
    assert.equal(avail.filter((p) => p.enabled).length, 3);
    assert.equal(avail.filter((p) => !p.enabled).length, 5);
  });

  test('every item in enabled presets is either mapped to a valid skill_key or non_skill with reason', () => {
    for (const presetName of ENABLED_ROLE_PRESETS) {
      const bp = generateRoleBlueprint(presetName, '', { includeCommon: true });
      for (const item of bp.suggestedSkills) {
        if (item.mappingStatus === 'mapped') {
          assert.equal(
            VALID_SKILL_KEYS.has(item.skillKey),
            true,
            `${presetName} -> "${item.name}" has invalid skillKey "${item.skillKey}"`
          );
          assert.equal(item.skillKey.includes('&'), false, `Vague compound key not allowed: ${item.skillKey}`);
          assert.equal(item.skillKey.includes(','), false, `Vague compound key not allowed: ${item.skillKey}`);
        } else if (item.mappingStatus === 'non_skill') {
          assert.equal(item.skillKey, null);
          assert.ok(String(item.nonSkillReason || '').trim().length > 5, `Missing nonSkillReason on "${item.name}"`);
        } else {
          assert.fail(`Unexpected mappingStatus "${item.mappingStatus}" on "${presetName} -> ${item.name}"`);
        }
      }
    }
  });

  test('common skills are marked non_skill with documented reason', () => {
    for (const s of COMMON_SKILLS) {
      assert.equal(s.mappingStatus, 'non_skill');
      assert.equal(s.skillKey, null);
      assert.ok(s.nonSkillReason && s.nonSkillReason.length > 5);
    }
  });

  test('disabled presets are rejected with PRESET_DISABLED', () => {
    for (const name of Object.keys(ROLE_PRESETS)) {
      if (ENABLED_ROLE_PRESETS.has(name)) continue;
      assert.throws(
        () => generateRoleBlueprint(name),
        (err) => err && err.code === 'PRESET_DISABLED' && err.statusCode === 400
      );
    }
  });
});
