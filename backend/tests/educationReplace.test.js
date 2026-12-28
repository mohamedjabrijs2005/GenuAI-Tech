'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../src/routes/candidatePortal.js'), 'utf8');

test('replace-from-resume reads the latest parse, not an older one', () => {
  assert.match(src, /router\.post\('\/education\/replace-from-resume', authenticate, requireCandidate/);
  assert.match(src, /ORDER BY created_at DESC LIMIT 1/);
});
