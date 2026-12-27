'use strict';

// The parser module loads the DB pool; a placeholder URL is enough because no query runs in these tests.
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://user:pass@localhost:5432/test';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { parseResumeText } = require('../src/services/resumeService');

const RESUME = [
  'Mohamed Jabri J S',
  'Skills',
  'AWS',
  'Express',
  'Git',
  'Node.js',
  'Education',
  'B.E. – Computer Science and Engineering (IoT) (2024-2028)',
  'Higher Secondary – Computer Science with Mathematics (2023-2024)',
  'SSLC (2021-2022)',
  'Experience',
  'Software Development Intern – Cognifyz Technologies, Nagpur Jul-Aug 2025',
  'Delivered data-driven software solutions, supported project timelines, and communicated progress to stakeholders while demon',
  'strating analytical thinking and professional work ethic.',
].join('\n');

describe('Resume parsing: education and wrapped lines', () => {
  const parsed = parseResumeText(RESUME, ['AWS', 'Express', 'Git', 'Node.js']);

  test('education lines are extracted and kept out of work history', () => {
    assert.equal(parsed.education.length, 3);
    const titles = parsed.education.map((e) => e.degree).join(' | ');
    assert.match(titles, /B\.E\./);
    assert.match(titles, /SSLC/);
    assert.match(titles, /Higher Secondary/);
    assert.equal(parsed.workHistory.some((w) => /B\.E\.|SSLC|Higher Secondary/.test(w.raw)), false);
  });

  test('a PDF line wrap is joined into the previous work entry', () => {
    assert.equal(parsed.workHistory.length, 2);
    assert.match(parsed.workHistory[1].raw, /stakeholders while demon strating analytical/);
  });

  test('skills are still extracted from the Skills section', () => {
    assert.deepEqual(parsed.skills.sort(), ['AWS', 'Express', 'Git', 'Node.js'].sort());
  });
});
