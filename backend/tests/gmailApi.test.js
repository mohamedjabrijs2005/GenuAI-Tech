'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const gmail = require('../src/services/gmailApi');

const decode = (raw) => Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

describe('Gmail API sender', () => {
  test('is not configured without all three OAuth variables', () => {
    const saved = { ...process.env };
    delete process.env.GMAIL_API_CLIENT_ID;
    assert.equal(gmail.isConfigured(), false);
    Object.assign(process.env, saved);
  });

  test('builds a base64url RFC 2822 message with from, to, subject and html body', () => {
    const raw = gmail.buildRawMessage({ from: 'team@genuai.test', fromName: 'GenuAI', to: 'a@b.test', toName: 'Asha', subject: 'New job match', html: '<p>Hi</p>' });
    assert.doesNotMatch(raw, /[+/=]/, 'base64url has no +, / or padding');
    const msg = decode(raw);
    assert.match(msg, /From: GenuAI <team@genuai\.test>/);
    assert.match(msg, /To: Asha <a@b\.test>/);
    assert.match(msg, /Subject: New job match/);
    assert.match(msg, /Content-Type: text\/html; charset=UTF-8/);
  });

  test('non-ASCII subjects and names are RFC 2047 encoded', () => {
    assert.match(gmail.encodeHeader('நல்வாழ்த்துக்கள்'), /^=\?UTF-8\?B\?.+\?=$/);
    assert.equal(gmail.encodeHeader('Plain subject'), 'Plain subject');
  });
});

describe('Email wiring', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
  test('sendEmail uses the Gmail API branch before SMTP when configured', () => {
    const src = read('services/email.js');
    assert.ok(src.indexOf('gmailApi.isConfigured()') < src.indexOf('const transport = getTransporter();'));
  });
  test('new alerts trigger an email without blocking the alert', () => {
    const src = read('services/jobAlertService.js');
    assert.match(src, /sendJobAlertEmail\(\{/);
    assert.ok(src.indexOf("INSERT INTO job_alerts") < src.indexOf('sendJobAlertEmail({'));
  });
});
