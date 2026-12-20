process.env.NODE_ENV = 'test';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { normalizeSkill } = require('../src/config/skillNormalize');
const { rankVacancies } = require('../src/services/vacancyRankingService');

// ---------- 1. Normaliser (unit) ----------
describe('normalizeSkill', () => {
  test('maps known aliases to canonical keys', () => {
    assert.equal(normalizeSkill('Node.js'), 'nodejs');
    assert.equal(normalizeSkill('TypeScript'), 'typescript');
    assert.equal(normalizeSkill('C Program'), 'c');
  });

  test('keeps C# and C++ distinct from C', () => {
    assert.equal(normalizeSkill('C#'), 'c#');
    assert.equal(normalizeSkill('C++'), 'c++');
  });

  test('unknown skills are lowercased and trimmed, not dropped', () => {
    assert.equal(normalizeSkill('  Kafka  '), 'kafka');
  });
});

// ---------- 2. Ranking (unit, pure function) ----------
describe('vacancy ranking', () => {
  const rows = [
    { vacancyId: 'A', title: 'Backend', companyName: 'X', requirement_name: 'Node.js', skill_key: 'nodejs' },
    { vacancyId: 'A', title: 'Backend', companyName: 'X', requirement_name: 'SQL', skill_key: 'sql' },
    { vacancyId: 'B', title: 'Frontend', companyName: 'Y', requirement_name: 'React', skill_key: 'react' },
    { vacancyId: 'B', title: 'Frontend', companyName: 'Y', requirement_name: 'TypeScript', skill_key: 'typescript' },
    { vacancyId: 'B', title: 'Frontend', companyName: 'Y', requirement_name: 'Req', skill_key: null },
    { vacancyId: 'C', title: 'Data', companyName: 'Z', requirement_name: 'Kafka', skill_key: null },
  ];
  const claimed = new Set(['nodejs', 'react']);

  test('returns no score field', () => {
    const out = rankVacancies(claimed, rows);
    for (const v of out) assert.equal('score' in v, false);
  });

  test('sorts by fewest missing first, then title', () => {
    const out = rankVacancies(claimed, rows);
    const mappedOnly = out.filter((v) => v.requiredCount > 0);
    const missingCounts = mappedOnly.map((v) => v.missing.length);
    assert.deepEqual(missingCounts, [...missingCounts].sort((a, b) => a - b));
  });

  test('keeps zero-match vacancies visible', () => {
    const out = rankVacancies(new Set(), rows);
    assert.equal(out.length, 3);
  });

  test('unmapped requirements are unmapped, not missing', () => {
    const out = rankVacancies(claimed, rows);
    const frontend = out.find((v) => v.vacancyId === 'B');
    assert.equal(frontend.unmapped.length, 1);
    assert.equal(frontend.missing.includes('Req'), false);
  });

  test('preserves UI output shape for DB snake_case rows', () => {
    const dbRows = [
      { vacancy_id: 'v-1', title: 'Backend', company_name: 'Acme', requirement_name: 'Node.js', skill_key: 'nodejs' },
      { vacancy_id: 'v-1', title: 'Backend', company_name: 'Acme', requirement_name: 'SQL', skill_key: 'sql' },
    ];
    const out = rankVacancies(new Set(['nodejs']), dbRows);
    assert.equal(out.length, 1);
    assert.deepEqual(Object.keys(out[0]).sort(), [
      'claimedCount',
      'claimedText',
      'companyName',
      'missing',
      'requiredCount',
      'title',
      'unmapped',
      'vacancyId',
    ]);
    assert.equal(out[0].companyName, 'Acme');
    assert.equal(out[0].claimedText, '1 of 2 required skills claimed');
    assert.deepEqual(out[0].missing, ['SQL']);
    assert.deepEqual(out[0].unmapped, []);
  });
});
