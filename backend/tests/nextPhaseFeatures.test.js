'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../src/database/pool');
const {
  buildInterviewPrepPacket,
  analyzeScorecardCalibration,
  buildTimebox,
} = require('../src/config/interviewPrep');
const { analyzeDecisionIntegrity } = require('../src/config/fairnessAudit');
const interviewsRouter = require('../src/routes/interviews');
const reportsRouter = require('../src/routes/reports');

function findRouteHandler(router, method, path) {
  const layer = router.stack.find(
    (l) => l.route && l.route.path === path && l.route.methods[method.toLowerCase()]
  );
  assert.ok(layer, `Route ${method.toUpperCase()} ${path} not found`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

function makeMockRes() {
  let statusCode = 200;
  let body = null;
  return {
    get statusCode() { return statusCode; },
    get body() { return body; },
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; return this; },
  };
}

function makeCompanyReq({ params = {}, companyId = 'company-a' } = {}) {
  return {
    params,
    query: {},
    body: {},
    user: { id: 'user-1', role: 'COMPANY_OWNER' },
    companyMembership: { company_id: companyId, member_role: 'COMPANY_OWNER', is_active: true },
  };
}

describe('Evidence-Driven Interview Prep Packet', () => {
  it('separates verified strengths, unverified claims, and gaps while hiding PRIVATE/WITHDRAWN evidence', () => {
    const packet = buildInterviewPrepPacket({
      interview: { id: 'int-1', duration_mins: 60, status: 'Scheduled' },
      candidateDisplayName: 'Candidate AB12CD',
      identityRevealed: false,
      vacancyTitle: 'Backend Engineer',
      requirements: [
        { id: 'r1', name: 'Node.js', category: 'Technical', req_type: 'Required', priority: 'High' },
        { id: 'r2', name: 'PostgreSQL', category: 'Technical', req_type: 'Required', priority: 'High' },
        { id: 'r3', name: 'Kubernetes', category: 'DevOps', req_type: 'Preferred', priority: 'Low' },
        { id: 'r4', name: 'Redis', category: 'Technical', req_type: 'Required', priority: 'Medium' },
      ],
      evidence: [
        { requirement_id: 'r1', review_status: 'APPROVED', visibility: 'SHARED', title: 'Production API' },
        { requirement_id: 'r2', review_status: 'SUBMITTED', visibility: 'SHARED', evidence_type: 'SELF_CLAIM', external_url: 'https://github.com/a/b', title: 'SQL Claim' },
        { requirement_id: 'r3', review_status: 'APPROVED', visibility: 'PRIVATE', title: 'Secret Private Repo' },
        { requirement_id: 'r4', review_status: 'WITHDRAWN', visibility: 'SHARED', title: 'Withdrawn Item' },
      ],
      assessmentScore: 84,
      scorecards: [
        { overall: 90, recommendation: 'YES' },
        { overall: 55, recommendation: 'NO' },
      ],
    });

    assert.equal(packet.verifiedStrengths.length, 1);
    assert.equal(packet.verifiedStrengths[0].name, 'Node.js');
    assert.equal(packet.claimsToProbe.length, 1);
    assert.equal(packet.claimsToProbe[0].name, 'PostgreSQL');
    assert.equal(packet.skillGaps.length, 2); // Kubernetes (private excluded) + Redis (withdrawn excluded)
    assert.ok(packet.verificationPrompts.some((p) => p.skill === 'PostgreSQL'));
    assert.equal(packet.assessmentSnapshot.overallScore, 84);
    assert.equal(packet.calibration.needsCalibration, true);
    assert.equal(packet.calibration.spread, 35);
    assert.equal('autoDecision' in packet, false);
    assert.equal('recommendedHire' in packet, false);
  });

  it('allocates timebox minutes summing cleanly to interview duration', () => {
    const plan = buildTimebox(60, { verifiedCount: 2, probeCount: 3, gapCount: 1 });
    const total = plan.reduce((sum, seg) => sum + seg.minutes, 0);
    assert.equal(total, 60);
  });

  it('marks aligned scorecards as not needing calibration', () => {
    const cal = analyzeScorecardCalibration([{ overall: 78 }, { overall: 86 }]);
    assert.equal(cal.needsCalibration, false);
    assert.equal(cal.spread, 8);
    assert.equal(cal.averageScore, 82);
  });
});

describe('Hiring Process Integrity Analyzer', () => {
  it('flags high-evidence rejections without notes, unreviewed evidence, and scorecard divergence', () => {
    const report = analyzeDecisionIntegrity({
      decisions: [
        { candidateLabel: 'Candidate 111111', vacancyTitle: 'SWE', decision: 'REJECTED', notes: '', rejectionReasons: [], coveragePct: 80, unreviewedSharedEvidenceCount: 2 },
        { candidateLabel: 'Candidate 222222', vacancyTitle: 'SWE', decision: 'REJECTED', notes: 'Role requires Go.', rejectionReasons: ['MISSING_REQUIRED'], coveragePct: 75, unreviewedSharedEvidenceCount: 0 },
      ],
      interviews: [
        { id: 'i1', status: 'Completed', scorecardCount: 2 },
        { id: 'i2', status: 'Completed', scorecardCount: 0 },
      ],
      scorecardGroups: [
        { candidateLabel: 'Candidate 333333', vacancyTitle: 'SWE', scores: [88, 52] },
      ],
    });

    assert.equal(report.summary.structuredFeedbackRatePct, 50);
    assert.equal(report.summary.scorecardCompletionRatePct, 50);
    assert.equal(report.summary.decisionsWithUnreviewedEvidence, 1);
    assert.equal(report.summary.divergentInterviews, 1);
    assert.ok(report.alerts.some((a) => a.type === 'HIGH_EVIDENCE_REJECTION_NO_NOTE' && a.candidateLabel === 'Candidate 111111'));
    assert.ok(!report.alerts.some((a) => a.type === 'HIGH_EVIDENCE_REJECTION_NO_NOTE' && a.candidateLabel === 'Candidate 222222'));
    assert.ok(report.alerts.some((a) => a.type === 'DECISION_WITH_UNREVIEWED_EVIDENCE'));
    assert.ok(report.alerts.some((a) => a.type === 'INTERVIEWER_SCORECARD_DIVERGENCE'));
  });
});

describe('Next-phase protected endpoints', () => {
  const origQuery = pool.query;

  afterEach(() => {
    pool.query = origQuery;
  });

  it('GET /api/interviews/:id/prep-packet enforces tenant isolation and blind screening', async () => {
    const handler = findRouteHandler(interviewsRouter, 'get', '/:id/prep-packet');

    pool.query = async () => ({ rows: [], rowCount: 0 });
    let res = makeMockRes();
    await handler(makeCompanyReq({ params: { id: 'foreign-int' } }), res);
    assert.equal(res.statusCode, 404);

    pool.query = async (sql) => {
      if (sql.includes('FROM interviews i')) {
        return {
          rows: [{
            id: 'int-10',
            application_id: 'app-10',
            scheduled_at: '2027-02-20T10:00:00Z',
            duration_mins: 45,
            status: 'Scheduled',
            video_link: 'https://meet.example.com/10',
            candidate_id: 'cand-secret',
            role_id: 'role-10',
            candidate_first: 'Hidden',
            candidate_last: 'Person',
            vacancy_title: 'Security Engineer',
            identity_revealed: false,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM requirements')) {
        return { rows: [{ id: 'req-1', name: 'AppSec', category: 'Security', req_type: 'Required', priority: 'High' }] };
      }
      if (sql.includes('FROM evidence')) {
        return { rows: [{ id: 'ev-1', requirement_id: 'req-1', status: 'Supporting', review_status: 'APPROVED', visibility: 'SHARED', title: 'Threat Model' }] };
      }
      if (sql.includes('FROM assessment_results')) {
        return { rows: [{ overall_score: 91 }] };
      }
      if (sql.includes('FROM interview_scorecards')) {
        return { rows: [{ overall: 82, recommendation: 'YES', submitted_at: '2027-02-19T10:00:00Z' }] };
      }
      return { rows: [] };
    };

    res = makeMockRes();
    await handler(makeCompanyReq({ params: { id: 'int-10' } }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.identityRevealed, false);
    assert.doesNotMatch(JSON.stringify(res.body), /Hidden/);
    assert.doesNotMatch(JSON.stringify(res.body), /Person/);
    assert.match(res.body.candidateDisplayName, /^Candidate [A-F0-9]{6}$/);
    assert.equal(res.body.assessmentSnapshot.overallScore, 91);
    assert.equal(res.body.verifiedStrengths.length, 1);
  });

  it('GET /api/reports/process-integrity returns anonymized process consistency metrics', async () => {
    const handler = findRouteHandler(reportsRouter, 'get', '/process-integrity');
    pool.query = async (sql) => {
      if (sql.includes('FROM targets t')) {
        return {
          rows: [{
            candidate_id: 'real-cand-uuid-should-not-leak',
            decision: 'REJECTED',
            notes: '',
            rejection_reasons: [],
            vacancy_title: 'SRE',
            total_reqs: 4,
            supported_reqs: 3,
            unreviewed_shared: 1,
          }],
        };
      }
      if (sql.includes('AS scorecard_count')) {
        return { rows: [{ id: 'i1', status: 'Completed', scorecard_count: 1 }] };
      }
      if (sql.includes('ARRAY_AGG(s.overall')) {
        return { rows: [{ id: 'i1', candidate_id: 'real-cand-uuid-should-not-leak', vacancy_title: 'SRE', scores: [92, 60] }] };
      }
      return { rows: [] };
    };

    const res = makeMockRes();
    await handler(makeCompanyReq(), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.summary.structuredFeedbackRatePct, 0);
    assert.equal(res.body.summary.scorecardCompletionRatePct, 100);
    assert.equal(res.body.summary.divergentInterviews, 1);
    assert.doesNotMatch(JSON.stringify(res.body), /real-cand-uuid-should-not-leak/);
  });
});
