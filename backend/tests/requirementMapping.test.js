process.env.NODE_ENV = 'test';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const {
  MAPPING_STATES,
  classifyRequirementMapping,
  getLockBlockingRequirements,
  checklistNeedsNewVersion,
} = require('../src/config/requirementMapping');
const { rankVacancies } = require('../src/services/vacancyRankingService');
const { computeProofForRequirement, computeOverallFit } = require('../src/services/skillProofService');

describe('three-state requirement mapping', () => {
  test('classifies mapped, non_skill (with reason), and needs_mapping accurately', () => {
    assert.equal(classifyRequirementMapping({ name: 'Node.js', skill_key: 'nodejs' }), MAPPING_STATES.MAPPED);
    assert.equal(
      classifyRequirementMapping({
        name: 'Backend Project Experience',
        mapping_status: 'non_skill',
        non_skill_reason: 'Prior experience requirement',
      }),
      MAPPING_STATES.NON_SKILL
    );
    // Missing reason degrades to needs_mapping
    assert.equal(
      classifyRequirementMapping({ name: 'Vague Item', mapping_status: 'non_skill', non_skill_reason: '' }),
      MAPPING_STATES.NEEDS_MAPPING
    );
    assert.equal(classifyRequirementMapping({ name: 'Kafka', skill_key: null }), MAPPING_STATES.NEEDS_MAPPING);
  });

  test('needs_mapping and non_skill never appear in ranking missing gaps', () => {
    const out = rankVacancies(new Set(['nodejs']), [
      { vacancyId: 'V1', title: 'Backend', companyName: 'Acme', requirement_name: 'Node.js', skill_key: 'nodejs', mapping_status: 'mapped' },
      { vacancyId: 'V1', title: 'Backend', companyName: 'Acme', requirement_name: 'PostgreSQL', skill_key: 'postgresql', mapping_status: 'mapped' },
      { vacancyId: 'V1', title: 'Backend', companyName: 'Acme', requirement_name: 'Experience', skill_key: null, mapping_status: 'non_skill', non_skill_reason: 'Not a discrete skill' },
      { vacancyId: 'V1', title: 'Backend', companyName: 'Acme', requirement_name: 'Mystery Tool', skill_key: null, mapping_status: 'needs_mapping' },
    ]);
    const v = out[0];
    assert.deepEqual(v.missing, ['PostgreSQL']);
    assert.deepEqual(v.needsMapping, ['Mystery Tool']);
    assert.equal(v.nonSkill.length, 1);
    assert.equal(v.nonSkill[0].label, 'not a skill requirement');
    assert.equal(v.claimedText, '1 of 2 required skills claimed');
  });

  test('skillProofService excludes needs_mapping and non_skill from missing/trainable and overall fit', () => {
    const mappedMet = computeProofForRequirement(
      { id: '1', name: 'Node.js', skill_key: 'nodejs', mapping_status: 'mapped', importance: 'REQUIRED' },
      { confirmedClaims: [], evidence: [{ id: 'e1', requirement_id: '1', review_status: 'ACCEPTED', evidence_type: 'PROJECT', title: 'API' }] }
    );
    const nonSkill = computeProofForRequirement(
      { id: '2', name: 'Backend Project Experience', mapping_status: 'non_skill', non_skill_reason: 'Experience', importance: 'REQUIRED' },
      {}
    );
    const needsMapping = computeProofForRequirement(
      { id: '3', name: 'Unreviewed Tool', mapping_status: 'needs_mapping', importance: 'REQUIRED' },
      {}
    );

    assert.equal(nonSkill.status, 'not_a_skill');
    assert.equal(nonSkill.trainable, false);
    assert.match(nonSkill.reason, /Not a skill requirement/i);

    assert.equal(needsMapping.status, 'needs_mapping');
    assert.equal(needsMapping.trainable, false);
    assert.match(needsMapping.reason, /not counted as a candidate gap/i);

    assert.equal(computeOverallFit([mappedMet, nonSkill, needsMapping]), 'strong');
  });

  test('getLockBlockingRequirements blocks only must-haves in needs_mapping', () => {
    const blockers = getLockBlockingRequirements([
      { id: '1', name: 'Node.js', importance: 'REQUIRED', skill_key: 'nodejs', mapping_status: 'mapped' },
      { id: '2', name: 'Experience', importance: 'REQUIRED', mapping_status: 'non_skill', non_skill_reason: 'Experience' },
      { id: '3', name: 'Unmapped Preferred', importance: 'PREFERRED', mapping_status: 'needs_mapping' },
      { id: '4', name: 'Unmapped Must Have', importance: 'REQUIRED', mapping_status: 'needs_mapping' },
      { id: '5', name: 'Non-Skill Without Reason', importance: 'MUST_HAVE', mapping_status: 'non_skill', non_skill_reason: '   ' },
    ]);
    assert.deepEqual(blockers.map((b) => b.name), ['Unmapped Must Have', 'Non-Skill Without Reason']);
  });

  test('checklistNeedsNewVersion flags legacy locked checklists only', () => {
    assert.equal(checklistNeedsNewVersion({ status: 'draft', lock_guard_version: null }, []), false);
    assert.equal(checklistNeedsNewVersion({ status: 'locked', lock_guard_version: null }, []), true);
    assert.equal(checklistNeedsNewVersion({ status: 'locked', lock_guard_version: 2 }, []), false);
  });
});
