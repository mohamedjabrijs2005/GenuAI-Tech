process.env.NODE_ENV = 'test';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const pool = require('../src/database/pool');
const {
  assertRequirementsReadyToLock,
  mapRequirementRow,
  approveChecklist,
  lockChecklist,
  LOCK_GUARD_VERSION,
} = require('../src/services/vacancyChecklistService');

const originalConnect = pool.connect;

afterEach(() => {
  pool.connect = originalConnect;
});

function createMockClient({ checklist, requirements, updates = [] }) {
  return {
    async query(sql, params) {
      const q = String(sql);
      if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK') return { rows: [], rowCount: 0 };
      if (q.includes('FROM company_roles')) {
        return {
          rowCount: 1,
          rows: [{ id: 'vac-1', company_id: 'co-1', title: 'Backend Developer', job_description: '', status: 'DRAFT' }],
        };
      }
      if (q.includes('FROM requirements')) {
        return { rowCount: requirements.length, rows: requirements };
      }
      if (q.includes('FROM vacancy_skill_checklists')) {
        return { rowCount: checklist ? 1 : 0, rows: checklist ? [checklist] : [] };
      }
      if (q.includes('UPDATE vacancy_skill_checklists')) {
        updates.push({ sql: q, params });
        return {
          rowCount: 1,
          rows: [{ ...checklist, status: params[0] === 'approved' ? 'approved' : 'locked', lock_guard_version: LOCK_GUARD_VERSION }],
        };
      }
      if (q.includes('INSERT INTO audit_logs')) {
        return { rowCount: 1, rows: [{ id: 'audit-1' }] };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
}

describe('checklist lock guard (new locks only)', () => {
  test('assertRequirementsReadyToLock blocks unmapped must-haves with 422', () => {
    assert.throws(
      () =>
        assertRequirementsReadyToLock([
          { id: '1', name: 'Node.js', importance: 'REQUIRED', skill_key: 'nodejs', mapping_status: 'mapped' },
          { id: '2', name: 'Custom Unmapped Skill', importance: 'REQUIRED', skill_key: null, mapping_status: 'needs_mapping' },
        ]),
      (err) => err.statusCode === 422 && err.code === 'UNMAPPED_MUST_HAVE_REQUIREMENTS' && err.blockers.length === 1
    );
  });

  test('allows lock when must-haves are mapped or non_skill with reason, even if preferred needs mapping', () => {
    assert.equal(
      assertRequirementsReadyToLock([
        { id: '1', name: 'Node.js', importance: 'REQUIRED', skill_key: 'nodejs', mapping_status: 'mapped' },
        { id: '2', name: 'Experience', importance: 'MUST_HAVE', mapping_status: 'non_skill', non_skill_reason: 'Prior experience' },
        { id: '3', name: 'Bonus Tool', importance: 'PREFERRED', mapping_status: 'needs_mapping' },
      ]),
      true
    );
  });

  test('lockChecklist rejects unmapped must-haves before updating status', async () => {
    const updates = [];
    const client = createMockClient({
      checklist: { id: 'cl-1', vacancy_id: 'vac-1', status: 'approved', lock_guard_version: null },
      requirements: [
        { id: '1', name: 'Mystery Requirement', importance: 'REQUIRED', skill_key: null, mapping_status: 'needs_mapping' },
      ],
      updates,
    });
    pool.connect = async () => client;

    await assert.rejects(
      () => lockChecklist('vac-1', 'co-1', { id: 'u-1', role: 'COMPANY_OWNER' }),
      (err) => err.statusCode === 422 && err.code === 'UNMAPPED_MUST_HAVE_REQUIREMENTS'
    );
    assert.equal(updates.length, 0);
  });

  test('approveChecklist with lockNow=true also enforces the guard', async () => {
    const updates = [];
    const client = createMockClient({
      checklist: { id: 'cl-1', vacancy_id: 'vac-1', status: 'draft', lock_guard_version: null },
      requirements: [
        { id: '1', name: 'Unmapped Must Have', importance: 'REQUIRED', skill_key: null, mapping_status: 'needs_mapping' },
      ],
      updates,
    });
    pool.connect = async () => client;

    await assert.rejects(
      () => approveChecklist('vac-1', 'co-1', { id: 'u-1', role: 'COMPANY_OWNER' }, { lockNow: true }),
      (err) => err.statusCode === 422 && err.code === 'UNMAPPED_MUST_HAVE_REQUIREMENTS'
    );
    assert.equal(updates.length, 0);
  });

  test('legacy already-locked checklist is returned without failing guard', async () => {
    const updates = [];
    const client = createMockClient({
      checklist: { id: 'cl-old', vacancy_id: 'vac-1', status: 'locked', lock_guard_version: null },
      requirements: [
        { id: '1', name: 'Legacy Unmapped', importance: 'REQUIRED', skill_key: null, mapping_status: 'needs_mapping' },
      ],
      updates,
    });
    pool.connect = async () => client;

    const res = await lockChecklist('vac-1', 'co-1', { id: 'u-1', role: 'COMPANY_OWNER' });
    assert.equal(res.alreadyLocked, true);
    assert.equal(res.checklist.id, 'cl-old');
    assert.equal(updates.length, 0);
  });

  test('mapRequirementRow validates skill_key against library and enforces non_skill reason', () => {
    const valid = new Set(['nodejs', 'sql']);
    const mapped = mapRequirementRow({ name: 'Node.js', skillKey: 'nodejs', importance: 'REQUIRED' }, 0, valid);
    assert.equal(mapped.mappingStatus, 'mapped');
    assert.equal(mapped.skillKey, 'nodejs');

    const unknownKey = mapRequirementRow({ name: 'Custom', skillKey: 'vague_key', importance: 'REQUIRED' }, 1, valid);
    assert.equal(unknownKey.mappingStatus, 'needs_mapping');
    assert.equal(unknownKey.skillKey, null);

    const nonSkillNoReason = mapRequirementRow({ name: 'Soft Skill', mappingStatus: 'non_skill', nonSkillReason: '  ' }, 2, valid);
    assert.equal(nonSkillNoReason.mappingStatus, 'needs_mapping');

    const nonSkill = mapRequirementRow(
      { name: 'Experience', mappingStatus: 'non_skill', nonSkillReason: 'Years of prior experience' },
      3,
      valid
    );
    assert.equal(nonSkill.mappingStatus, 'non_skill');
    assert.equal(nonSkill.nonSkillReason, 'Years of prior experience');
  });
});
