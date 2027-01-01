'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../src/database/pool');
const {
  buildInterviewIcs,
  escapeIcsText,
  formatIcsUtc,
  foldIcsLine,
} = require('../src/utils/icsCalendar');
const {
  isPrivateOrLocalHostname,
  validateEvidenceUrl,
  parseGitHubRepoUrl,
  inspectEvidenceLink,
} = require('../src/utils/evidenceLinkChecker');
const interviewsRouter = require('../src/routes/interviews');
const adminRouter = require('../src/routes/admin');
const { companyRouter: skillClaimsCompanyRouter } = require('../src/routes/skillClaims');

function findRouteHandler(router, method, path) {
  const layer = router.stack.find(
    (l) => l.route && l.route.path === path && l.route.methods[method.toLowerCase()]
  );
  assert.ok(layer, `Route ${method.toUpperCase()} ${path} not found`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

function makeMockRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
    setHeader(name, value) { headers[String(name).toLowerCase()] = value; },
    getHeader(name) { return headers[String(name).toLowerCase()]; },
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; return this; },
    send(payload) { body = payload; return this; },
  };
}

function makeCompanyReq({ params = {}, body = {}, query = {}, companyId = 'company-a', userId = 'user-a' } = {}) {
  return {
    params,
    body,
    query,
    ip: '127.0.0.1',
    user: { id: userId, email: 'recruiter@company.test', first_name: 'Riya', last_name: 'Recruiter', role: 'COMPANY_OWNER' },
    companyMembership: { company_id: companyId, member_role: 'COMPANY_OWNER', is_active: true },
  };
}

function makeAdminReq({ params = {}, body = {}, query = {} } = {}) {
  return {
    params,
    body,
    query,
    ip: '127.0.0.1',
    user: { id: 'admin-1', email: 'admin@genuai.test', first_name: 'Super', last_name: 'Admin', role: 'SUPER_ADMIN' },
  };
}

describe('RFC 5545 ICS calendar invite generator', () => {
  it('escapes commas, semicolons, backslashes, and newlines', () => {
    assert.equal(escapeIcsText('A, B; C\\D\nE\r\nF'), 'A\\, B\\; C\\\\D\\nE\\nF');
  });

  it('formats dates as compact UTC timestamps', () => {
    assert.equal(formatIcsUtc('2027-02-03T14:05:09.123Z'), '20270203T140509Z');
  });

  it('folds lines longer than 75 characters with CRLF + leading space', () => {
    const folded = foldIcsLine('X'.repeat(160));
    const parts = folded.split('\r\n');
    assert.equal(parts.length, 3);
    assert.equal(parts[0].length, 75);
    assert.ok(parts[1].startsWith(' '));
    assert.ok(parts[2].startsWith(' '));
  });

  it('builds a valid CONFIRMED invite and strips non-http meeting URLs', () => {
    const ics = buildInterviewIcs({
      interviewId: 'int-123',
      vacancyTitle: 'Backend Engineer',
      candidateDisplayName: 'Candidate #42',
      scheduledAt: '2027-02-03T14:00:00Z',
      durationMins: 45,
      status: 'Scheduled',
      meetingUrl: 'javascript:alert(1)',
      notes: 'Bring system design notes',
      updatedAt: '2027-02-01T10:00:00Z',
    });
    assert.match(ics, /BEGIN:VCALENDAR/);
    assert.match(ics, /METHOD:PUBLISH/);
    assert.match(ics, /STATUS:CONFIRMED/);
    assert.match(ics, /DTSTART:20270203T140000Z/);
    assert.match(ics, /DTEND:20270203T144500Z/);
    assert.match(ics, /Candidate #42/);
    assert.doesNotMatch(ics, /javascript:/i);
  });

  it('builds a METHOD:CANCEL invite for cancelled interviews', () => {
    const ics = buildInterviewIcs({
      interviewId: 'int-cancel-1',
      vacancyTitle: 'Data Engineer',
      candidateDisplayName: 'Candidate #9',
      scheduledAt: '2027-03-01T09:00:00Z',
      status: 'Cancelled',
      meetingUrl: 'https://meet.example.com/room-1',
    });
    assert.match(ics, /METHOD:CANCEL/);
    assert.match(ics, /STATUS:CANCELLED/);
    assert.match(ics, /LOCATION:https:\/\/meet\.example\.com\/room-1/);
  });
});

describe('SSRF-safe evidence link inspector', () => {
  it('blocks private, loopback, metadata, internal, and non-http URLs', () => {
    const blocked = [
      'http://127.0.0.1/secret',
      'http://localhost:3000/admin',
      'http://10.0.0.1/internal',
      'http://169.254.169.254/latest/meta-data',
      'http://192.168.1.5/router',
      'http://[::1]/loopback',
      'http://service.internal/metrics',
      'http://printer.local/',
      'javascript:alert(1)',
      'file:///etc/passwd',
    ];
    for (const url of blocked) {
      const checked = validateEvidenceUrl(url);
      assert.equal(checked.valid, false, `Expected ${url} to be blocked`);
    }
    assert.equal(isPrivateOrLocalHostname('github.com'), false);
  });

  it('parses public GitHub repo URLs and strips trailing .git', () => {
    const checked = validateEvidenceUrl('https://github.com/octocat/hello-world.git');
    assert.equal(checked.valid, true);
    const repo = parseGitHubRepoUrl(checked.url);
    assert.deepEqual(repo, {
      owner: 'octocat',
      repo: 'hello-world',
      apiUrl: 'https://api.github.com/repos/octocat/hello-world',
    });
  });

  it('flags SELF_CLAIM with NON_VERIFIABLE_SOURCE when no URL is supplied', async () => {
    const result = await inspectEvidenceLink({ url: '', evidenceType: 'SELF_CLAIM' });
    assert.equal(result.safeToInspect, false);
    const codes = result.signals.map((s) => s.code);
    assert.ok(codes.includes('NON_VERIFIABLE_SOURCE'));
    assert.ok(codes.includes('MISSING_EXTERNAL_LINK'));
  });

  it('inspects GitHub metadata via injected fetchFn and flags forked repos', async () => {
    const nonFork = await inspectEvidenceLink(
      { url: 'https://github.com/acme/api-service', evidenceType: 'GITHUB_REPO' },
      {
        probeGitHub: true,
        fetchFn: async () => ({
          ok: true,
          json: async () => ({
            full_name: 'acme/api-service',
            fork: false,
            language: 'TypeScript',
            stargazers_count: 14,
            pushed_at: '2026-12-01T00:00:00Z',
          }),
        }),
      }
    );
    assert.equal(nonFork.githubMetadata.isFork, false);
    assert.ok(nonFork.signals.some((s) => s.code === 'GITHUB_REPO_DETECTED'));
    assert.ok(!nonFork.signals.some((s) => s.code === 'REPOSITORY_IS_FORK'));

    const fork = await inspectEvidenceLink(
      { url: 'https://github.com/acme/forked-service', evidenceType: 'GITHUB_REPO' },
      {
        probeGitHub: true,
        fetchFn: async () => ({
          ok: true,
          json: async () => ({
            full_name: 'acme/forked-service',
            fork: true,
            language: 'JavaScript',
            stargazers_count: 0,
            pushed_at: '2026-11-15T00:00:00Z',
          }),
        }),
      }
    );
    assert.equal(fork.githubMetadata.isFork, true);
    assert.ok(fork.signals.some((s) => s.code === 'REPOSITORY_IS_FORK'));
  });
});

describe('Interview, Evidence Signals & Admin Closure Routes', () => {
  const origQuery = pool.query;

  afterEach(() => {
    pool.query = origQuery;
  });

  it('PATCH /api/interviews/:id/cancel blocks Completed interviews with 409', async () => {
    pool.query = async () => ({ rows: [{ id: 'int-1', status: 'Completed' }], rowCount: 1 });
    const handler = findRouteHandler(interviewsRouter, 'patch', '/:id/cancel');
    const res = makeMockRes();
    await handler(makeCompanyReq({ params: { id: 'int-1' } }), res);
    assert.equal(res.statusCode, 409);
  });

  it('PATCH /api/interviews/:id/cancel cancels Scheduled interview and writes canonical audit log', async () => {
    const queries = [];
    pool.query = async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('SELECT id, status FROM interviews')) {
        return { rows: [{ id: 'int-2', status: 'Scheduled' }], rowCount: 1 };
      }
      if (sql.includes('UPDATE interviews SET status')) {
        return { rows: [{ id: 'int-2', status: 'Cancelled' }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO audit_logs')) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    };
    const handler = findRouteHandler(interviewsRouter, 'patch', '/:id/cancel');
    const res = makeMockRes();
    await handler(makeCompanyReq({ params: { id: 'int-2' } }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.interview.status, 'Cancelled');
    assert.ok(queries.some((q) => q.sql.includes('INSERT INTO audit_logs') && q.params.includes('interview_cancelled')));
  });

  it('GET /api/interviews/:id/ics enforces blind screening, nosniff header, and uses video_link', async () => {
    let capturedSql = '';
    pool.query = async (sql) => {
      capturedSql = sql;
      return {
        rows: [{
          id: '11111111-1111-4111-8111-111111111111',
          scheduled_at: '2027-02-10T15:00:00Z',
          duration_mins: 60,
          status: 'Scheduled',
          notes: 'Panel chat',
          video_link: 'https://meet.example.com/panel-42',
          updated_at: '2027-02-01T10:00:00Z',
          candidate_id: 'cand-secret-id',
          candidate_first: 'Priya',
          candidate_last: 'Sharma',
          vacancy_title: 'Platform Engineer',
          identity_revealed: false,
        }],
        rowCount: 1,
      };
    };
    const handler = findRouteHandler(interviewsRouter, 'get', '/:id/ics');
    const res = makeMockRes();
    await handler(makeCompanyReq({ params: { id: '11111111-1111-4111-8111-111111111111' } }), res);
    assert.equal(res.statusCode, 200);
    assert.match(capturedSql, /i\.video_link/);
    assert.equal(res.getHeader('content-type'), 'text/calendar; charset=utf-8');
    assert.equal(res.getHeader('x-content-type-options'), 'nosniff');
    assert.match(res.getHeader('content-disposition'), /attachment;/);
    assert.doesNotMatch(String(res.body), /Priya/);
    assert.doesNotMatch(String(res.body), /Sharma/);
    assert.match(String(res.body), /https:\/\/meet\.example\.com\/panel-42/);
  });

  it('GET /company/evidence/:evidenceId/signals enforces tenant scoping, private, and withdrawn blocks', async () => {
    const handler = findRouteHandler(skillClaimsCompanyRouter, 'get', '/evidence/:evidenceId/signals');

    pool.query = async () => ({ rows: [], rowCount: 0 });
    let res = makeMockRes();
    await handler(makeCompanyReq({ params: { evidenceId: 'ev-other' } }), res);
    assert.equal(res.statusCode, 404);

    pool.query = async () => ({
      rows: [{ id: 'ev-priv', visibility: 'PRIVATE', evidence_type: 'GITHUB_REPO', external_url: 'https://github.com/a/b', review_status: 'SUBMITTED' }],
      rowCount: 1,
    });
    res = makeMockRes();
    await handler(makeCompanyReq({ params: { evidenceId: 'ev-priv' } }), res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'PRIVATE_EVIDENCE');

    pool.query = async () => ({
      rows: [{ id: 'ev-wd', visibility: 'SHARED', evidence_type: 'GITHUB_REPO', external_url: 'https://github.com/a/b', review_status: 'WITHDRAWN' }],
      rowCount: 1,
    });
    res = makeMockRes();
    await handler(makeCompanyReq({ params: { evidenceId: 'ev-wd' } }), res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'WITHDRAWN_EVIDENCE');

    pool.query = async () => ({
      rows: [{ id: 'ev-ok', visibility: 'SHARED', evidence_type: 'GITHUB_REPO', external_url: 'https://github.com/acme/repo', review_status: 'SUBMITTED' }],
      rowCount: 1,
    });
    res = makeMockRes();
    await handler(makeCompanyReq({ params: { evidenceId: 'ev-ok' } }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.safeToInspect, true);
    assert.ok(res.body.signals.some((s) => s.code === 'GITHUB_REPO_DETECTED'));
  });

  it('POST /api/admin/users/:userId/revoke-sessions validates UUID, increments token_version, and logs audit', async () => {
    const handler = findRouteHandler(adminRouter, 'post', '/users/:userId/revoke-sessions');

    let res = makeMockRes();
    await handler(makeAdminReq({ params: { userId: 'not-a-uuid' } }), res);
    assert.equal(res.statusCode, 400);

    const queries = [];
    pool.query = async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('UPDATE users SET token_version')) {
        return { rows: [{ id: '11111111-1111-4111-8111-111111111111', email: 'user@example.com', token_version: 2 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    };
    res = makeMockRes();
    await handler(makeAdminReq({ params: { userId: '11111111-1111-4111-8111-111111111111' }, body: { reason: 'Compromised laptop' } }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.user.token_version, 2);
    assert.ok(queries.some((q) => q.sql.includes('INSERT INTO audit_logs') && q.params.includes('USER_SESSIONS_REVOKED')));
  });

  it('GET /api/admin/settings/rules returns policy rules without exposing raw secrets', async () => {
    const prevSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'super-secret-value-that-must-never-leak-123456';
    try {
      const handler = findRouteHandler(adminRouter, 'get', '/settings/rules');
      const res = makeMockRes();
      await handler(makeAdminReq(), res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.environment.jwtSecretStrong, true);
      assert.ok(Array.isArray(res.body.rules.blindScreening.revealDecisions));
      assert.ok(Array.isArray(res.body.rules.rejectionReasons));
      const serialized = JSON.stringify(res.body);
      assert.doesNotMatch(serialized, /super-secret-value-that-must-never-leak/);
    } finally {
      if (prevSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevSecret;
    }
  });

  it('GET /api/admin/notifications/summary queries email_jobs and active appeals', async () => {
    const sqls = [];
    pool.query = async (sql) => {
      sqls.push(sql);
      if (sql.includes('FROM email_jobs')) return { rows: [{ pending: 2, sent: 10, failed: 1 }] };
      if (sql.includes('FROM skill_verification_appeals')) return { rows: [{ count: 3 }] };
      if (sql.includes('FROM notifications')) return { rows: [] };
      return { rows: [{ count: 1 }] };
    };
    const handler = findRouteHandler(adminRouter, 'get', '/notifications/summary');
    const res = makeMockRes();
    await handler(makeAdminReq(), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.queues.openAppeals, 3);
    assert.deepEqual(res.body.queues.emailQueue, { pending: 2, sent: 10, failed: 1 });
    assert.ok(sqls.some((s) => s.includes('FROM email_jobs')));
    assert.ok(!sqls.some((s) => s.includes('email_queue')));
  });

  it('POST /api/admin/notifications/broadcast validates inputs and delivers notifications', async () => {
    const handler = findRouteHandler(adminRouter, 'post', '/notifications/broadcast');

    let res = makeMockRes();
    await handler(makeAdminReq({ body: { audience: 'INVALID', title: 'Hi', message: 'Test' } }), res);
    assert.equal(res.statusCode, 400);

    res = makeMockRes();
    await handler(makeAdminReq({ body: { audience: 'COMPANIES', title: '', message: 'Test' } }), res);
    assert.equal(res.statusCode, 400);

    pool.query = async (sql) => {
      if (sql.includes('INSERT INTO notifications')) return { rowCount: 4, rows: [] };
      return { rowCount: 1, rows: [] };
    };
    res = makeMockRes();
    await handler(makeAdminReq({ body: { audience: 'COMPANIES', title: 'Maintenance Window', message: 'No downtime expected.' } }), res);
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.companySent, 4);
    assert.equal(res.body.deliveredCount, 4);
  });

  it('GET /api/admin/disputes returns live skill_verification_appeals rows', async () => {
    pool.query = async (sql) => {
      assert.match(sql, /FROM skill_verification_appeals/);
      return {
        rows: [{
          id: 'appeal-1',
          evidence_id: 'ev-1',
          status: 'OPEN',
          reason: 'Added production commit history',
          supporting_url: 'https://github.com/acme/repo',
          resolution_note: null,
          candidate_first: 'Maya',
          candidate_last: 'Patel',
          candidate_email: 'maya@example.com',
          company_name: 'Acme Corp',
          evidence_title: 'Backend API',
          evidence_status: 'REJECTED',
          created_at: new Date('2026-12-30T10:00:00Z'),
          resolved_at: null,
        }],
      };
    };
    const handler = findRouteHandler(adminRouter, 'get', '/disputes');
    const res = makeMockRes();
    await handler(makeAdminReq(), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.moduleActive, true);
    assert.equal(res.body.disputes.length, 1);
    assert.equal(res.body.disputes[0].candidateName, 'Maya Patel');
    assert.equal(res.body.disputes[0].companyName, 'Acme Corp');
  });
});
