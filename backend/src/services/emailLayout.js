'use strict';

/**
 * Branded email layout (pure). Email clients need inline styles and table layouts,
 * so everything here is inline and table-based. Keeps the design in one place.
 */

const BRAND = Object.freeze({
  name: 'GenuAI Technologies',
  primary: '#0f766e',
  accent: '#b45309',
  ink: '#0f172a',
  muted: '#64748b',
  surface: '#f1f5f9',
  card: '#ffffff',
  border: '#e2e8f0',
});

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Plain-text version of an HTML body, for the text/plain part of the message. */
function htmlToText(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => `${label.replace(/<[^>]+>/g, '')} (${href})`)
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * @param {object} p
 * @param {string} p.subject      used as the heading and preview text
 * @param {string} p.bodyHtml     the message body (already simple HTML)
 * @param {string} [p.ctaUrl]     optional button link
 * @param {string} [p.ctaLabel]   button text
 * @param {string} [p.reason]     why the candidate is receiving this email
 */
function renderEmailLayout({ subject, bodyHtml, ctaUrl, ctaLabel, reason }) {
  const title = escapeHtml(subject);
  const button = ctaUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px;">
         <tr><td style="background:${BRAND.primary};border-radius:8px;">
           <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 22px;font:600 15px/1 Arial,Helvetica,sans-serif;color:#ffffff;text-decoration:none;">${escapeHtml(ctaLabel || 'Open GenuAI')}</a>
         </td></tr>
       </table>`
    : '';
  const reasonLine = reason
    ? `<p style="margin:0 0 6px;">${escapeHtml(reason)}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${title}</title></head>
<body bgcolor="${BRAND.surface}" style="margin:0;padding:0;background:${BRAND.surface};color:${BRAND.ink};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${title}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${BRAND.surface}" style="background:${BRAND.surface};padding:32px 12px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
      <tr><td style="padding:0 4px 16px;font:700 18px/1 Arial,Helvetica,sans-serif;color:${BRAND.primary};letter-spacing:0.3px;">
        ${BRAND.name}
      </td></tr>
      <tr><td bgcolor="${BRAND.card}" style="background:${BRAND.card};color:${BRAND.ink};border:1px solid ${BRAND.border};border-radius:14px;padding:32px 30px;font:16px/1.6 Arial,Helvetica,sans-serif;color:${BRAND.ink};">
        <h1 style="margin:0 0 16px;font:700 22px/1.3 Arial,Helvetica,sans-serif;color:${BRAND.ink};">${title}</h1>
        <div style="font:15px/1.65 Arial,Helvetica,sans-serif;color:${BRAND.ink};">${bodyHtml || ''}</div>
        ${button}
      </td></tr>
      <tr><td style="padding:18px 6px 0;font:12px/1.6 Arial,Helvetica,sans-serif;color:${BRAND.muted};">
        ${reasonLine}
        <p style="margin:0 0 6px;">You are receiving this because you have an account with ${BRAND.name}.</p>
        <p style="margin:0;">Need help? Reply to this email. &copy; ${new Date().getFullYear()} ${BRAND.name}</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}


/**
 * Converts dark-theme colours used by the older templates to light-theme equivalents,
 * so the same body reads well on the light branded layout.
 */
function lightenDarkBody(html) {
  return String(html || '')
    .replace(/color\s*:\s*#(?:fff|ffffff)\b/gi, 'color:#0f172a')
    .replace(/color\s*:\s*#(?:f8fafc|f1f5f9|e2e8f0|cbd5e1|94a3b8|9ca3af)\b/gi, 'color:#334155')
    .replace(/color\s*:\s*rgba\(\s*255\s*,\s*255\s*,\s*255\s*,/gi, 'color:rgba(15,23,42,')
    .replace(/background(-color)?\s*:\s*#(?:0a0a0f|0d0d12|0b0b10|111118|16161f|1a1a24|12121a)\b/gi, 'background:transparent')
    .replace(/background(-color)?\s*:\s*rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0?\.0\d*\s*\)/gi, 'background:transparent');
}

module.exports = { renderEmailLayout, htmlToText, escapeHtml, lightenDarkBody, BRAND };
