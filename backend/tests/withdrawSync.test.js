'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const interest = read('routes/candidateInterest.js');
const portal = read('routes/candidatePortal.js');

test('withdrawing vacancy interest also withdraws the career target', () => {
  assert.match(interest, /UPDATE targets SET status = 'WITHDRAWN'[\s\S]*candidate_id = \$1 AND vacancy_id = \$2/);
});

test('withdrawing a career target also withdraws the vacancy interest', () => {
  assert.match(portal, /UPDATE candidate_interest SET interest_status = 'WITHDRAWN'/);
});

test('the target list hides withdrawn targets', () => {
  const start = portal.indexOf("router.get('/targets', authenticate, requireCandidate");
  const block = portal.slice(start, portal.indexOf('\n});', start));
  assert.match(block, /t\.status <> 'WITHDRAWN'/);
});
