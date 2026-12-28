'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('each candidate and vacancy pair is stored once', () => {
  const mig = read('database/migrate_v48.js');
  assert.match(mig, /UNIQUE \(candidate_id, vacancy_id\)/);
  assert.match(read('services/jobAlertService.js'), /ON CONFLICT \(candidate_id, vacancy_id\) DO NOTHING/);
});

test('a push only happens for a newly recorded alert', () => {
  const src = read('services/jobAlertService.js');
  assert.match(src, /if \(inserted\.rowCount === 0\) continue;/);
  assert.ok(src.indexOf('ON CONFLICT') < src.indexOf("emitToCandidate(candidateId, 'job_alert'"));
});

test('candidates can read their inbox and mark it read, scoped to themselves', () => {
  const src = read('routes/candidatePortal.js');
  assert.match(src, /router\.get\('\/alert-inbox', authenticate, requireCandidate/);
  assert.match(src, /router\.post\('\/alert-inbox\/read', authenticate, requireCandidate/);
  assert.match(src, /WHERE ja\.candidate_id = \$1/);
});
