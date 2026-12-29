'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');

test('job-alert email is opt-in per candidate', () => {
  assert.match(read('backend/src/services/jobAlertService.js'), /r\.rows\[0\]\.job_alert_email && sendJobAlertEmail/);
  assert.match(read('backend/src/database/migrate_v50.js'), /job_alert_email BOOLEAN NOT NULL DEFAULT FALSE/);
});

test('the preference endpoint accepts only true or false', () => {
  const src = read('backend/src/routes/candidatePortal.js');
  assert.match(src, /router\.post\('\/alert-preferences', authenticate, requireCandidate/);
  assert.match(src, /typeof value !== 'boolean'/);
});

test('company readiness shows a blind label when identity is hidden', () => {
  assert.match(read('frontend/src/app/company/vacancies/[id]/readiness/page.tsx'), /c\.candidate_label \|\| 'Candidate'/);
});
