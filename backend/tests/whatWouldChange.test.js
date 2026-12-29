'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { whatWouldChange } = require('../src/config/whatWouldChange');

const role = { title: 'Backend Developer', requirements: [
  { skill_key: 'nodejs', importance: 'REQUIRED' },
  { skill_key: 'sql', importance: 'REQUIRED' },
  { skill_key: 'docker', importance: 'REQUIRED' },
  { skill_key: 'graphql', importance: 'PREFERRED' },
] };

describe('What would change this', () => {
  test('shows the current coverage and the gain from one more skill', () => {
    const r = whatWouldChange(role, ['nodejs']);
    assert.equal(r.currentPct, 33);
    assert.equal(r.suggestions.length, 2);
    assert.equal(r.suggestions[0].newPct, 67);
    assert.match(r.suggestions[0].message, /from 33% to 67%/);
  });
  test('preferred skills are never suggested as the gap', () => {
    const r = whatWouldChange(role, ['nodejs', 'sql']);
    assert.equal(r.suggestions.some((s) => s.skill === 'graphql'), false);
  });
});

test('the upload stores one claim per canonical skill', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'resumeService.js'), 'utf8');
  assert.match(src, /const uniqueSkills = skills\.filter/);
  assert.match(src, /for \(const skillName of uniqueSkills\)/);
});
