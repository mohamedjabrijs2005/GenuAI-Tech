'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { renderEmailLayout, htmlToText, escapeHtml } = require('../src/services/emailLayout');
const gmail = require('../src/services/gmailApi');

const decode = (raw) => Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

describe('Branded email layout', () => {
  test('wraps the body with the brand header, heading, and footer', () => {
    const html = renderEmailLayout({ subject: 'You have been shortlisted', bodyHtml: '<p>Hi Asha</p>' });
    assert.match(html, /GenuAI Technologies/);
    assert.match(html, /<h1[^>]*>You have been shortlisted<\/h1>/);
    assert.match(html, /Hi Asha/);
    assert.match(html, /Need help\? Reply to this email/);
  });
  test('adds a button only when a link is given', () => {
    assert.match(renderEmailLayout({ subject: 'x', bodyHtml: '', ctaUrl: 'https://a.test/x', ctaLabel: 'Open' }), /href="https:\/\/a\.test\/x"/);
    assert.doesNotMatch(renderEmailLayout({ subject: 'x', bodyHtml: '' }), /display:inline-block;padding:12px 22px/);
  });
  test('escapes the subject so it cannot inject markup', () => {
    const html = renderEmailLayout({ subject: '<script>x</script>', bodyHtml: '' });
    assert.doesNotMatch(html, /<script>x<\/script>/);
  });
});

describe('Plain-text part', () => {
  test('htmlToText keeps links readable and removes tags', () => {
    const t = htmlToText('<p>Hello <b>Asha</b></p><p><a href="https://a.test">View</a></p>');
    assert.match(t, /Hello Asha/);
    assert.match(t, /View \(https:\/\/a\.test\)/);
    assert.doesNotMatch(t, /<\/?[a-z]/);
  });
  test('escapeHtml encodes the basic characters', () => {
    assert.equal(escapeHtml('<a & "b">'), '&lt;a &amp; &quot;b&quot;&gt;');
  });
});

describe('Gmail message is multipart with text and HTML', () => {
  test('the raw message carries both parts and the branded HTML', () => {
    const msg = decode(gmail.buildRawMessage({ from: 'team@x.test', fromName: 'GenuAI', to: 'a@b.test', subject: 'Hi', html: '<p>Body</p>' }));
    assert.match(msg, /Content-Type: multipart\/alternative/);
    assert.match(msg, /Content-Type: text\/plain/);
    assert.match(msg, /Content-Type: text\/html/);
  });
});
