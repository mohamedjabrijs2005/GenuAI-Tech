'use strict';

const pool = require('../database/pool');

const POLL_INTERVAL_MS = 60 * 1000;
const SEND_TIMEOUT_MS = 30 * 1000;
const BATCH_SIZE = 10;

let timer = null;
let running = false;

function withTimeout(promise, ms, label) {
  let t;
  const timeout = new Promise((_, reject) => {
    t = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

async function getAccessToken() {
  const body = new URLSearchParams({
    client_id: process.env.GMAIL_API_CLIENT_ID,
    client_secret: process.env.GMAIL_API_CLIENT_SECRET,
    refresh_token: process.env.GMAIL_API_REFRESH_TOKEN,
    grant_type: 'refresh_token',
  });
  const res = await withTimeout(
    fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    }),
    SEND_TIMEOUT_MS,
    'Gmail token refresh'
  );
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`Gmail token refresh failed: ${data.error || res.status}`);
  }
  return data.access_token;
}

function buildRawMessage(job) {
  const from = process.env.EMAIL_FROM;
  const fromName = process.env.EMAIL_FROM_NAME || 'GenuAI Technologies';
  const to = job.recipient_name
    ? `${job.recipient_name} <${job.recipient_email}>`
    : job.recipient_email;
  const boundary = `genuai_${job.id}`;
  const text = job.text_body || '';
  const html = job.html_body || text;

  const lines = [
    `From: ${fromName} <${from}>`,
    `To: ${to}`,
    `Subject: ${job.subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    '',
    text,
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    '',
    html,
    `--${boundary}--`,
  ];
  return Buffer.from(lines.join('\r\n')).toString('base64url');
}

async function sendViaGmail(job, accessToken) {
  const res = await withTimeout(
    fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: buildRawMessage(job) }),
    }),
    SEND_TIMEOUT_MS,
    'Gmail send'
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Gmail send failed: ${res.status} ${text.slice(0, 200)}`);
  }
}

async function markSent(id) {
  await pool.query(
    `UPDATE email_jobs
        SET status = 'sent', attempts = attempts + 1,
            sent_at = now(), last_error = NULL, updated_at = now()
      WHERE id = $1`,
    [id]
  );
}

async function markFailure(job, message) {
  const attempts = (job.attempts || 0) + 1;
  const maxAttempts = job.max_attempts || 3;
  const status = attempts >= maxAttempts ? 'failed' : 'pending';
  await pool.query(
    `UPDATE email_jobs
        SET status = $2, attempts = $3, last_error = $4, updated_at = now()
      WHERE id = $1`,
    [job.id, status, attempts, message.slice(0, 500)]
  );
}

async function processBatch() {
  if (running) return;
  running = true;
  try {
    const { rows } = await pool.query(
      `SELECT id, recipient_email, recipient_name, subject, html_body, text_body,
              attempts, max_attempts
         FROM email_jobs
        WHERE status = 'pending' AND attempts < max_attempts
        ORDER BY created_at ASC
        LIMIT $1`,
      [BATCH_SIZE]
    );
    if (rows.length === 0) return;

    let accessToken;
    try {
      accessToken = await getAccessToken();
    } catch (err) {
      for (const job of rows) await markFailure(job, err.message);
      return;
    }

    for (const job of rows) {
      try {
        await sendViaGmail(job, accessToken);
        await markSent(job.id);
      } catch (err) {
        await markFailure(job, err.message);
      }
    }
  } catch (err) {
    console.error('[emailWorker] batch error:', err.message);
  } finally {
    running = false;
  }
}

function startEmailWorker() {
  if (timer) return;
  if (!process.env.GMAIL_API_REFRESH_TOKEN) {
    console.log('[emailWorker] Gmail API not configured; worker idle');
    return;
  }
  timer = setInterval(processBatch, POLL_INTERVAL_MS);
  timer.unref?.();
  console.log('[emailWorker] started, interval 60s');
}

module.exports = { startEmailWorker, processBatch };
