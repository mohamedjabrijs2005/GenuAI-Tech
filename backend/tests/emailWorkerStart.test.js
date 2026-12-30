'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('the email worker is started when the server starts listening', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8');
  const listen = src.indexOf('app.listen(PORT');
  const start = src.indexOf("startEmailWorker()");
  assert.ok(listen > 0 && start > listen, 'startEmailWorker is called inside the listen callback');
});
