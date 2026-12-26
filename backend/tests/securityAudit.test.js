const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../src/database/pool');
const resumeService = require('../src/services/resumeService');
const { router: evidenceRouter } = require('../src/routes/evidence');
const integrityRouter = require('../src/routes/integrity');
const interviewsRouter = require('../src/routes/interviews');
const reportsRouter = require('../src/routes/reports');
const readinessRouter = require('../src/routes/readiness');
const { router: resumesRouter } = require('../src/routes/resumes');
const skillVerificationService = require('../src/services/skillVerificationService');
const evidenceService = require('../src/services/evidenceService');
const shortlistService = require('../src/services/shortlistService');
const skillProofService = require('../src/services/skillProofService');
const jwt = require('jsonwebtoken');
const authCookies = require('../src/utils/authCookies');
const { authenticate } = require('../src/middleware/auth');
const authRouter = require('../src/routes/auth');

function findRouteHandler(router, method, path) {
  const layer = router.stack.find(
    (l) => l.route && l.route.path === path && l.route.methods[method.toLowerCase()]
  );
  assert.ok(layer, `Route ${method.toUpperCase()} ${path} not found`);
  // Return the last handler (skipping middleware like validators/rate limiters)
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

function makeMockRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  let ended = false;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
    get ended() { return ended; },
    setHeader(name, value) { headers[String(name).toLowerCase()] = value; },
    append(name, value) {
      const key = String(name).toLowerCase();
      if (!headers[key]) headers[key] = [value];
      else if (Array.isArray(headers[key])) headers[key].push(value);
      else headers[key] = [String(headers[key]), value];
    },
    getHeader(name) { return headers[String(name).toLowerCase()]; },
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; ended = true; return this; },
    send(payload) { body = payload; ended = true; return this; },
  };
}

function makeCompanyReq({ params = {}, body = {}, query = {}, companyId = 'company-a', userId = 'user-a', role = 'COMPANY_OWNER' } = {}) {
  return {
    params,
    body,
    query,
    ip: '127.0.0.1',
    user: { id: userId, email: 'owner@companya.test', first_name: 'Alice', last_name: 'Owner', role },
    companyMembership: { company_id: companyId, member_role: role, is_active: true },
  };
}

describe('Security Audit — Cross-Tenant Authorization & IDOR Prevention', () => {
  const origQuery = pool.query;
  const origConnect = pool.connect;

  afterEach(() => {
    pool.query = origQuery;
    pool.connect = origConnect;
  });

  it('blocks POST /api/evidence/review/:appId for another company application (404)', async () => {
    const queries = [];
    pool.connect = async () => ({
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
        if (sql.includes('FROM applications WHERE id = $1 AND company_id = $2')) {
          return { rows: [], rowCount: 0 };
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
      release() {},
    });

    const handler = findRouteHandler(evidenceRouter, 'post', '/review/:appId');
    const res = makeMockRes();
    await handler(
      makeCompanyReq({
        params: { appId: 'app-belonging-to-company-b' },
        body: { summary: 'Injected review' },
        companyId: 'company-a',
      }),
      res
    );

    assert.equal(res.statusCode, 404);
    assert.ok(queries.some((q) => q.sql.includes('ROLLBACK')));
    assert.ok(!queries.some((q) => q.sql.includes('INSERT INTO recruiter_reviews')));
  });

  it('blocks POST /api/evidence/versions for another company roleId (404)', async () => {
    const queries = [];
    pool.connect = async () => ({
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
        if (sql.includes('FROM company_roles WHERE id = $1 AND company_id = $2')) {
          return { rows: [], rowCount: 0 };
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
      release() {},
    });

    const handler = findRouteHandler(evidenceRouter, 'post', '/versions');
    const res = makeMockRes();
    await handler(
      makeCompanyReq({
        body: { roleId: 'role-company-b', changeSummary: 'Unauthorized version' },
        companyId: 'company-a',
      }),
      res
    );

    assert.equal(res.statusCode, 404);
    assert.ok(!queries.some((q) => q.sql.includes('INSERT INTO vacancy_versions')));
  });

  it('blocks POST /api/integrity for another company application (404)', async () => {
    const queries = [];
    pool.query = async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('FROM applications WHERE id = $1 AND company_id = $2')) {
        return { rows: [], rowCount: 0 };
      }
      throw new Error(`Unexpected query: ${sql}`);
    };

    const handler = findRouteHandler(integrityRouter, 'post', '/');
    const res = makeMockRes();
    await handler(
      makeCompanyReq({
        body: { applicationId: 'app-company-b', signalType: 'TAB_SWITCH', severity: 'High' },
        companyId: 'company-a',
      }),
      res
    );

    assert.equal(res.statusCode, 404);
    assert.ok(!queries.some((q) => q.sql.includes('INSERT INTO integrity_signals')));
  });

  it('blocks POST /api/integrity when assessmentResultId does not match application (404)', async () => {
    const queries = [];
    pool.query = async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('FROM applications WHERE id = $1 AND company_id = $2')) {
        return { rows: [{ id: 'app-company-a' }], rowCount: 1 };
      }
      if (sql.includes('FROM assessment_results WHERE id = $1 AND application_id = $2')) {
        return { rows: [], rowCount: 0 };
      }
      throw new Error(`Unexpected query: ${sql}`);
    };

    const handler = findRouteHandler(integrityRouter, 'post', '/');
    const res = makeMockRes();
    await handler(
      makeCompanyReq({
        body: { applicationId: 'app-company-a', assessmentResultId: 'foreign-ar', signalType: 'COPY_PASTE' },
        companyId: 'company-a',
      }),
      res
    );

    assert.equal(res.statusCode, 404);
    assert.ok(!queries.some((q) => q.sql.includes('INSERT INTO integrity_signals')));
  });
});

describe('Security Audit — PRIVATE & WITHDRAWN Evidence Isolation', () => {
  const origQuery = pool.query;
  const origConnect = pool.connect;

  afterEach(() => {
    pool.query = origQuery;
    pool.connect = origConnect;
  });

  it('PATCH /api/evidence/:evidenceId blocks company edits to PRIVATE evidence (403)', async () => {
    const queries = [];
    pool.connect = async () => ({
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
        if (sql.includes('FROM evidence ev')) {
          return {
            rows: [{ id: 'ev-priv', app_company_id: 'company-a', visibility: 'PRIVATE', review_status: 'SUBMITTED' }],
            rowCount: 1,
          };
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
      release() {},
    });

    const handler = findRouteHandler(evidenceRouter, 'patch', '/:evidenceId');
    const res = makeMockRes();
    await handler(
      makeCompanyReq({
        params: { evidenceId: 'ev-priv' },
        body: { status: 'Supporting' },
      }),
      res
    );

    assert.equal(res.statusCode, 403);
    assert.ok(!queries.some((q) => q.sql.includes('UPDATE evidence')));
  });

  it('PATCH /api/evidence/:evidenceId writes an audit_logs entry on valid update', async () => {
    const queries = [];
    pool.connect = async () => ({
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
        if (sql.includes('FROM evidence ev') && sql.includes('JOIN applications a')) {
          return {
            rows: [{
              id: 'ev-1',
              application_id: 'app-1',
              vacancy_version_id: 'vv-1',
              app_company_id: 'company-a',
              visibility: 'SHARED',
              review_status: 'SUBMITTED',
              status: 'Pending',
              source_type: 'Portfolio',
              notes: null,
            }],
            rowCount: 1,
          };
        }
        if (sql.includes('UPDATE evidence SET')) {
          return {
            rows: [{
              id: 'ev-1',
              application_id: 'app-1',
              status: 'Supporting',
              source_type: 'Portfolio',
              notes: 'Verified',
            }],
            rowCount: 1,
          };
        }
        if (sql.includes('INSERT INTO audit_logs')) return { rows: [], rowCount: 1 };
        if (sql.includes('SELECT ev.status FROM evidence ev')) return { rows: [{ status: 'Supporting' }], rowCount: 1 };
        if (sql.includes('INSERT INTO evidence_coverage')) return { rows: [], rowCount: 1 };
        throw new Error(`Unexpected query: ${sql}`);
      },
      release() {},
    });

    const handler = findRouteHandler(evidenceRouter, 'patch', '/:evidenceId');
    const res = makeMockRes();
    await handler(
      makeCompanyReq({
        params: { evidenceId: 'ev-1' },
        body: { status: 'Supporting', notes: 'Verified' },
      }),
      res
    );

    assert.equal(res.statusCode, 200);
    assert.ok(queries.some((q) => q.sql.includes('INSERT INTO audit_logs')));
    assert.ok(queries.some((q) => q.sql.includes("visibility, 'SHARED') != 'PRIVATE'")));
  });

  it('readiness target detail query explicitly excludes PRIVATE and WITHDRAWN evidence', async () => {
    const queries = [];
    pool.query = async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('FROM company_roles cr')) return { rows: [{ id: 'vac-1', title: 'Engineer' }], rowCount: 1 };
      if (sql.includes('FROM targets t')) return { rows: [{ target_id: 'tgt-1', candidate_id: 'cand-1', company_id: 'company-a' }], rowCount: 1 };
      if (sql.includes('FROM requirements r')) return { rows: [], rowCount: 0 };
      if (sql.includes('FROM evidence')) return { rows: [], rowCount: 0 };
      if (sql.includes('FROM assessment_attempts')) return { rows: [], rowCount: 0 };
      if (sql.includes('FROM practice_attempts')) return { rows: [{ total_attempts: 0, completed_sets: 0, best_score: null }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    };

    const handler = findRouteHandler(readinessRouter, 'get', '/:vacancyId/candidates/:targetId');
    const res = makeMockRes();
    await handler(
      makeCompanyReq({
        params: {
          vacancyId: '11111111-1111-4111-8111-111111111111',
          targetId: '22222222-2222-4222-8222-222222222222',
        },
      }),
      res
    );

    assert.equal(res.statusCode, 200);
    const evQuery = queries.find((q) => q.sql.includes('FROM evidence'));
    assert.ok(evQuery, 'Expected evidence query');
    assert.ok(evQuery.sql.includes("COALESCE(visibility, 'SHARED') != 'PRIVATE'"));
    assert.ok(evQuery.sql.includes("COALESCE(review_status, 'SUBMITTED') != 'WITHDRAWN'"));
    const practiceQuery = queries.find((q) => q.sql.includes('FROM practice_attempts'));
    assert.ok(practiceQuery.sql.includes('WHERE target_id = $1'));
    assert.ok(!practiceQuery.sql.includes('candidate_id = $2'));
  });

  it('recomputeTargetCoverage, shortlistService, and computeTargetSkillProof exclude PRIVATE evidence in SQL', async () => {
    const executed = [];
    const mockDb = {
      async query(sql) {
        executed.push(sql);
        if (sql.includes('FROM targets t')) return { rows: [{ id: 't1', candidate_id: 'c1', company_id: 'co1', vacancy_id: 'v1', vacancy_version_id: 'vv1' }], rowCount: 1 };
        if (sql.includes('FROM targets WHERE id = $1')) return { rows: [{ id: 't1', candidate_id: 'c1', company_id: 'co1', vacancy_id: 'v1' }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
    };
    pool.query = async (sql) => {
      executed.push(sql);
      if (sql.includes('FROM company_roles cr')) return { rows: [{ id: 'v1', title: 'Role', company_id: 'co1', status: 'PUBLISHED' }], rowCount: 1 };
      if (sql.includes('FROM targets t')) return { rows: [{ id: 't1', candidate_id: 'c1', status: 'ACTIVE' }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    };

    await evidenceService.recomputeTargetCoverage(mockDb, 't1');
    await skillProofService.computeTargetSkillProof(mockDb, 't1');
    await shortlistService.getExplainableShortlist('v1', 'co1');

    const evSqls = executed.filter((s) => s.includes('FROM evidence'));
    assert.equal(evSqls.length, 3);
    for (const s of evSqls) {
      assert.ok(s.includes("visibility, 'SHARED') != 'PRIVATE'"), `Missing PRIVATE filter in SQL: ${s}`);
    }
  });

  it('readiness evidence review blocks PRIVATE evidence (403) and WITHDRAWN evidence (409)', async () => {
    const handler = findRouteHandler(readinessRouter, 'post', '/:vacancyId/candidates/:targetId/evidence/:evidenceId/review');

    // PRIVATE
    pool.connect = async () => ({
      async query(sql) {
        if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
        if (sql.includes('FROM targets t')) return { rows: [{ id: 't1', candidate_id: 'c1' }], rowCount: 1 };
        if (sql.includes('FROM evidence')) {
          return { rows: [{ id: 'e1', visibility: 'PRIVATE', review_status: 'SUBMITTED', evidence_type: 'GITHUB_REPO' }], rowCount: 1 };
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
      release() {},
    });
    const res1 = makeMockRes();
    await handler(makeCompanyReq({ params: { vacancyId: 'v1', targetId: 't1', evidenceId: 'e1' }, body: { reviewStatus: 'ACCEPTED' } }), res1);
    assert.equal(res1.statusCode, 403);

    // WITHDRAWN
    pool.connect = async () => ({
      async query(sql) {
        if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
        if (sql.includes('FROM targets t')) return { rows: [{ id: 't1', candidate_id: 'c1' }], rowCount: 1 };
        if (sql.includes('FROM evidence')) {
          return { rows: [{ id: 'e2', visibility: 'SHARED', review_status: 'WITHDRAWN', evidence_type: 'GITHUB_REPO' }], rowCount: 1 };
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
      release() {},
    });
    const res2 = makeMockRes();
    await handler(makeCompanyReq({ params: { vacancyId: 'v1', targetId: 't1', evidenceId: 'e2' }, body: { reviewStatus: 'ACCEPTED' } }), res2);
    assert.equal(res2.statusCode, 409);
  });
});

describe('Security Audit — Appeal Atomicity & Privacy', () => {
  const origConnect = pool.connect;

  afterEach(() => {
    pool.connect = origConnect;
  });

  it('rejects company resolving an appeal tied to PRIVATE evidence (403) without modifying appeal', async () => {
    const queries = [];
    pool.connect = async () => ({
      async query(sql) {
        queries.push(sql);
        if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
        if (sql.includes('FROM skill_verification_appeals a')) {
          return {
            rows: [{
              id: 'ap-1',
              evidence_id: 'ev-priv',
              company_id: 'company-a',
              candidate_id: 'cand-1',
              status: 'OPEN',
              visibility: 'PRIVATE',
              evidence_type: 'GITHUB_REPO',
              review_status: 'REJECTED',
            }],
            rowCount: 1,
          };
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
      release() {},
    });

    await assert.rejects(
      () => skillVerificationService.resolveVerificationAppeal(
        'ap-1',
        { id: 'u1', role: 'COMPANY_OWNER', email: 'o@a.test' },
        { companyMembership: { company_id: 'company-a', member_role: 'COMPANY_OWNER' }, decision: 'REVERSED', resolutionNote: 'Looks good now' }
      ),
      (err) => err.statusCode === 403 && err.code === 'PRIVATE_EVIDENCE'
    );
    assert.ok(!queries.some((q) => q.includes('UPDATE skill_verification_appeals')));
  });

  it('rolls back appeal update atomically if reversing non-verifiable evidence fails', async () => {
    const queries = [];
    pool.connect = async () => ({
      async query(sql) {
        queries.push(sql);
        if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
        if (sql.includes('FROM skill_verification_appeals a')) {
          return {
            rows: [{
              id: 'ap-2',
              evidence_id: 'ev-self',
              company_id: 'company-a',
              candidate_id: 'cand-1',
              status: 'OPEN',
              visibility: 'SHARED',
              evidence_type: 'SELF_CLAIM',
              review_status: 'REJECTED',
            }],
            rowCount: 1,
          };
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
      release() {},
    });

    await assert.rejects(
      () => skillVerificationService.resolveVerificationAppeal(
        'ap-2',
        { id: 'u1', role: 'COMPANY_OWNER', email: 'o@a.test' },
        { companyMembership: { company_id: 'company-a', member_role: 'COMPANY_OWNER' }, decision: 'REVERSED', resolutionNote: 'Reverse claim' }
      ),
      (err) => err.statusCode === 400 && err.code === 'SELF_CLAIM_NOT_VERIFIABLE'
    );
    assert.ok(queries.includes('ROLLBACK'));
    assert.ok(!queries.some((q) => q.includes('COMMIT')));
    assert.ok(!queries.some((q) => q.includes('UPDATE skill_verification_appeals')));
  });
});

describe('Security Audit — Input Validation, Reports Bounds & File Upload Security', () => {
  const origQuery = pool.query;

  afterEach(() => {
    pool.query = origQuery;
  });

  it('validates PDF/DOCX magic bytes and rejects disguised files', () => {
    const fakePdf = Buffer.from('<script>alert(1)</script>');
    const realPdf = Buffer.from('%PDF-1.7\n...');
    const realDocx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const fakeDocx = Buffer.from('not-a-zip-archive');

    assert.equal(resumeService.hasValidMagicBytes(fakePdf, 'resume.pdf', 'application/pdf'), false);
    assert.equal(resumeService.hasValidMagicBytes(realPdf, 'resume.pdf', 'application/pdf'), true);
    assert.equal(resumeService.hasValidMagicBytes(fakeDocx, 'resume.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), false);
    assert.equal(resumeService.hasValidMagicBytes(realDocx, 'resume.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), true);
  });

  it('sanitizes traversal, quotes, and CRLF characters from filenames', () => {
    assert.equal(
      resumeService.sanitizeFileName('../../etc/passwd\r\nX-Injected: true".pdf'),
      'passwdX-Injected true.pdf'
    );
    assert.equal(
      resumeService.sanitizeFileName('C:\\fakepath\\alice_cv.docx'),
      'alice_cv.docx'
    );
  });

  it('sets X-Content-Type-Options: nosniff, safe MIME fallback, and sanitized filename on resume download', async () => {
    pool.query = async () => ({
      rows: [{
        id: '11111111-1111-4111-8111-111111111111',
        file_name: '../bad"\r\nname.pdf',
        mime_type: 'text/html',
        file_data: Buffer.from('%PDF-1.4'),
      }],
      rowCount: 1,
    });

    const handler = findRouteHandler(resumesRouter, 'get', '/:id/download');
    const res = makeMockRes();
    await handler({ params: { id: '11111111-1111-4111-8111-111111111111' }, candidateId: 'cand-1' }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.getHeader('content-type'), 'application/octet-stream');
    assert.equal(res.getHeader('x-content-type-options'), 'nosniff');
    assert.equal(res.getHeader('content-disposition'), 'attachment; filename="badname.pdf"');
  });

  it('clamps audit log limit/offset bounds and rejects NaN pagination', async () => {
    let auditParams = null;
    pool.query = async (sql, params) => {
      if (sql.includes('FROM audit_logs al')) {
        auditParams = params;
        return { rows: [], rowCount: 0 };
      }
      return { rows: [{ count: '0' }], rowCount: 1 };
    };

    const handler = findRouteHandler(reportsRouter, 'get', '/audit');
    const res = makeMockRes();
    await handler(makeCompanyReq({ query: { limit: '999999', offset: '-50' } }), res);

    assert.equal(res.statusCode, 200);
    assert.equal(auditParams[auditParams.length - 2], 200);
    assert.equal(auditParams[auditParams.length - 1], 0);
  });

  it('rejects out-of-range interview feedback scores and invalid status', async () => {
    const handler = findRouteHandler(interviewsRouter, 'patch', '/:id/feedback');

    const resScore = makeMockRes();
    await handler(makeCompanyReq({ params: { id: 'int-1' }, body: { overallScore: 150 } }), resScore);
    assert.equal(resScore.statusCode, 400);

    const resStatus = makeMockRes();
    await handler(makeCompanyReq({ params: { id: 'int-1' }, body: { status: 'ArbitraryStatus' } }), resStatus);
    assert.equal(resStatus.statusCode, 400);
  });
});

describe('Security Audit — HttpOnly Cookie Auth, CSRF Protection & Safe Redirects', () => {
  const origQuery = pool.query;
  const origJwtSecret = process.env.JWT_SECRET;

  afterEach(() => {
    pool.query = origQuery;
    if (origJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = origJwtSecret;
  });

  it('parses cookies safely and tolerates malformed percent-encoding', () => {
    const cookies = authCookies.parseCookies('genuai_session=abc.def.ghi; broken=%E0%A4%A; theme=dark');
    assert.equal(cookies.genuai_session, 'abc.def.ghi');
    assert.equal(cookies.broken, '%E0%A4%A');
    assert.equal(cookies.theme, 'dark');
  });

  it('formats HttpOnly cookies with Secure/SameSite=None/Partitioned in HTTPS and SameSite=Lax in HTTP dev', () => {
    const prodCookie = authCookies.formatSetCookie('genuai_session', 'tok123', { httpOnly: true, maxAgeSeconds: 3600, secure: true });
    assert.ok(prodCookie.includes('HttpOnly'));
    assert.ok(prodCookie.includes('Secure'));
    assert.ok(prodCookie.includes('SameSite=None'));
    assert.ok(prodCookie.includes('Partitioned'));
    assert.ok(prodCookie.includes('Max-Age=3600'));

    const devCookie = authCookies.formatSetCookie('genuai_session', 'tok123', { httpOnly: true, maxAgeSeconds: 3600, secure: false });
    assert.ok(devCookie.includes('HttpOnly'));
    assert.ok(devCookie.includes('SameSite=Lax'));
    assert.ok(!devCookie.includes('Secure'));
  });

  it('prefers Authorization Bearer header and falls back to HttpOnly session cookie', () => {
    const both = authCookies.getSessionTokenFromRequest({
      headers: {
        authorization: 'Bearer header-jwt',
        cookie: 'genuai_session=cookie-jwt',
      },
    });
    assert.deepEqual(both, { token: 'header-jwt', source: 'bearer' });

    const cookieOnly = authCookies.getSessionTokenFromRequest({
      headers: { cookie: 'genuai_session=cookie-jwt' },
    });
    assert.deepEqual(cookieOnly, { token: 'cookie-jwt', source: 'cookie' });
  });

  it('authenticate middleware accepts a valid HttpOnly genuai_session cookie', async () => {
    process.env.JWT_SECRET = 'test-secret-key-with-at-least-32-characters-12345';
    const token = jwt.sign({ userId: 'u-cookie-1', tokenVersion: 2 }, process.env.JWT_SECRET, { expiresIn: '1h' });

    pool.query = async (sql, params) => {
      if (sql.includes('FROM users WHERE id = $1')) {
        assert.deepEqual(params, ['u-cookie-1']);
        return {
          rows: [{
            id: 'u-cookie-1',
            email: 'cookie@test.example',
            first_name: 'Cookie',
            last_name: 'User',
            role: 'CANDIDATE',
            is_active: true,
            email_verified: true,
            token_version: 2,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM company_members cm')) {
        return { rows: [], rowCount: 0 };
      }
      throw new Error(`Unexpected query: ${sql}`);
    };

    const req = { headers: { cookie: `genuai_session=${encodeURIComponent(token)}` } };
    const res = makeMockRes();
    let nextCalled = false;
    await authenticate(req, res, () => { nextCalled = true; });

    assert.equal(nextCalled, true);
    assert.equal(req.user.id, 'u-cookie-1');
    assert.equal(req.authSource, 'cookie');
  });

  it('createCsrfMiddleware enforces double-submit token and Origin allowlist on cookie-authenticated mutations', () => {
    const allowedOrigins = new Set(['https://app.genuai.example']);
    const middleware = authCookies.createCsrfMiddleware((origin) => allowedOrigins.has(origin));
    const validCsrf = 'a'.repeat(64);
    const wrongCsrf = 'b'.repeat(64);

    // Missing CSRF token -> 403
    const resMissing = makeMockRes();
    let called = false;
    middleware({
      method: 'POST',
      headers: {
        origin: 'https://app.genuai.example',
        cookie: `genuai_session=jwt; genuai_csrf=${validCsrf}`,
      },
    }, resMissing, () => { called = true; });
    assert.equal(called, false);
    assert.equal(resMissing.statusCode, 403);
    assert.equal(resMissing.body.code, 'CSRF_TOKEN_INVALID');

    // Mismatched CSRF token -> 403
    const resMismatch = makeMockRes();
    middleware({
      method: 'PATCH',
      headers: {
        origin: 'https://app.genuai.example',
        cookie: `genuai_session=jwt; genuai_csrf=${validCsrf}`,
        'x-csrf-token': wrongCsrf,
      },
    }, resMismatch, () => { called = true; });
    assert.equal(called, false);
    assert.equal(resMismatch.statusCode, 403);
    assert.equal(resMismatch.body.code, 'CSRF_TOKEN_INVALID');

    // Disallowed Origin -> 403
    const resBadOrigin = makeMockRes();
    middleware({
      method: 'DELETE',
      headers: {
        origin: 'https://evil.example',
        cookie: `genuai_session=jwt; genuai_csrf=${validCsrf}`,
        'x-csrf-token': validCsrf,
      },
    }, resBadOrigin, () => { called = true; });
    assert.equal(called, false);
    assert.equal(resBadOrigin.statusCode, 403);
    assert.equal(resBadOrigin.body.code, 'CSRF_ORIGIN_REJECTED');

    // Matching CSRF token + allowed Origin -> allowed
    const resOk = makeMockRes();
    middleware({
      method: 'POST',
      headers: {
        origin: 'https://app.genuai.example',
        cookie: `genuai_session=jwt; genuai_csrf=${validCsrf}`,
        'x-csrf-token': validCsrf,
      },
    }, resOk, () => { called = true; });
    assert.equal(called, true);

    // Safe GET request -> allowed without CSRF header
    called = false;
    middleware({
      method: 'GET',
      headers: { cookie: `genuai_session=jwt; genuai_csrf=${validCsrf}` },
    }, makeMockRes(), () => { called = true; });
    assert.equal(called, true);

    // Bearer header request -> allowed without CSRF header
    called = false;
    middleware({
      method: 'POST',
      headers: {
        authorization: 'Bearer api-jwt',
        cookie: `genuai_session=jwt; genuai_csrf=${validCsrf}`,
      },
    }, makeMockRes(), () => { called = true; });
    assert.equal(called, true);
  });

  it('POST /api/auth/logout increments token_version and clears both session and CSRF cookies', async () => {
    process.env.JWT_SECRET = 'test-secret-key-with-at-least-32-characters-12345';
    const token = jwt.sign({ userId: 'u-logout-1', tokenVersion: 3 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const executed = [];

    pool.query = async (sql, params) => {
      executed.push({ sql, params });
      return { rows: [], rowCount: 1 };
    };

    const handler = findRouteHandler(authRouter, 'post', '/logout');
    const res = makeMockRes();
    await handler({ headers: { cookie: `genuai_session=${encodeURIComponent(token)}` } }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.ok(executed.some((q) => q.sql.includes('token_version = token_version + 1') && q.params[0] === 'u-logout-1' && q.params[1] === 3));
    const setCookies = res.getHeader('set-cookie');
    assert.ok(Array.isArray(setCookies));
    assert.ok(setCookies.some((c) => c.startsWith('genuai_session=') && c.includes('Max-Age=0')));
    assert.ok(setCookies.some((c) => c.startsWith('genuai_csrf=') && c.includes('Max-Age=0')));
  });

  it('detects cookie-transport header and blocks open redirect paths', () => {
    assert.equal(authCookies.shouldOmitBodyToken({ headers: { 'x-auth-transport': 'cookie' } }), true);
    assert.equal(authCookies.shouldOmitBodyToken({ headers: {} }), false);

    assert.equal(authCookies.sanitizeRedirectPath('/company/onboarding'), '/company/onboarding');
    assert.equal(authCookies.sanitizeRedirectPath('/login?googleSelectRole=true'), '/login?googleSelectRole=true');
    assert.equal(authCookies.sanitizeRedirectPath('//evil.com/phish', '/candidate'), '/candidate');
    assert.equal(authCookies.sanitizeRedirectPath('https://evil.com/phish', '/candidate'), '/candidate');
    assert.equal(authCookies.sanitizeRedirectPath('\\evil.com', '/candidate'), '/candidate');
  });
});
