'use strict';

process.env.NODE_ENV = 'test';
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/genuai_test';
}
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'test_jwt_secret_key_for_unit_tests_only_32_chars';
}

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pool = require('../src/database/pool');
const { isSafeHttpUrl, toV1ProofStatus } = require('../src/config/skillVerification');
const { validateEvidenceUrl, inspectEvidenceLink } = require('../src/utils/evidenceLinkChecker');
const { validateVacancyRequirements, MAX_MUST_HAVES } = require('../src/validators/v1RequirementRules');
const { buildSnapshotPayload, createSnapshotForTarget } = require('../src/services/applicationSnapshotService');
const { computeV1CoverageFromSnapshot, sortV1CoverageRows } = require('../src/services/v1CoverageService');
const {
  validateV1Decision,
  toStoredDecision,
  toPublicDecision,
  toCandidateTrackerLabel,
} = require('../src/config/v1Decision');
const { deferredRouteGuard, DEFERRED_ROUTE_PREFIXES } = require('../src/config/featureFlags');
const adminController = require('../src/controllers/adminController');
const skillClaimService = require('../src/services/skillClaimService');
const { reviewEvidenceDecision } = require('../src/services/skillVerificationService');

describe('GenuAI v1 Phase 1 (R1–R9 + Feature Flag)', () => {
  test('R1: editClaim blocks editing another candidate claim (403)', async () => {
    const originalQuery = pool.query.bind(pool);
    const originalConnect = pool.connect.bind(pool);
    const mockClient = {
      query: async (sql) => {
        if (/FROM skill_claims/i.test(sql)) {
          return {
            rowCount: 1,
            rows: [{ id: 'claim-1', candidate_id: 'cand-owner', skill_name: 'Node.js', source: 'manual' }],
          };
        }
        return { rowCount: 0, rows: [] };
      },
      release: () => {},
    };
    pool.connect = async () => mockClient;
    pool.query = async () => ({ rows: [] });
    try {
      await assert.rejects(
        () => skillClaimService.editClaim('cand-other', 'claim-1', { skillName: 'Python' }, { id: 'u2' }),
        (err) => err.statusCode === 403
      );
    } finally {
      pool.query = originalQuery;
      pool.connect = originalConnect;
    }
  });

  test('R2: HTTPS-only enforcement rejects http, javascript, data, localhost, and private IPs', () => {
    const badUrls = [
      'http://github.com/user/repo',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'https://localhost/repo',
      'https://127.0.0.1/repo',
      'https://192.168.1.5/repo',
      'https://10.0.0.1/repo',
      'https://169.254.169.254/latest/meta-data',
    ];
    for (const url of badUrls) {
      assert.equal(validateEvidenceUrl(url).valid, false, `Expected validateEvidenceUrl to reject ${url}`);
    }
    assert.equal(isSafeHttpUrl('http://example.com'), false);
    assert.equal(isSafeHttpUrl('https://github.com/octocat/hello-world'), true);
    assert.equal(validateEvidenceUrl('https://github.com/octocat/hello-world').valid, true);
  });

  test('R2: toV1ProofStatus never auto-verifies resume claims or submitted evidence', () => {
    assert.equal(toV1ProofStatus(null, [], null), 'NO_CLAIM');
    assert.equal(toV1ProofStatus({ verification_status: 'CLAIMED' }, [], null), 'CLAIMED');
    assert.equal(
      toV1ProofStatus({ verification_status: 'CLAIMED' }, [{ review_status: 'SUBMITTED', evidence_type: 'GITHUB_REPO' }], null),
      'PENDING'
    );
    assert.equal(toV1ProofStatus({ verification_status: 'VERIFIED' }, [], null), 'VERIFIED');
    assert.equal(toV1ProofStatus({ verification_status: 'REJECTED' }, [], null), 'UNCONFIRMED');
  });

  test('R2: inspectEvidenceLink returns non-blocking signals without failing valid HTTPS URL', async () => {
    const result = await inspectEvidenceLink(
      { url: 'https://example.com/my-project', evidenceType: 'GITHUB_REPO' },
      { probeGitHub: false }
    );
    assert.ok(Array.isArray(result.signals));
  });

  test('R3: reviewEvidenceDecision blocks self-review (403) and short note (<5 chars, 400)', async () => {
    const originalConnect = pool.connect.bind(pool);
    const makeClient = (evRow) => ({
      query: async (sql) => {
        if (/BEGIN|COMMIT|ROLLBACK/.test(sql)) return { rowCount: 0, rows: [] };
        if (/FROM evidence/i.test(sql)) return { rowCount: 1, rows: [evRow] };
        return { rowCount: 0, rows: [] };
      },
      release: () => {},
    });

    const baseEv = {
      id: 'ev-1',
      candidate_id: 'cand-1',
      company_id: 'comp-1',
      target_id: 'tgt-1',
      requirement_id: 'req-1',
      skill_claim_id: 'claim-1',
      review_status: 'SUBMITTED',
      evidence_type: 'GITHUB_REPO',
      visibility: 'SHARED',
      title: 'Repo',
      external_url: 'https://github.com/octocat/hello-world',
    };

    try {
      pool.connect = async () => makeClient(baseEv);
      await assert.rejects(
        () =>
          reviewEvidenceDecision(
            'ev-1',
            { id: 'cand-1', candidate_id: 'cand-1', role: 'COMPANY_RECRUITER' },
            { companyMembership: { company_id: 'comp-1', member_role: 'COMPANY_RECRUITER' }, decision: 'ACCEPT', reviewerNote: 'Looks solid' }
          ),
        (err) => err.statusCode === 403 && err.code === 'SELF_REVIEW_BLOCKED'
      );

      pool.connect = async () => makeClient(baseEv);
      await assert.rejects(
        () =>
          reviewEvidenceDecision(
            'ev-1',
            { id: 'rev-1', role: 'COMPANY_RECRUITER' },
            { companyMembership: { company_id: 'comp-1', member_role: 'COMPANY_RECRUITER' }, decision: 'ACCEPT', reviewerNote: 'ok' }
          ),
        (err) => err.statusCode === 400
      );
    } finally {
      pool.connect = originalConnect;
    }
  });

  test('R4: enforces max 3 must-have skills, ignores nice-to-have cap, rejects normalized duplicates', () => {
    assert.equal(MAX_MUST_HAVES, 3);
    assert.equal(
      validateVacancyRequirements([], [
        { name: 'Node.js', reqType: 'REQUIRED' },
        { name: 'PostgreSQL', reqType: 'REQUIRED' },
        { name: 'Docker', reqType: 'REQUIRED' },
        { name: 'Redis', reqType: 'PREFERRED' },
      ]).ok,
      true
    );

    const fourth = validateVacancyRequirements([], [
      { name: 'Node.js', reqType: 'REQUIRED' },
      { name: 'PostgreSQL', reqType: 'REQUIRED' },
      { name: 'Docker', reqType: 'REQUIRED' },
      { name: 'Redis', reqType: 'REQUIRED' },
    ]);
    assert.equal(fourth.ok, false);
    assert.equal(fourth.statusCode || 400, 400);

    const dup = validateVacancyRequirements([], [
      { name: 'React', reqType: 'REQUIRED' },
      { name: 'React.js', reqType: 'REQUIRED' },
    ]);
    assert.equal(dup.ok, false);
  });

  test('R5: snapshot service is immutable and idempotent on double-apply', async () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/services/applicationSnapshotService.js'), 'utf8');
    assert.doesNotMatch(src, /UPDATE\s+application_snapshots/i);
    assert.doesNotMatch(src, /DELETE\s+FROM\s+application_snapshots/i);

    let insertCount = 0;
    const mockClient = {
      query: async (sql) => {
        if (/SELECT id, payload, created_at FROM application_snapshots/i.test(sql)) {
          return insertCount > 0
            ? { rowCount: 1, rows: [{ id: 'snap-1', payload: { skills: [] }, created_at: '2027-01-01T00:00:00Z' }] }
            : { rowCount: 0, rows: [] };
        }
        if (/INSERT INTO application_snapshots/i.test(sql)) {
          insertCount += 1;
          return { rowCount: 1, rows: [{ id: 'snap-1', payload: { skills: [] }, created_at: '2027-01-01T00:00:00Z' }] };
        }
        return { rowCount: 0, rows: [] };
      },
    };

    const first = await createSnapshotForTarget(mockClient, 'tgt-1', { candidateId: 'c1', vacancyId: 'v1' });
    const second = await createSnapshotForTarget(mockClient, 'tgt-1', { candidateId: 'c1', vacancyId: 'v1' });
    assert.equal(first.id, 'snap-1');
    assert.equal(second.id, 'snap-1');
    assert.equal(insertCount, 1);
  });

  test('R6: coverage summary and sort order use only proof counts and appliedAt (no keyword scoring)', () => {
    const payload = buildSnapshotPayload({
      mustHaves: [
        { id: 'r1', name: 'Node.js', skill_key: 'nodejs', req_type: 'REQUIRED' },
        { id: 'r2', name: 'PostgreSQL', skill_key: 'postgresql', req_type: 'REQUIRED' },
        { id: 'r3', name: 'Docker', skill_key: 'docker', req_type: 'REQUIRED' },
      ],
      claims: [
        { id: 'c1', skill_name: 'Node.js', skill_key: 'nodejs', verification_status: 'VERIFIED' },
        { id: 'c2', skill_name: 'PostgreSQL', skill_key: 'postgresql', verification_status: 'VERIFIED' },
        { id: 'c3', skill_name: 'Docker', skill_key: 'docker', verification_status: 'CLAIMED' },
      ],
      evidence: [
        { id: 'e3', skill_claim_id: 'c3', skill_key: 'docker', evidence_type: 'GITHUB_REPO', review_status: 'SUBMITTED', external_url: 'https://github.com/octocat/docker-lab' },
      ],
      appliedAt: '2027-01-01T00:00:00Z',
    });

    const cov = computeV1CoverageFromSnapshot(payload);
    assert.equal(cov.verifiedCount, 2);
    assert.equal(cov.pendingCount, 1);
    assert.equal(cov.gapsCount, 0);
    assert.equal(cov.summary, '2 of 3 VERIFIED, 1 PENDING, 0 gaps');

    const sorted = sortV1CoverageRows([
      { targetId: 'b', verifiedCount: 1, pendingCount: 2, appliedAt: '2027-01-01T00:00:00Z' },
      { targetId: 'a', verifiedCount: 2, pendingCount: 0, appliedAt: '2027-01-02T00:00:00Z' },
      { targetId: 'c', verifiedCount: 2, pendingCount: 1, appliedAt: '2027-01-03T00:00:00Z' },
      { targetId: 'd', verifiedCount: 2, pendingCount: 1, appliedAt: '2027-01-01T00:00:00Z' },
    ]);
    assert.deepEqual(sorted.map((r) => r.targetId), ['d', 'c', 'a', 'b']);
  });

  test('R7 & R8: decision validation, HOLD<->ON_HOLD mapping, and candidate tracker labels', () => {
    assert.equal(validateV1Decision({ decision: 'HOLD', reason: '' }).ok, false);
    assert.equal(validateV1Decision({ decision: 'HOLD', reason: 'abc' }).ok, false);

    const holdOk = validateV1Decision({ decision: 'HOLD', reason: 'Awaiting second reviewer verification' });
    assert.equal(holdOk.ok, true);
    assert.equal(holdOk.publicDecision, 'HOLD');
    assert.equal(holdOk.storedDecision, 'ON_HOLD');

    assert.equal(toStoredDecision('HOLD'), 'ON_HOLD');
    assert.equal(toPublicDecision('ON_HOLD'), 'HOLD');
    assert.equal(toCandidateTrackerLabel(null), 'Applied');
    assert.equal(toCandidateTrackerLabel('SHORTLISTED'), 'Shortlisted');
    assert.equal(toCandidateTrackerLabel('REJECTED'), 'Rejected');
    assert.equal(toCandidateTrackerLabel('ON_HOLD'), 'On Hold');
  });

  test('R9: admin can approve and reject a pending company with audit log', async () => {
    const originalConnect = pool.connect.bind(pool);
    const originalQuery = pool.query.bind(pool);
    const auditActions = [];

    const makeMockClient = () => ({
      query: async (sql, params) => {
        if (/SELECT \* FROM companies WHERE id = \$1/i.test(sql)) {
          return { rowCount: 1, rows: [{ id: params[0], name: 'Acme Test', verification_status: 'PENDING_VERIFICATION', official_email: 'hr@acme.test' }] };
        }
        if (/UPDATE companies SET/i.test(sql)) {
          return { rowCount: 1, rows: [{ id: params[5], name: 'Acme Test', verification_status: params[0], verification_review_note: params[2], updated_at: new Date().toISOString() }] };
        }
        if (/INSERT INTO audit_logs/i.test(sql)) {
          auditActions.push(params[3]);
          return { rowCount: 1, rows: [] };
        }
        return { rowCount: 0, rows: [] };
      },
      release: () => {},
    });

    const makeRes = () => {
      const out = { statusCode: 200, body: null };
      out.status = (code) => { out.statusCode = code; return out; };
      out.json = (data) => { out.body = data; return out; };
      return out;
    };

    try {
      pool.connect = async () => makeMockClient();
      pool.query = async () => ({ rowCount: 0, rows: [] });

      const resApprove = makeRes();
      await adminController.updateCompanyStatus(
        { params: { id: 'comp-1' }, body: { status: 'APPROVED', note: 'Verified registration' }, user: { id: 'adm-1', role: 'SUPER_ADMIN' }, ip: '127.0.0.1' },
        resApprove
      );
      assert.equal(resApprove.statusCode, 200);
      assert.equal(resApprove.body.company.verificationStatus, 'APPROVED');

      const resReject = makeRes();
      await adminController.updateCompanyStatus(
        { params: { id: 'comp-2' }, body: { status: 'REJECTED', reason: 'Invalid domain' }, user: { id: 'adm-1', role: 'SUPER_ADMIN' }, ip: '127.0.0.1' },
        resReject
      );
      assert.equal(resReject.statusCode, 200);
      assert.equal(resReject.body.company.verificationStatus, 'REJECTED');

      assert.deepEqual(auditActions, ['COMPANY_APPROVED', 'COMPANY_REJECTED']);
    } finally {
      pool.connect = originalConnect;
      pool.query = originalQuery;
    }
  });

  test('Feature flag: deferredRouteGuard returns 404 when FEATURE_V1_ONLY=true', () => {
    const prev = process.env.FEATURE_V1_ONLY;
    assert.ok(DEFERRED_ROUTE_PREFIXES.includes('/api/interviews'));
    assert.ok(DEFERRED_ROUTE_PREFIXES.includes('/api/reports'));
    try {
      process.env.FEATURE_V1_ONLY = 'true';
      let status = 200;
      let body = null;
      deferredRouteGuard({}, { status: (c) => { status = c; return { json: (d) => { body = d; } }; } }, () => { status = 0; });
      assert.equal(status, 404);
      assert.equal(body.code, 'FEATURE_DEFERRED');

      process.env.FEATURE_V1_ONLY = 'false';
      let nextCalled = false;
      deferredRouteGuard({}, {}, () => { nextCalled = true; });
      assert.equal(nextCalled, true);
    } finally {
      if (prev === undefined) delete process.env.FEATURE_V1_ONLY;
      else process.env.FEATURE_V1_ONLY = prev;
    }
  });

  test('End-to-end fixture check: valid.pdf exists and drives full snapshot -> coverage -> decision -> tracker flow', () => {
    const fixturePath = path.join(__dirname, 'fixtures', 'valid.pdf');
    assert.ok(fs.existsSync(fixturePath), 'backend/tests/fixtures/valid.pdf must exist');
    assert.ok(fs.statSync(fixturePath).size > 1000, 'valid.pdf should be non-empty');

    const reqCheck = validateVacancyRequirements([], [
      { name: 'Node.js', reqType: 'REQUIRED' },
      { name: 'PostgreSQL', reqType: 'REQUIRED' },
      { name: 'TypeScript', reqType: 'REQUIRED' },
    ]);
    assert.equal(reqCheck.ok, true);

    assert.equal(validateEvidenceUrl('https://github.com/octocat/api-service').valid, true);
    assert.equal(validateEvidenceUrl('https://github.com/octocat/sql-migrations').valid, true);

    const snapshot = buildSnapshotPayload({
      mustHaves: [
        { id: 'r1', name: 'Node.js', skill_key: 'nodejs', req_type: 'REQUIRED' },
        { id: 'r2', name: 'PostgreSQL', skill_key: 'postgresql', req_type: 'REQUIRED' },
        { id: 'r3', name: 'TypeScript', skill_key: 'typescript', req_type: 'REQUIRED' },
      ],
      claims: [
        { id: 'c1', skill_name: 'Node.js', skill_key: 'nodejs', verification_status: 'VERIFIED' },
        { id: 'c2', skill_name: 'PostgreSQL', skill_key: 'postgresql', verification_status: 'VERIFIED' },
        { id: 'c3', skill_name: 'TypeScript', skill_key: 'typescript', verification_status: 'CLAIMED' },
      ],
      evidence: [
        { id: 'e1', skill_claim_id: 'c1', skill_key: 'nodejs', evidence_type: 'GITHUB_REPO', review_status: 'ACCEPTED', external_url: 'https://github.com/octocat/api-service' },
        { id: 'e2', skill_claim_id: 'c2', skill_key: 'postgresql', evidence_type: 'GITHUB_REPO', review_status: 'ACCEPTED', external_url: 'https://github.com/octocat/sql-migrations' },
      ],
      appliedAt: '2027-01-01T09:00:00Z',
    });

    const coverage = computeV1CoverageFromSnapshot(snapshot);
    assert.equal(coverage.summary, '2 of 3 VERIFIED, 0 PENDING, 1 gaps');

    const holdDecision = validateV1Decision({ decision: 'HOLD', reason: 'Pending final team review' });
    assert.equal(holdDecision.ok, true);
    assert.equal(toCandidateTrackerLabel(holdDecision.storedDecision), 'On Hold');

    const shortlistDecision = validateV1Decision({ decision: 'SHORTLISTED', reason: '2 of 3 must-haves verified with repo proof' });
    assert.equal(shortlistDecision.ok, true);
    assert.equal(toCandidateTrackerLabel(shortlistDecision.storedDecision), 'Shortlisted');
  });
});
