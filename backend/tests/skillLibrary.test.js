process.env.NODE_ENV = 'test';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  loadSkillLibrary,
  getKnownSkills,
  lookupSkillKey,
  resetSkillLibraryCache,
} = require('../src/services/skillLibraryService');
const { normalizeSkill, normalizeSkillFromLibrary } = require('../src/config/skillNormalize');
const { parseResumeText } = require('../src/services/resumeService');
const { SKILLS, SKILL_ALIASES } = require('../src/config/skillSeedData');

afterEach(() => {
  resetSkillLibraryCache();
});

describe('skills & skill_aliases library', () => {
  test('all aliases point to valid canonical skills', () => {
    const keys = new Set(SKILLS.map((s) => s.skill_key));
    for (const a of SKILL_ALIASES) {
      assert.equal(keys.has(a.skill_key), true, `Alias "${a.alias}" points to unknown skill_key "${a.skill_key}"`);
    }
  });

  test('loadSkillLibrary reads from DB and updates normalizer & resumeService', async () => {
    const mockDb = {
      async query(sql) {
        if (sql.includes('FROM public.skills')) {
          return {
            rows: [
              { skill_key: 'elixir', display_name: 'Elixir', category: 'Language' },
              { skill_key: 'phoenix', display_name: 'Phoenix', category: 'Backend' },
            ],
          };
        }
        if (sql.includes('FROM public.skill_aliases')) {
          return {
            rows: [
              { alias: 'elixir lang', skill_key: 'elixir' },
              { alias: 'phoenix framework', skill_key: 'phoenix' },
            ],
          };
        }
        return { rows: [] };
      },
    };

    await loadSkillLibrary(mockDb, { force: true });
    assert.equal(normalizeSkill('Elixir Lang'), 'elixir');
    assert.equal(await normalizeSkillFromLibrary('Phoenix Framework', mockDb), 'phoenix');

    const known = await getKnownSkills(mockDb);
    assert.deepEqual(known, ['Elixir', 'Phoenix']);

    const parsed = parseResumeText('Built APIs with Elixir and Phoenix.', known);
    assert.deepEqual(parsed.skills, ['Elixir', 'Phoenix']);
  });

  test('lookupSkillKey returns null for unknown labels', () => {
    assert.equal(lookupSkillKey('Some Random Buzzword'), null);
    assert.equal(lookupSkillKey('REST APIs'), 'rest api');
    assert.equal(lookupSkillKey('Node.js & Express Ecosystem'), 'nodejs');
    assert.equal(lookupSkillKey('Data Modeling'), 'data modeling');
  });
});
