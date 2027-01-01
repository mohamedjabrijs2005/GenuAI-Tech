'use strict';

// Force production mode so the exported mutationLimiter runs with its real 60/15min limit
// (rateLimiter.js uses a noop limiter when NODE_ENV === 'test').
process.env.NODE_ENV = 'production';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { mutationLimiter, userOrIpKeyGenerator } = require('../src/middleware/rateLimiter');

function postJson(baseUrl, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: raw }));
      }
    );
    req.on('error', reject);
    req.end('{}');
  });
}

describe('mutationLimiter (60 / 15 min per authenticated user ID, IP fallback)', () => {
  let server;
  let baseUrl;

  before(async () => {
    const app = express();
    // Simulate authenticate middleware setting req.user before mutationLimiter (matches routes/skillClaims.js)
    app.post(
      '/api/candidate/skill-claims/evidence',
      (req, res, next) => {
        const uid = req.headers['x-test-user-id'];
        if (!uid) return res.status(401).json({ error: 'Unauthorized: No token provided' });
        req.user = { id: String(uid) };
        next();
      },
      mutationLimiter,
      (req, res) => res.status(200).json({ ok: true, userId: req.user.id })
    );

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('userOrIpKeyGenerator uses req.user.id when present and falls back to IP', () => {
    assert.equal(
      userOrIpKeyGenerator({ user: { id: 'cand-user-1' }, ip: '203.0.113.10' }),
      'user:cand-user-1'
    );
    const fallback = userOrIpKeyGenerator({ ip: '203.0.113.10' });
    assert.ok(fallback && !fallback.startsWith('user:'));
    assert.equal(fallback.includes('203.0.113.10'), true);
  });

  test('61st authenticated evidence submit from user 1 returns 429 with Retry-After header', async () => {
    const user1Headers = { 'x-test-user-id': 'rate-test-user-1' };
    for (let i = 1; i <= 60; i += 1) {
      const res = await postJson(baseUrl, '/api/candidate/skill-claims/evidence', user1Headers);
      assert.equal(res.status, 200, `Expected request ${i} to succeed with 200, got ${res.status}`);
    }

    const blocked = await postJson(baseUrl, '/api/candidate/skill-claims/evidence', user1Headers);
    assert.equal(blocked.status, 429);
    const retryAfter = blocked.headers['retry-after'];
    assert.ok(retryAfter !== undefined && Number(retryAfter) > 0, `Expected positive Retry-After header, got ${retryAfter}`);
  });

  test('Different authenticated user on the same IP is NOT blocked after user 1 is throttled', async () => {
    const user2Headers = { 'x-test-user-id': 'rate-test-user-2' };
    const res = await postJson(baseUrl, '/api/candidate/skill-claims/evidence', user2Headers);
    assert.equal(res.status, 200);
    const parsed = JSON.parse(res.body);
    assert.equal(parsed.userId, 'rate-test-user-2');
  });
});
