'use strict';

/**
 * Gmail API sender (OAuth2 refresh token). No extra packages: uses Node's fetch.
 * Configured by:
 *   GMAIL_API_CLIENT_ID, GMAIL_API_CLIENT_SECRET, GMAIL_API_REFRESH_TOKEN
 *   EMAIL_FROM (the authorised Gmail address), EMAIL_FROM_NAME (optional)
 */

const { renderEmailLayout, htmlToText } = require('./emailLayout');
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

let cachedToken = null; // { value, expiresAt }

function isConfigured() {
  return Boolean(
    process.env.GMAIL_API_CLIENT_ID &&
    process.env.GMAIL_API_CLIENT_SECRET &&
    process.env.GMAIL_API_REFRESH_TOKEN
  );
}

function encodeHeader(value) {
  const str = String(value || '');
  // Plain ASCII headers stay readable; anything else is RFC 2047 encoded.
  if (/^[\x20-\x7E]*$/.test(str)) return str;
  return `=?UTF-8?B?${Buffer.from(str, 'utf8').toString('base64')}?=`;
}

function formatAddress(email, name) {
  return name ? `${encodeHeader(name)} <${email}>` : email;
}

function base64Url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Builds a multipart/alternative RFC 2822 message (text + HTML), base64url-encoded for the
 * Gmail API. The HTML is wrapped in the branded layout unless it already is.
 */
function buildRawMessage({ from, fromName, to, toName, subject, html, text, ctaUrl, ctaLabel, reason }) {
  const bodyHtml = html || '';
  const fullHtml = bodyHtml.includes('<!DOCTYPE html>')
    ? bodyHtml
    : renderEmailLayout({ subject, bodyHtml: bodyHtml || (text ? `<p>${text}</p>` : ''), ctaUrl, ctaLabel, reason });
  const plain = text || htmlToText(bodyHtml || fullHtml);
  const boundary = 'genuai-alt-' + Date.now().toString(36);
  const b64 = (str) => Buffer.from(str, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');
  const lines = [
    `From: ${formatAddress(from, fromName)}`,
    `To: ${formatAddress(to, toName)}`,
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(plain),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(fullHtml),
    `--${boundary}--`,
    '',
  ];
  return base64Url(Buffer.from(lines.join('\r\n'), 'utf8'));
}

async function getAccessToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GMAIL_API_CLIENT_ID,
      client_secret: process.env.GMAIL_API_CLIENT_SECRET,
      refresh_token: process.env.GMAIL_API_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`Gmail token refresh failed (${res.status}): ${data.error || 'unknown'}`);
  }
  cachedToken = { value: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
  return cachedToken.value;
}

/** Sends one email through the Gmail API. Never throws; returns { success, error? }. */
async function sendViaGmailApi({ to, toName, subject, html, text, ctaUrl, ctaLabel, reason }) {
  try {
    const from = process.env.EMAIL_FROM || process.env.GMAIL_USER;
    const raw = buildRawMessage({
      from,
      fromName: process.env.EMAIL_FROM_NAME || 'GenuAI Technologies',
      to,
      toName,
      subject,
      html,
      text,
      ctaUrl,
      ctaLabel,
      reason,
    });
    const token = await getAccessToken();
    const res = await fetch(SEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { success: false, error: `Gmail send failed (${res.status}): ${data?.error?.message || 'unknown'}` };
    return { success: true, messageId: data.id };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

module.exports = { isConfigured, buildRawMessage, encodeHeader, sendViaGmailApi, _resetTokenCacheForTests: () => { cachedToken = null; } };
