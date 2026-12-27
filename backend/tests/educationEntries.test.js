'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { buildEducationEntries } = require('../src/config/resumeProfileFields');

describe('Education entries', () => {
  const lines = [
    'Education',
    'Third-year B.E. Computer Science and Engineering (IoT) (2024-2028)',
    'Sri Sairam Institute of Technology',
    'Higher Secondary – Computer Science with Mathematics (2023-2024)',
    'SSLC (2021-2022)',
  ];

  test('attaches the institution to the degree instead of creating a degree from it', () => {
    const entries = buildEducationEntries(lines);
    const be = entries.find((e) => /B\.E\./.test(e.degree));
    assert.ok(be, 'B.E. entry exists');
    assert.equal(be.institution, 'Sri Sairam Institute of Technology');
    assert.equal(be.year, '2024-2028');
    assert.equal(entries.some((e) => e.degree.startsWith('Sri Sairam')), false);
  });

  test('splits "Degree – Institution" on one line', () => {
    const [e] = buildEducationEntries(['B.Tech – Computer Science, Anna University (2019-2023)']);
    assert.equal(e.institution, 'Anna University');
    assert.match(e.degree, /B\.Tech/);
  });

  test('does not repeat the same degree and institution', () => {
    const entries = buildEducationEntries([
      'B.E. Computer Science and Engineering (2024-2028)',
      'B.E. Computer Science and Engineering (2024-2028)',
      'Sri Sairam Institute of Technology',
    ]);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].institution, 'Sri Sairam Institute of Technology');
  });
});
