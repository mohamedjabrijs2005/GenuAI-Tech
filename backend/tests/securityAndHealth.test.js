process.env.NODE_ENV = 'test';
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/genuai_test';
}
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'test_jwt_secret_key_for_unit_tests_only_32_chars';
}
if (!process.env.FRONTEND_URL) {
  process.env.FRONTEND_URL = 'https://genuai-technologies.vercel.app/';
}

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const pool = require('../src/database/pool');
const app = require('../src/server');

function getJson(baseUrl, reqPath) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    http
      .get(url, { agent: false }, (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let data = null;
          try {
            data = raw ? JSON.parse(raw) : null;
          } catch {
            data = raw;
          }
          resolve({ status: res.statusCode, data });
        });
      })
      .on('error', reject);
  });
}

describe('Security, Health Check, Startup Guards & CORS', () => {
  let server;
  let baseUrl;

  before(async () => {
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
    await pool.end().catch(() => {});
  });

  test('GET /api/health returns 200 with only status and db publicly (details gated by HEALTH_DETAIL_TOKEN)', async () => {
    const originalQuery = pool.query.bind(pool);
    const originalToken = process.env.HEALTH_DETAIL_TOKEN;
    process.env.HEALTH_DETAIL_TOKEN = 'test-health-detail-token-123';
    pool.query = async () => ({ rows: [{ '?column?': 1 }] });

    try {
      const res = await getJson(baseUrl, '/api/health');
      assert.equal(res.status, 200);
      assert.equal(res.data.status, 'ok');
      assert.equal(res.data.db, 'ok');
      assert.equal(res.data.commit, undefined);
      assert.equal(res.data.migrationVersion, undefined);
      assert.equal(res.data.environment, undefined);
      assert.equal(res.data.databaseError, undefined);
      const serialized = JSON.stringify(res.data);
      assert.equal(serialized.includes(process.env.DATABASE_URL), false);
      assert.equal(serialized.includes(process.env.JWT_SECRET), false);
    } finally {
      pool.query = originalQuery;
      if (originalToken === undefined) delete process.env.HEALTH_DETAIL_TOKEN;
      else process.env.HEALTH_DETAIL_TOKEN = originalToken;
    }
  });

  test('GET /api/health returns 200 with db: "down" when DB query times out (3s)', async () => {
    const originalQuery = pool.query.bind(pool);
    pool.query = () => new Promise(() => {});

    const startedAt = Date.now();
    try {
      const res = await getJson(baseUrl, '/api/health');
      const elapsedMs = Date.now() - startedAt;
      assert.equal(res.status, 200);
      assert.equal(res.data.status, 'ok');
      assert.equal(res.data.db, 'down');
      assert.ok(elapsedMs >= 2900 && elapsedMs < 4500, `Expected ~3s timeout, got ${elapsedMs}ms`);
    } finally {
      pool.query = originalQuery;
    }
  });

  test('Server refuses to start in production with a short JWT_SECRET (< 32 chars)', () => {
    const childEnv = {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/genuai_test',
      FRONTEND_URL: 'https://genuai-technologies.vercel.app',
      APP_URL: 'https://genuai-backend.onrender.com',
      JWT_SECRET: 'short-jwt-secret',
    };

    const result = spawnSync(process.execPath, ['src/server.js'], {
      cwd: path.join(__dirname, '..'),
      env: childEnv,
      encoding: 'utf8',
      timeout: 5000,
    });

    assert.notEqual(result.status, 0);
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    assert.match(output, /JWT_SECRET.*32/);
  });

  test('Server refuses to start when DATABASE_URL is missing', () => {
    // env.js intentionally fails fast on missing DATABASE_URL only when NODE_ENV === 'production'
    // (development logs a warning for preview-safe local boot). Supplying the other production-required
    // variables isolates DATABASE_URL as the sole failing startup guard.
    const childEnv = {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_URL: '',
      JWT_SECRET: 'test_jwt_secret_key_for_unit_tests_only_32_chars',
      FRONTEND_URL: 'https://genuai-technologies.vercel.app',
      APP_URL: 'https://genuai-backend.onrender.com',
    };

    const result = spawnSync(process.execPath, ['src/server.js'], {
      cwd: path.join(__dirname, '..'),
      env: childEnv,
      encoding: 'utf8',
      timeout: 5000,
    });

    assert.notEqual(result.status, 0);
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    assert.match(output, /DATABASE_URL/);
  });

  test('CORS isOriginAllowed allows only FRONTEND_URL and localhost:3000 (handling trailing slashes)', () => {
    assert.equal(app.isOriginAllowed('https://genuai-technologies.vercel.app'), true);
    assert.equal(app.isOriginAllowed('https://genuai-technologies.vercel.app/'), true);
    assert.equal(app.isOriginAllowed('http://localhost:3000'), true);
    assert.equal(app.isOriginAllowed('http://localhost:3000/'), true);
    assert.equal(app.isOriginAllowed('https://random-preview.vercel.app'), false);
    assert.equal(app.isOriginAllowed('https://malicious-site.example.com'), false);
  });
});
