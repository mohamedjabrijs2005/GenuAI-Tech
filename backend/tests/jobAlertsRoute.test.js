'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');

test('job-alerts endpoint counts only confirmed, non-rejected, non-withdrawn skills', () => {
  const src = read('backend/src/routes/candidatePortal.js');
  assert.match(src, /router\.get\('\/job-alerts', authenticate, requireCandidate/);
  assert.match(src, /confirmed_by_candidate = TRUE AND withdrawn_at IS NULL/);
  assert.match(src, /UPPER\(verification_status\) <> 'REJECTED'/);
});

test('job-alerts endpoint lists only published vacancies from approved companies', () => {
  const src = read('backend/src/routes/candidatePortal.js');
  assert.match(src, /cr\.status = 'PUBLISHED' AND c\.verification_status = 'APPROVED'/);
});
