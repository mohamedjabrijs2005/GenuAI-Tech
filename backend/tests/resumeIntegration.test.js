process.env.NODE_ENV = 'test';
require('dotenv').config({ path: require('path').join(__dirname, '../.env.test'), override: true });

const EXPECTED_TEST_HOST = 'db.voyswlbjvyfkzjxlhosb.supabase.co';
const actualHost = new URL(process.env.DATABASE_URL || 'http://missing').hostname;
if (actualHost !== EXPECTED_TEST_HOST) {
  throw new Error(`Integration tests refuse to run on "${actualHost}". Expected ${EXPECTED_TEST_HOST}.`);
}

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
// App modules are required below this line only.
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const pool = require('../src/database/pool');
const app = require('../src/server');

const RUN = crypto.randomBytes(4).toString('hex');
const PREFIX = `day5test_${RUN}`;
const emailFor = (n) => `${PREFIX}_${n}@example.com`;

let server, baseUrl;

function signToken(user) {
  return jwt.sign(
    { userId: user.id, role: user.role, tokenVersion: user.token_version },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

function requestJson(method, urlPath, { token = null, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(new URL(urlPath, baseUrl), {
      method,
      agent: false,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        let data = null;
        try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
        resolve({ status: res.statusCode, data });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

// Creates a verified candidate user plus its candidates row, using the run prefix.
async function createCandidate(n) {
  const email = emailFor(n);
  const u = await pool.query(
    `INSERT INTO users (email, password_hash, first_name, last_name, role, is_active, email_verified, token_version)
     VALUES ($1, 'test-hash', 'Test', $2, 'CANDIDATE', TRUE, TRUE, 0)
     RETURNING id, email, role, token_version`,
    [email, `User${n}`]
  );
  const user = u.rows[0];
  const cand = await pool.query(
    `INSERT INTO candidates (email, first_name, last_name, phone)
     VALUES ($1, 'Test', $2, '—')
     RETURNING id`,
    [email, `User${n}`]
  );
  return { ...user, candidateId: cand.rows[0].id, token: signToken(user) };
}

// Cleanup only rows for this run's prefix. Order respects foreign keys.
async function cleanupRun() {
  const like = `${PREFIX}%`;
  await pool.query(`DELETE FROM skill_claims WHERE candidate_id IN (SELECT c.id FROM candidates c WHERE c.email LIKE $1)`, [like]).catch(() => {});
  await pool.query(`DELETE FROM parsed_resumes WHERE candidate_id IN (SELECT c.id FROM candidates c WHERE c.email LIKE $1)`, [like]).catch(() => {});
  await pool.query(`DELETE FROM resumes WHERE candidate_id IN (SELECT c.id FROM candidates c WHERE c.email LIKE $1)`, [like]).catch(() => {});
  await pool.query(`DELETE FROM candidates WHERE email LIKE $1`, [like]).catch(() => {});
  await pool.query(`DELETE FROM users WHERE email LIKE $1`, [like]).catch(() => {});
}

// Valid PDF bytes from local test fixture, with a unique trailing comment per tag so SHA-256 differs.
const SAMPLE_PDF_BUF = fs.readFileSync(path.join(__dirname, 'fixtures/valid.pdf'));
function pdfBase64(tag) {
  const suffix = Buffer.from(`\n% ${tag}-${RUN}\n`, 'utf8');
  return Buffer.concat([SAMPLE_PDF_BUF, suffix]).toString('base64');
}

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  await cleanupRun();
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

describe('test DB isolation guard', () => {
  test('pool connects to isolated test database', async () => {
    const { rows } = await pool.query('SELECT 1 AS ok');
    assert.equal(rows[0].ok, 1);
    assert.equal(new URL(process.env.DATABASE_URL).hostname, EXPECTED_TEST_HOST);
  });
});

// ---------- Group 3: skill confirmation ----------
describe('skill confirmation', () => {
  test('GET then POST subset then GET: injected skill dropped, flags set', async () => {
    const c = await createCandidate('skills1');
    const up = await requestJson('POST', '/api/candidate/resumes/upload', {
      token: c.token,
      body: { fileName: 'skills.pdf', mimeType: 'application/pdf', fileBase64: pdfBase64('skills1') },
    });
    assert.equal(up.status, 201);
    const resumeId = up.data.resume.id;

    // Ensure at least 2 suggested skills exist on parsed_resumes for subset testing
    await pool.query(
      `UPDATE parsed_resumes SET extracted_skills = '["React", "SQL"]'::jsonb WHERE resume_id = $1`,
      [resumeId]
    );

    const beforeRes = await requestJson('GET', `/api/candidate/resumes/${resumeId}/skills`, { token: c.token });
    assert.equal(beforeRes.status, 200);
    assert.equal(beforeRes.data.isConfirmed, false);
    const suggested = beforeRes.data.suggested;
    assert.ok(suggested.length >= 2, 'need at least two suggested skills to test a subset');

    const subset = [suggested[0], 'InjectedSkill'];
    const postRes = await requestJson('POST', `/api/candidate/resumes/${resumeId}/skills/confirm`, {
      token: c.token,
      body: { confirmed: subset },
    });
    assert.equal(postRes.status, 200);
    assert.deepEqual(postRes.data.confirmed, [suggested[0]]);

    const afterRes = await requestJson('GET', `/api/candidate/resumes/${resumeId}/skills`, { token: c.token });
    assert.equal(afterRes.data.isConfirmed, true);
    assert.deepEqual(afterRes.data.confirmed, [suggested[0]]);
  });

  test('uncheck then recheck keeps one skill_claims row per skill', async () => {
    const c = await createCandidate('skills2');
    const up = await requestJson('POST', '/api/candidate/resumes/upload', {
      token: c.token,
      body: { fileName: 'skills2.pdf', mimeType: 'application/pdf', fileBase64: pdfBase64('skills2') },
    });
    assert.equal(up.status, 201);
    const resumeId = up.data.resume.id;

    await pool.query(
      `UPDATE parsed_resumes SET extracted_skills = '["React", "SQL"]'::jsonb WHERE resume_id = $1`,
      [resumeId]
    );
    await pool.query(
      `INSERT INTO skill_claims (candidate_id, skill_name, source, confirmed_by_candidate)
       VALUES ($1, 'React', 'resume', FALSE)
       ON CONFLICT DO NOTHING`,
      [c.candidateId]
    );

    const { suggested } = (await requestJson('GET', `/api/candidate/resumes/${resumeId}/skills`, { token: c.token })).data;
    const skill = suggested[0];

    await requestJson('POST', `/api/candidate/resumes/${resumeId}/skills/confirm`, { token: c.token, body: { confirmed: [skill] } });
    await requestJson('POST', `/api/candidate/resumes/${resumeId}/skills/confirm`, { token: c.token, body: { confirmed: [] } });
    await requestJson('POST', `/api/candidate/resumes/${resumeId}/skills/confirm`, { token: c.token, body: { confirmed: [skill] } });

    const rows = await pool.query(
      `SELECT COUNT(*)::int AS n, BOOL_AND(confirmed_by_candidate) AS ok, BOOL_OR(withdrawn_at IS NOT NULL) AS withdrawn
         FROM skill_claims WHERE candidate_id = $1 AND skill_name = $2`,
      [c.candidateId, skill]
    );
    assert.equal(rows.rows[0].n, 1, 'exactly one row per skill');
    assert.equal(rows.rows[0].ok, true);
    assert.equal(rows.rows[0].withdrawn, false);
  });
});

// ---------- Group 4: resume integrity ----------
describe('resume upload integrity', () => {
  test('same file on a second account is blocked with 409', async () => {
    const a = await createCandidate('resA');
    const b = await createCandidate('resB');
    const file = pdfBase64('shared-file');

    const first = await requestJson('POST', '/api/candidate/resumes/upload', {
      token: a.token,
      body: { fileName: 'shared.pdf', mimeType: 'application/pdf', fileBase64: file },
    });
    assert.equal(first.status, 201);

    const second = await requestJson('POST', '/api/candidate/resumes/upload', {
      token: b.token,
      body: { fileName: 'shared.pdf', mimeType: 'application/pdf', fileBase64: file },
    });
    assert.equal(second.status, 409);
    assert.equal(second.data.code, 'RESUME_UPLOAD_ERROR');
  });

  test('replacing the resume makes the old one non-primary', async () => {
    const c = await createCandidate('resC');
    const fileA = await requestJson('POST', '/api/candidate/resumes/upload', {
      token: c.token,
      body: { fileName: 'A.pdf', mimeType: 'application/pdf', fileBase64: pdfBase64('A') },
    });
    assert.equal(fileA.status, 201);

    const fileB = await requestJson('POST', '/api/candidate/resumes/upload', {
      token: c.token,
      body: { fileName: 'B.pdf', mimeType: 'application/pdf', fileBase64: pdfBase64('B') },
    });
    assert.equal(fileB.status, 201);

    const rows = await pool.query(
      `SELECT file_name, is_primary FROM resumes WHERE candidate_id = $1 ORDER BY file_name`,
      [c.candidateId]
    );
    const byName = Object.fromEntries(rows.rows.map((r) => [r.file_name, r.is_primary]));
    assert.equal(byName['A.pdf'], false);
    assert.equal(byName['B.pdf'], true);
  });
});
