'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lightenDarkBody } = require('../src/services/emailLayout');

describe('Email templates use the light branded layout', () => {
  test('dark body colours become readable on a light card', () => {
    const out = lightenDarkBody('<h2 style="color:#ffffff">Hi</h2><td style="background:#0d0d12;color:rgba(255,255,255,0.7)">x</td>');
    assert.doesNotMatch(out, /color:#ffffff/);
    assert.doesNotMatch(out, /#0d0d12/);
    assert.match(out, /color:#0f172a/);
  });
  test('every template goes through the branded layout', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'email.js'), 'utf8');
    assert.match(src, /renderEmailLayout\(\{ subject: title, bodyHtml: lightenDarkBody\(bodyContent\) \}\)/);
  });
});
