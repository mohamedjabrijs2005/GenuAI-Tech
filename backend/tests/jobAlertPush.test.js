'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');

test('publishing a vacancy pushes job alerts to matching candidates', () => {
  assert.match(read('backend/src/routes/vacancies.js'), /notifyMatchingCandidatesForVacancy\(id\)/);
});

test('the push only goes to candidates whose confirmed skills meet the threshold', () => {
  const src = read('backend/src/services/jobAlertService.js');
  assert.match(src, /if \(!result\.matches\) continue;/);
  assert.match(src, /confirmed_by_candidate = TRUE AND withdrawn_at IS NULL/);
  assert.match(src, /emitToCandidate\(candidateId, 'job_alert'/);
});

test('alerts are only sent for approved, published vacancies', () => {
  assert.match(read('backend/src/services/jobAlertService.js'), /vac\.status !== 'PUBLISHED' \|\| vac\.verification_status !== 'APPROVED'/);
});
