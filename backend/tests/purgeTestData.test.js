'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'database', 'purge_test_data.js'), 'utf8');

test('purge is dry-run by default and only deletes with --apply', () => {
  assert.match(src, /process\.argv\.includes\('--apply'\)/);
  assert.match(src, /Dry run only/);
});

test('purge only targets test records and never candidates or users', () => {
  assert.match(src, /TEST_NAME = '\\\\d\{13\}\$'/);
  assert.match(src, /TEST_EMAIL = '@genuai\\\\\.test\$'/);
  assert.doesNotMatch(src, /DELETE FROM (candidates|users)\b/);
});
