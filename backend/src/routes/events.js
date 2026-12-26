const express = require('express');
const pool = require('../database/pool');
const { authenticate } = require('../middleware/auth');
const { sseLimiter } = require('../middleware/rateLimiter');
const realtime = require('../services/realtimeService');

const router = express.Router();

/**
 * GET /api/events/stream
 * Authenticated Server-Sent Events stream.
 * Uses Authorization: Bearer <token> header (never query-string tokens).
 */
router.get('/stream', sseLimiter, authenticate, async (req, res) => {
  const userId = req.user.id;
  const role = String(req.user.role || '').toUpperCase();
  const companyId = req.companyMembership && req.companyMembership.is_active !== false
    ? req.companyMembership.company_id
    : null;

  let candidateId = null;
  if (role === 'CANDIDATE' || role === 'APPLICANT' || role === 'USER') {
    try {
      const cRes = await pool.query(
        'SELECT id FROM candidates WHERE LOWER(email) = LOWER($1) LIMIT 1',
        [req.user.email]
      );
      if (cRes.rowCount > 0) {
        candidateId = cRes.rows[0].id;
      }
    } catch (_) {
      candidateId = null;
    }
  }

  // Standard SSE headers (prevent proxy/Next.js buffering)
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  // Advise client reconnection delay (ms)
  res.write('retry: 3000\n\n');

  const subscription = realtime.registerClient({
    write: (chunk) => {
      if (res.writableEnded || res.destroyed) throw new Error('Stream closed');
      res.write(chunk);
    },
    end: () => {
      try { res.end(); } catch (_) {}
    },
    userId,
    role,
    companyId,
    candidateId,
  });

  const cleanup = () => {
    subscription.unsubscribe();
  };

  req.on('close', cleanup);
  req.on('aborted', cleanup);
  res.on('close', cleanup);
  res.on('error', cleanup);
});

module.exports = router;
