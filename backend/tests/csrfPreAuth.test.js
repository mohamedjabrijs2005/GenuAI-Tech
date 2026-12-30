'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'utils', 'authCookies.js'), 'utf8');

test('sign-in and registration are exempt from the CSRF check', () => {
  for (const p of ['/api/auth/login', '/api/auth/register', '/api/auth/google']) {
    assert.match(src, new RegExp(`'${p.replace(/\//g, '\\/')}'`));
  }
});

test('the exemption runs before the session-cookie CSRF check', () => {
  const exempt = src.indexOf('PRE_AUTH_PATHS.has(');
  const check = src.indexOf("code: 'CSRF_TOKEN_INVALID'");
  assert.ok(exempt > 0 && check > exempt);
});
