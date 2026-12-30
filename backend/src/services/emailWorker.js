'use strict';

const pool = require('../database/pool');
const gmailApi = require('./gmailApi');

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

async function markSent(id, attempts) {
  await pool.query(
    `UPDATE email_jobs SET status = 'sent', attempts = $2, sent_at = NOW(),
            last_error = NULL, updated_at = NOW()
      WHERE id = $1`,
    [id, attempts]
  );
}

async function markFailure(job, message) {
  const attempts = (job.attempts || 0) + 1;
  const status = attempts >= (job.max_attempts || 3) ? 'failed' : 'pending';
  await pool.query(
    `UPDATE email_jobs SET status = $2, attempts = $3, last_error = $4, updated_at = NOW()
      WHERE id = $1`,
    [job.id, status, attempts, String(message).slice(0, 500)]
  );
}

async function processBatch() {
  if (running) return;
  running = true;
  try {
    const stale = await pool.query(
      `SELECT COUNT(*)::int AS n FROM email_jobs WHERE status = 'queued' AND created_at < NOW() - INTERVAL '10 minutes'`
    );
    if (stale.rows[0].n > 0) {
      console.warn(`[emailWorker] ${stale.rows[0].n} email(s) still marked queued after 10 minutes; not resent automatically (delivery unconfirmed)`);
    }
    const { rows } = await pool.query(
      `SELECT id, recipient_email, recipient_name, subject, html_body, text_body,
              attempts, max_attempts
         FROM email_jobs
        WHERE status = 'pending' AND attempts < max_attempts
        ORDER BY created_at ASC
        LIMIT $1`,
      [BATCH_SIZE]
    );
    for (const job of rows) {
      try {
        const result = await withTimeout(
          gmailApi.sendViaGmailApi({
            to: job.recipient_email,
            toName: job.recipient_name,
            subject: job.subject,
            html: job.html_body,
            text: job.text_body,
          }),
          SEND_TIMEOUT_MS,
          'Gmail send'
        );
        if (result && result.success) {
          await markSent(job.id, (job.attempts || 0) + 1);
        } else {
          await markFailure(job, (result && result.error) || 'unknown send error');
        }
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
  if (!gmailApi.isConfigured()) {
    console.log('[emailWorker] Gmail API not configured; worker idle');
    return;
  }
  timer = setInterval(processBatch, POLL_INTERVAL_MS);
  if (timer.unref) timer.unref();
  console.log('[emailWorker] started, interval 60s');
}

module.exports = { startEmailWorker, processBatch };
