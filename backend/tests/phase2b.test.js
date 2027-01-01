'use strict';

process.env.NODE_ENV = 'test';
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/genuai_test';
}
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'test_jwt_secret_key_for_phase2b_only_32_chars';
}

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pool = require('../src/database/pool');
const { buildSnapshotPayload } = require('../src/services/applicationSnapshotService');
const {
  computeV1CoverageFromSnapshot,
  computeLiveReviewFromSnapshot,
  getVacancyV1Coverage,
} = require('../src/services/v1CoverageService');
const { validateV1Decision, toPublicDecision } = require('../src/config/v1Decision');

describe('Phase 2b: Snapshot-frozen coverage + live_review badge', () => {
  test('B1: snapshot PENDING + live ACCEPTED keeps snapshot summary frozen and flags live_review', () => {
    const payload = buildSnapshotPayload({
      mustHaves: [
        { id: 'r1', name: 'Node.js', skill_key: 'nodejs', req_type: 'REQUIRED' },
        { id: 'r2', name: 'PostgreSQL', skill_key: 'postgresql', req_type: 'REQUIRED' },
        { id: 'r3', name: 'Docker', skill_key: 'docker', req_type: 'REQUIRED' },
      ],
      claims: [
        { id: 'c1', skill_name: 'Node.js', skill_key: 'nodejs', verification_status: 'CLAIMED' },
        { id: 'c2', skill_name: 'PostgreSQL', skill_key: 'postgresql', verification_status: 'CLAIMED' },
        { id: 'c3', skill_name: 'Docker', skill_key: 'docker', verification_status: 'CLAIMED' },
      ],
      evidence: [
        { id: 'e1', skill_claim_id: 'c1', skill_key: 'nodejs', evidence_type: 'GITHUB_REPO', review_status: 'SUBMITTED', external_url: 'https://github.com/octocat/node-api' },
        { id: 'e2', skill_claim_id: 'c2', skill_key: 'postgresql', evidence_type: 'GITHUB_REPO', review_status: 'SUBMITTED', external_url: 'https://github.com/octocat/pg-schema' },
      ],
      appliedAt: '2027-01-01T09:00:00Z',
    });

    const snapshotCov = computeV1CoverageFromSnapshot(payload);
    assert.equal(snapshotCov.summary, '0 of 3 VERIFIED, 2 PENDING, 1 gaps');

    const liveMap = new Map([
      ['e1', { id: 'e1', review_status: 'ACCEPTED', evidence_type: 'GITHUB_REPO' }],
      ['e2', { id: 'e2', review_status: 'ACCEPTED', evidence_type: 'GITHUB_REPO' }],
    ]);

    const liveReview = computeLiveReviewFromSnapshot(payload, liveMap);
    assert.deepEqual(liveReview, {
      verified: 2,
      pending: 0,
      gaps: 1,
      summary: '2 of 3 VERIFIED',
      label: 'Reviewed after apply',
      reviewed_after_apply: true,
    });
  });

  test('B2: live_review.reviewed_after_apply is false when live evidence matches snapshot', () => {
    const payload = buildSnapshotPayload({
      mustHaves: [
        { id: 'r1', name: 'Node.js', skill_key: 'nodejs', req_type: 'REQUIRED' },
      ],
      claims: [
        { id: 'c1', skill_name: 'Node.js', skill_key: 'nodejs', verification_status: 'CLAIMED' },
      ],
      evidence: [
        { id: 'e1', skill_claim_id: 'c1', skill_key: 'nodejs', evidence_type: 'GITHUB_REPO', review_status: 'SUBMITTED', external_url: 'https://github.com/octocat/node-api' },
      ],
      appliedAt: '2027-01-01T09:00:00Z',
    });

    const liveMap = new Map([
      ['e1', { id: 'e1', review_status: 'SUBMITTED', evidence_type: 'GITHUB_REPO' }],
    ]);

    const liveReview = computeLiveReviewFromSnapshot(payload, liveMap);
    assert.equal(liveReview.reviewed_after_apply, false);
    assert.equal(liveReview.summary, '0 of 1 VERIFIED');
    assert.equal(liveReview.label, 'Reviewed after apply');
  });

  test('B3: getVacancyV1Coverage keeps sort order and summary snapshot-only and blind-screens unrevealed rows', async () => {
    const originalQuery = pool.query.bind(pool);

    const snapA = buildSnapshotPayload({
      mustHaves: [
        { id: 'r1', name: 'Node.js', skill_key: 'nodejs', req_type: 'REQUIRED' },
        { id: 'r2', name: 'PostgreSQL', skill_key: 'postgresql', req_type: 'REQUIRED' },
        { id: 'r3', name: 'Docker', skill_key: 'docker', req_type: 'REQUIRED' },
      ],
      claims: [
        { id: 'c1', skill_name: 'Node.js', skill_key: 'nodejs', verification_status: 'CLAIMED' },
        { id: 'c2', skill_name: 'PostgreSQL', skill_key: 'postgresql', verification_status: 'CLAIMED' },
      ],
      evidence: [
        { id: '00000000-0000-4000-8000-0000000000e1', skill_claim_id: 'c1', skill_key: 'nodejs', evidence_type: 'GITHUB_REPO', review_status: 'SUBMITTED', external_url: 'https://github.com/octocat/a1' },
        { id: '00000000-0000-4000-8000-0000000000e2', skill_claim_id: 'c2', skill_key: 'postgresql', evidence_type: 'GITHUB_REPO', review_status: 'SUBMITTED', external_url: 'https://github.com/octocat/a2' },
      ],
      appliedAt: '2027-01-01T08:00:00Z',
    });

    const snapB = buildSnapshotPayload({
      mustHaves: [
        { id: 'r1', name: 'Node.js', skill_key: 'nodejs', req_type: 'REQUIRED' },
        { id: 'r2', name: 'PostgreSQL', skill_key: 'postgresql', req_type: 'REQUIRED' },
        { id: 'r3', name: 'Docker', skill_key: 'docker', req_type: 'REQUIRED' },
      ],
      claims: [
        { id: 'cb1', skill_name: 'Node.js', skill_key: 'nodejs', verification_status: 'VERIFIED' },
      ],
      evidence: [
        { id: '00000000-0000-4000-8000-0000000000e3', skill_claim_id: 'cb1', skill_key: 'nodejs', evidence_type: 'GITHUB_REPO', review_status: 'ACCEPTED', external_url: 'https://github.com/octocat/b1' },
      ],
      appliedAt: '2027-01-01T09:00:00Z',
    });

    pool.query = async (sql) => {
      if (/FROM company_roles/i.test(sql)) {
        return { rowCount: 1, rows: [{ id: 'vac-1', title: 'Backend Engineer', status: 'OPEN' }] };
      }
      if (/FROM targets t/i.test(sql)) {
        return {
          rowCount: 2,
          rows: [
            {
              target_id: 'tgt-a',
              candidate_id: 'cand-a',
              target_status: 'APPLIED',
              recruiter_decision: null,
              recruiter_notes: null,
              recruiter_decided_at: null,
              applied_at: '2027-01-01T08:00:00Z',
              snapshot_id: 'snap-a',
              first_name: 'Alice',
              last_name: 'Secret',
              email: 'alice@secret.example',
              phone: '555-0100',
              location: 'Hidden City',
              snapshot_payload: snapA,
            },
            {
              target_id: 'tgt-b',
              candidate_id: 'cand-b',
              target_status: 'APPLIED',
              recruiter_decision: null,
              recruiter_notes: null,
              recruiter_decided_at: null,
              applied_at: '2027-01-01T09:00:00Z',
              snapshot_id: 'snap-b',
              first_name: 'Bob',
              last_name: 'Hidden',
              email: 'bob@hidden.example',
              phone: '555-0200',
              location: 'Secret Town',
              snapshot_payload: snapB,
            },
          ],
        };
      }
      if (/FROM evidence/i.test(sql)) {
        // Candidate A's 2 snapshot evidence rows are now ACCEPTED live,
        // yet B MUST remain sorted above A because B has 1 VERIFIED in snapshot vs A's 0!
        return {
          rowCount: 3,
          rows: [
            { id: '00000000-0000-4000-8000-0000000000e1', candidate_id: 'cand-a', review_status: 'ACCEPTED', evidence_type: 'GITHUB_REPO' },
            { id: '00000000-0000-4000-8000-0000000000e2', candidate_id: 'cand-a', review_status: 'ACCEPTED', evidence_type: 'GITHUB_REPO' },
            { id: '00000000-0000-4000-8000-0000000000e3', candidate_id: 'cand-b', review_status: 'ACCEPTED', evidence_type: 'GITHUB_REPO' },
          ],
        };
      }
      return { rowCount: 0, rows: [] };
    };

    try {
      const result = await getVacancyV1Coverage('vac-1', 'comp-1');
      assert.equal(result.count, 2);

      // Snapshot sort: B (1 VERIFIED) stays BEFORE A (0 VERIFIED in snapshot, 2 VERIFIED live)
      assert.deepEqual(result.candidates.map((c) => c.targetId), ['tgt-b', 'tgt-a']);

      const rowA = result.candidates.find((c) => c.targetId === 'tgt-a');
      assert.equal(rowA.summary, '0 of 3 VERIFIED, 2 PENDING, 1 gaps');
      assert.deepEqual(rowA.live_review, {
        verified: 2,
        pending: 0,
        gaps: 1,
        summary: '2 of 3 VERIFIED',
        label: 'Reviewed after apply',
        reviewed_after_apply: true,
      });

      // Blind screening check: identity redacted and no PII inside live_review
      assert.equal(rowA.identityRevealed, false);
      assert.equal(rowA.first_name, '');
      assert.equal(rowA.email, '');
      assert.equal(JSON.stringify(rowA.live_review).includes('Alice'), false);
      assert.equal(JSON.stringify(rowA.live_review).includes('alice@secret.example'), false);

      const rowB = result.candidates.find((c) => c.targetId === 'tgt-b');
      assert.equal(rowB.summary, '1 of 3 VERIFIED, 0 PENDING, 2 gaps');
      assert.equal(rowB.live_review.reviewed_after_apply, false);
      assert.equal(rowB.live_review.summary, '1 of 3 VERIFIED');
    } finally {
      pool.query = originalQuery;
    }
  });

  test('B4: candidatePortal routes never expose live_review', () => {
    const portalSrc = fs.readFileSync(path.join(__dirname, '../src/routes/candidatePortal.js'), 'utf8');
    assert.equal(portalSrc.includes('live_review'), false);
    assert.equal(portalSrc.includes('v1CoverageService'), false);
  });

  test('C1: decision validation and ON_HOLD/HOLD mapping stay intact', () => {
    const hold = validateV1Decision({ decision: 'HOLD', reason: 'Awaiting second reviewer' });
    assert.equal(hold.ok, true);
    assert.equal(hold.storedDecision, 'ON_HOLD');
    assert.equal(toPublicDecision('ON_HOLD'), 'HOLD');
  });

  test('C2: migrate_v56.js is idempotent and registered without touching migrate_v55.js', () => {
    const v56Src = fs.readFileSync(path.join(__dirname, '../src/database/migrate_v56.js'), 'utf8');
    assert.match(v56Src, /ALTER TABLE targets[\s\S]*ADD COLUMN IF NOT EXISTS decision_snapshot_id UUID REFERENCES application_snapshots\(id\)/i);
    assert.match(v56Src, /ALTER TABLE hiring_outcomes[\s\S]*ADD COLUMN IF NOT EXISTS decision_snapshot_id UUID REFERENCES application_snapshots\(id\)/i);
    assert.match(v56Src, /CREATE INDEX IF NOT EXISTS idx_targets_decision_snapshot_id/i);
    assert.match(v56Src, /CREATE INDEX IF NOT EXISTS idx_hiring_outcomes_decision_snapshot_id/i);

    const { MIGRATIONS } = require('../src/database/migrate_all');
    assert.ok(MIGRATIONS.some((m) => m.version === 'v55' && m.file === 'migrate_v55.js'));
    assert.ok(MIGRATIONS.some((m) => m.version === 'v56' && m.file === 'migrate_v56.js'));

    const { REQUIRED_COLUMNS } = require('../src/database/verify_schema');
    assert.ok(REQUIRED_COLUMNS.some((c) => c.table === 'targets' && c.column === 'decision_snapshot_id'));
    assert.ok(REQUIRED_COLUMNS.some((c) => c.table === 'hiring_outcomes' && c.column === 'decision_snapshot_id'));
  });

  test('C3: shortlistService.recordHiringOutcome stores decision_snapshot_id equal to target.snapshot_id and preserves it on re-decision', async () => {
    const shortlistService = require('../src/services/shortlistService');
    const originalConnect = pool.connect.bind(pool);
    const originalQuery = pool.query.bind(pool);

    const state = {
      snapshot_id: 'snap-orig-1111',
      decision_snapshot_id: null,
      hiringOutcomes: [],
      auditDetails: [],
      updateSqls: [],
    };

    const mockClient = {
      query: async (sql, params) => {
        if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(sql.trim())) return { rowCount: 0, rows: [] };
        if (/FROM targets t/i.test(sql)) {
          return {
            rowCount: 1,
            rows: [{
              id: 'tgt-1',
              candidate_id: 'cand-1',
              company_id: 'comp-1',
              old_status: 'APPLIED',
              snapshot_id: state.snapshot_id,
              decision_snapshot_id: state.decision_snapshot_id,
            }],
          };
        }
        if (/FROM applications/i.test(sql)) return { rowCount: 0, rows: [] };
        if (/INSERT INTO hiring_outcomes/i.test(sql)) {
          const rec = { id: 'ho-1', decision: params[5], decision_snapshot_id: params[8] };
          state.hiringOutcomes.push(rec);
          return { rowCount: 1, rows: [rec] };
        }
        if (/UPDATE targets/i.test(sql)) {
          state.updateSqls.push({ sql, params });
          // Simulate SQL: decision_snapshot_id = COALESCE(decision_snapshot_id, $3)
          if (state.decision_snapshot_id === null) {
            state.decision_snapshot_id = params[2];
          }
          return { rowCount: 1, rows: [] };
        }
        if (/INSERT INTO audit_logs/i.test(sql)) {
          state.auditDetails.push(JSON.parse(params[12]));
          return { rowCount: 1, rows: [] };
        }
        return { rowCount: 0, rows: [] };
      },
      release: () => {},
    };

    pool.connect = async () => mockClient;
    pool.query = async () => ({ rowCount: 0, rows: [] });

    try {
      const first = await shortlistService.recordHiringOutcome(
        'vac-1',
        'tgt-1',
        'comp-1',
        { id: 'hr-1', email: 'hr@acme.test', first_name: 'HR', last_name: 'Lead', role: 'RECRUITER' },
        { decision: 'hold', reason: 'Awaiting second reviewer verification' }
      );
      assert.equal(first.decision_snapshot_id, 'snap-orig-1111');
      assert.equal(first.publicDecision, 'HOLD');
      assert.equal(state.decision_snapshot_id, 'snap-orig-1111');
      assert.equal(state.hiringOutcomes[0].decision_snapshot_id, 'snap-orig-1111');
      assert.equal(state.auditDetails[0].decisionSnapshotId, 'snap-orig-1111');
      assert.match(state.updateSqls[0].sql, /decision_snapshot_id\s*=\s*COALESCE\(decision_snapshot_id,/i);

      // Simulate candidate re-apply / new snapshot id appearing on target: stored decision_snapshot_id must NOT change
      state.snapshot_id = 'snap-new-9999';
      const second = await shortlistService.recordHiringOutcome(
        'vac-1',
        'tgt-1',
        'comp-1',
        { id: 'hr-1', email: 'hr@acme.test', first_name: 'HR', last_name: 'Lead', role: 'RECRUITER' },
        { decision: 'shortlisted', reason: 'Proceeding after verification' }
      );
      assert.equal(second.decision_snapshot_id, 'snap-orig-1111');
      assert.equal(state.decision_snapshot_id, 'snap-orig-1111');
      assert.equal(state.hiringOutcomes[1].decision_snapshot_id, 'snap-orig-1111');
    } finally {
      pool.connect = originalConnect;
      pool.query = originalQuery;
    }
  });

  test('C4: readiness.js POST /decision persists decision_snapshot_id (and preserves it on re-apply) & GET returns snapshot_summary and live_summary', async () => {
    const readinessRouter = require('../src/routes/readiness');
    const { createSnapshotForTarget } = require('../src/services/applicationSnapshotService');
    const originalQuery = pool.query.bind(pool);

    const getLayer = readinessRouter.stack.find(
      (l) => l.route && l.route.path === '/:vacancyId/candidates/:targetId' && l.route.methods.get
    );
    const postLayer = readinessRouter.stack.find(
      (l) => l.route && l.route.path === '/:vacancyId/candidates/:targetId/decision' && l.route.methods.post
    );
    assert.ok(getLayer, 'GET /:vacancyId/candidates/:targetId route must exist');
    assert.ok(postLayer, 'POST /:vacancyId/candidates/:targetId/decision route must exist');

    const getHandler = getLayer.route.stack[getLayer.route.stack.length - 1].handle;
    const postHandler = postLayer.route.stack[postLayer.route.stack.length - 1].handle;

    const snapPayload = buildSnapshotPayload({
      mustHaves: [
        { id: 'r1', name: 'Node.js', skill_key: 'nodejs', req_type: 'REQUIRED' },
        { id: 'r2', name: 'PostgreSQL', skill_key: 'postgresql', req_type: 'REQUIRED' },
        { id: 'r3', name: 'Docker', skill_key: 'docker', req_type: 'REQUIRED' },
      ],
      claims: [
        { id: 'c1', skill_name: 'Node.js', skill_key: 'nodejs', verification_status: 'CLAIMED' },
        { id: 'c2', skill_name: 'PostgreSQL', skill_key: 'postgresql', verification_status: 'CLAIMED' },
      ],
      evidence: [
        { id: 'ev-1', skill_claim_id: 'c1', skill_key: 'nodejs', evidence_type: 'GITHUB_REPO', review_status: 'SUBMITTED', external_url: 'https://github.com/octocat/n' },
        { id: 'ev-2', skill_claim_id: 'c2', skill_key: 'postgresql', evidence_type: 'GITHUB_REPO', review_status: 'SUBMITTED', external_url: 'https://github.com/octocat/p' },
      ],
      appliedAt: '2027-01-01T08:00:00Z',
    });

    const dbState = {
      snapshot_id: '11111111-1111-4111-8111-111111111111',
      decision_snapshot_id: null,
      recruiter_decision: null,
      status: 'APPLIED',
      auditDetails: [],
      snapInsertAttempts: 0,
    };

    const vacUuid = '22222222-2222-4222-8222-222222222222';
    const tgtUuid = '33333333-3333-4333-8333-333333333333';

    pool.query = async (sql, params) => {
      if (/FROM company_roles cr/i.test(sql)) {
        return { rowCount: 1, rows: [{ id: vacUuid, title: 'Backend Engineer' }] };
      }
      if (/FROM targets t[\s\S]*LEFT JOIN application_snapshots/i.test(sql)) {
        return {
          rowCount: 1,
          rows: [{
            target_id: tgtUuid,
            candidate_id: 'cand-1',
            company_id: 'comp-1',
            vacancy_id: vacUuid,
            target_status: dbState.status,
            targeted_at: '2027-01-01T08:00:00Z',
            last_activity_at: '2027-01-01T09:00:00Z',
            recruiter_notes: null,
            recruiter_decision: dbState.recruiter_decision,
            recruiter_decided_at: null,
            snapshot_id: dbState.snapshot_id,
            decision_snapshot_id: dbState.decision_snapshot_id,
            snapshot_payload: snapPayload,
            first_name: 'Alice',
            last_name: 'Secret',
            email: 'alice@secret.test',
          }],
        };
      }
      if (/FROM requirements r/i.test(sql)) return { rowCount: 0, rows: [] };
      if (/FROM evidence/i.test(sql)) {
        return {
          rowCount: 2,
          rows: [
            { id: 'ev-1', requirement_id: 'r1', review_status: 'ACCEPTED', evidence_type: 'GITHUB_REPO' },
            { id: 'ev-2', requirement_id: 'r2', review_status: 'ACCEPTED', evidence_type: 'GITHUB_REPO' },
          ],
        };
      }
      if (/FROM assessment_attempts/i.test(sql)) return { rowCount: 0, rows: [] };
      if (/FROM practice_attempts/i.test(sql)) return { rowCount: 1, rows: [{ total_attempts: 0, completed_sets: 0, best_score: null }] };
      if (/SELECT recruiter_decision FROM targets/i.test(sql)) {
        return { rowCount: 1, rows: [{ recruiter_decision: dbState.recruiter_decision }] };
      }
      if (/SELECT t\.id, t\.candidate_id, t\.status AS old_status, t\.snapshot_id/i.test(sql)) {
        return {
          rowCount: 1,
          rows: [{
            id: tgtUuid,
            candidate_id: 'cand-1',
            old_status: dbState.status,
            snapshot_id: dbState.snapshot_id,
            decision_snapshot_id: dbState.decision_snapshot_id,
            candidate_email: 'alice@secret.test',
            vacancy_title: 'Backend Engineer',
            company_name: 'Acme',
          }],
        };
      }
      if (/UPDATE targets[\s\S]*decision_snapshot_id = COALESCE/i.test(sql)) {
        dbState.status = params[0];
        dbState.recruiter_decision = params[1];
        if (dbState.decision_snapshot_id === null) dbState.decision_snapshot_id = params[3];
        return { rowCount: 1, rows: [] };
      }
      if (/INSERT INTO audit_logs/i.test(sql)) {
        dbState.auditDetails.push(JSON.parse(params[9]));
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    };

    const makeRes = () => {
      const out = { statusCode: 200, body: null };
      out.status = (c) => { out.statusCode = c; return out; };
      out.json = (d) => { out.body = d; return out; };
      return out;
    };

    try {
      // 1. POST decision -> stores decision_snapshot_id = target.snapshot_id
      const resPost = makeRes();
      await postHandler(
        {
          params: { vacancyId: vacUuid, targetId: tgtUuid },
          body: { decision: 'HOLD', reason: 'Holding for second reviewer check' },
          companyMembership: { company_id: 'comp-1' },
          user: { id: 'hr-1', email: 'hr@acme.test', first_name: 'HR', last_name: 'User' },
        },
        resPost
      );
      assert.equal(resPost.statusCode, 200);
      assert.equal(resPost.body.decision, 'HOLD');
      assert.equal(resPost.body.storedDecision, 'ON_HOLD');
      assert.equal(resPost.body.decision_snapshot_id, '11111111-1111-4111-8111-111111111111');
      assert.equal(dbState.status, 'HOLD');
      assert.equal(dbState.decision_snapshot_id, '11111111-1111-4111-8111-111111111111');
      assert.equal(dbState.auditDetails[0].decisionSnapshotId, '11111111-1111-4111-8111-111111111111');

      // 2. Simulate re-apply (createSnapshotForTarget is idempotent and returns existing snapshot, never creating a second row)
      const reapplyClient = {
        query: async (sql) => {
          if (/SELECT id, payload, created_at FROM application_snapshots/i.test(sql)) {
            return { rowCount: 1, rows: [{ id: dbState.snapshot_id, payload: snapPayload, created_at: '2027-01-01T08:00:00Z' }] };
          }
          if (/INSERT INTO application_snapshots/i.test(sql)) {
            dbState.snapInsertAttempts += 1;
          }
          return { rowCount: 0, rows: [] };
        },
      };
      const snapAfterReapply = await createSnapshotForTarget(reapplyClient, tgtUuid, { candidateId: 'cand-1', vacancyId: vacUuid });
      assert.equal(snapAfterReapply.id, '11111111-1111-4111-8111-111111111111');
      assert.equal(dbState.snapInsertAttempts, 0);
      assert.equal(dbState.decision_snapshot_id, '11111111-1111-4111-8111-111111111111');

      // 3. GET HR decision view -> returns snapshot_summary, live_summary, and decision_snapshot_id
      const resGet = makeRes();
      await getHandler(
        {
          params: { vacancyId: vacUuid, targetId: tgtUuid },
          companyMembership: { company_id: 'comp-1' },
        },
        resGet
      );
      assert.equal(resGet.statusCode, 200);
      assert.equal(resGet.body.snapshot_id, '11111111-1111-4111-8111-111111111111');
      assert.equal(resGet.body.decision_snapshot_id, '11111111-1111-4111-8111-111111111111');
      assert.equal(resGet.body.snapshot_summary, '0 of 3 VERIFIED, 2 PENDING, 1 gaps');
      assert.equal(resGet.body.live_summary, '2 of 3 VERIFIED');
      assert.equal(resGet.body.live_review.reviewed_after_apply, true);
      assert.equal(resGet.body.candidate.first_name, '');
    } finally {
      pool.query = originalQuery;
    }
  });
});
