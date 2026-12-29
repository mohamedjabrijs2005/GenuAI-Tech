'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', f), 'utf8');

test('calibration route checks the role belongs to the company before reading requirements', () => {
  const s = read('readiness.js');
  const check = s.indexOf('FROM company_roles WHERE id = $1 AND company_id = $2', s.indexOf("'/:vacancyId/calibration'"));
  const reqs = s.indexOf('FROM requirements WHERE role_id = $1 AND company_id = $2', s.indexOf("'/:vacancyId/calibration'"));
  assert.ok(check > 0 && reqs > check);
});

test('admin consent summary sits behind the admin guard and never selects IP or user agent', () => {
  const s = read('admin.js');
  assert.match(s, /router\.use\(authenticate, requireGenuAIAdmin\)/);
  const block = s.slice(s.indexOf("'/consent-summary'"));
  assert.doesNotMatch(block.slice(0, 900), /ip_address|user_agent/);
});
