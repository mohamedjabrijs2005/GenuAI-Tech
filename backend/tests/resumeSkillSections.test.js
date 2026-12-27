'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { extractSkillSectionItems } = require('../src/config/resumeSkillSections');

describe('Skills-section extraction (any profession)', () => {
  test('reads bullet items under a Skills heading', () => {
    const lines = ['Skills', '• Customer relationship management', '• Upselling', '• Excel', 'Experience', 'Sales Executive 2020 - 2023'];
    assert.deepEqual(extractSkillSectionItems(lines), ['Customer relationship management', 'Upselling', 'Excel']);
  });

  test('stops at the next section heading', () => {
    const lines = ['Core Skills', 'Patient care', 'Medication administration', 'Education', 'B.Sc Nursing'];
    assert.deepEqual(extractSkillSectionItems(lines), ['Patient care', 'Medication administration']);
  });

  test('splits comma and pipe separated items', () => {
    const lines = ['Technical Skills:', 'Python, SQL | Tableau; Power BI'];
    assert.deepEqual(extractSkillSectionItems(lines), ['Python', 'SQL', 'Tableau', 'Power BI']);
  });

  test('ignores long sentences and blank lines', () => {
    const lines = ['Skills', '', 'I am a very motivated person who loves working with teams and customers every day', 'Typing'];
    assert.deepEqual(extractSkillSectionItems(lines), ['Typing']);
  });

  test('deduplicates case-insensitively and returns nothing without a Skills heading', () => {
    assert.deepEqual(extractSkillSectionItems(['Skills', 'Excel', 'excel']), ['Excel']);
    assert.deepEqual(extractSkillSectionItems(['Experience', 'Excel']), []);
  });
});
