'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const f = require('../src/config/resumeProfileFields');

const SAMPLE = [
  'Mohamed Jabri J S',
  '+91 98765 43210 | mohamedjabri904@gmail.com',
  'github.com/mohamedjabri',
  'linkedin.com/in/mohamedjabri',
  'Portfolio: https://mohamed.dev',
  'Summary',
  'Final-year engineering student building AI tools for hiring.',
  'Experience',
  'Software Development Intern – Cognifyz Technologies, Nagpur Jul-Aug 2025',
  'Delivered data-driven software solutions while demonstrating analytical thinking.',
  'Languages: English, Tamil, Hindi',
].join('\n');

describe('Resume → profile field extraction', () => {
  test('finds phone, GitHub, LinkedIn and portfolio links', () => {
    assert.equal(f.extractPhone(SAMPLE), '+919876543210');
    const links = f.extractLinks(SAMPLE);
    assert.equal(links.github_url, 'https://github.com/mohamedjabri');
    assert.equal(links.linkedin_url, 'https://linkedin.com/in/mohamedjabri');
    assert.equal(links.portfolio_url, 'https://mohamed.dev');
  });

  test('does not mistake years for a phone number', () => {
    assert.equal(f.extractPhone('B.E. 2024-2028, SSLC 2021-2022'), null);
  });

  test('reads the summary paragraph and stops at the next section', () => {
    assert.equal(f.extractSummary(SAMPLE.split('\n')), 'Final-year engineering student building AI tools for hiring.');
  });

  test('reads languages from an inline line', () => {
    assert.deepEqual(f.extractLanguages(SAMPLE.split('\n')), ['English', 'Tamil', 'Hindi']);
  });

  test('maps work history to profile entries and folds bullets into the job', () => {
    const jobs = f.toEmploymentEntries([
      { title: 'Software Development Intern – Cognifyz Technologies, Nagpur Jul-Aug 2025', raw: 'Software Development Intern – Cognifyz Technologies, Nagpur Jul-Aug 2025', period: null },
      { title: 'Delivered data-driven software solutions', raw: 'Delivered data-driven software solutions while demonstrating analytical thinking.', period: null },
    ]);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].role, 'Software Development Intern');
    assert.equal(jobs[0].company, 'Cognifyz Technologies, Nagpur');
    assert.match(jobs[0].description, /analytical thinking/);
  });

  test('returns nothing rather than guessing when a field is absent', () => {
    assert.equal(f.extractPhone('No contact details here'), null);
    assert.equal(f.extractSummary(['Experience', 'Excel']), null);
    assert.deepEqual(f.extractLanguages(['Skills', 'Excel']), []);
    assert.deepEqual(f.toEmploymentEntries([]), []);
  });
});
