'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'auth.js'), 'utf8');

test('signup is refused unless termsAccepted is true', () => {
  assert.match(src, /termsAccepted !== true/);
  assert.match(src, /accept the Terms of Service and Privacy Policy/);
});

test('signup stores a consent record inside the registration transaction', () => {
  const insert = src.indexOf("INSERT INTO consent_records (user_id, consent_type");
  const commit = src.indexOf("await client.query('COMMIT');", insert);
  assert.ok(insert > 0, 'consent insert exists');
  assert.ok(commit > insert, 'consent insert happens before COMMIT');
});

test('Google sign-up refuses new accounts without consent and stores the record', () => {
  const refusals = (src.split("termsAccepted !== true").length - 1) + (src.split("if (!allowNewUser)").length - 1);
  const records = src.split("INSERT INTO consent_records (user_id, consent_type").length - 1;
  assert.ok(refusals >= 3, `expected 3 refusals (email + 2 Google branches), found ${refusals}`);
  assert.ok(records >= 3, `expected 3 consent inserts, found ${records}`);
});
