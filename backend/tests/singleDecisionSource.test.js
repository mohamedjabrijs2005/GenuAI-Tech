'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('every outcome maps to a target decision the tables already read', () => {
  const src = read('services/shortlistService.js');
  for (const d of ['SHORTLISTED', 'REJECTED', 'OFFERED', 'HIRED', 'ON_HOLD']) assert.match(src, new RegExp(`'${d}'`));
  assert.doesNotMatch(src, /on_hold: 'PENDING_REVIEW'/);
});

test('the shortlisted counter counts target decisions, not application statuses', () => {
  const src = read('routes/readiness.js');
  assert.match(src, /FROM targets t\s+WHERE t\.vacancy_id = \$1 AND t\.company_id = \$2\s+AND t\.recruiter_decision IN \('SHORTLISTED'/);
});
