'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
test('skill ledger is scoped to the signed-in candidate', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'candidatePortal.js'), 'utf8');
  assert.match(src, /router\.get\('\/skill-ledger', authenticate, requireCandidate/);
  assert.match(src, /WHERE candidate_id = \$1 AND withdrawn_at IS NULL/);
});
