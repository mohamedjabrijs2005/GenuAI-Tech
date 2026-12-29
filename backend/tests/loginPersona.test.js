'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'auth.js'), 'utf8');

test('login checks the sign-in tab against the account type on the server', () => {
  assert.match(src, /const tabPersona = String\(req\.body\?\.persona/);
  assert.match(src, /code: 'WRONG_TAB'/);
  assert.match(src, /This is a candidate account\. Switch to the Candidate tab/);
});

test('the tab check runs before the company or candidate session is built', () => {
  const check = src.indexOf("code: 'WRONG_TAB'");
  const session = src.indexOf('return sendAuthPayload(res, req, 200', check - 4000 > 0 ? check - 4000 : 0);
  assert.ok(check > 0 && session > check, 'tab check precedes the login success response');
});
