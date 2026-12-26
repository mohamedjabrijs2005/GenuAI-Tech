process.env.NODE_ENV = 'test';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const pool = require('../src/database/pool');
const { parseResumeText } = require('../src/services/resumeService');
const { computeProofForRequirement } = require('../src/services/skillProofService');
const {
  buildCandidateSkillProfile,
  getCandidateSkillProfile,
  submitSkillEvidence,
  reviewEvidenceDecision,
  createVerificationAppeal,
  resolveVerificationAppeal,
} = require('../src/services/skillVerificationService');
const {
  canTransitionEvidenceStatus,
  isSafeHttpUrl,
  evaluateEvidenceSignals,
  inferProofDimension,
} = require('../src/config/skillVerification');

const originalQuery = pool.query;
const originalConnect = pool.connect;

afterEach(() => {
  pool.query = originalQuery;
  pool.connect = originalConnect;
});

function makeWorkflowStore() {
  return {
    claims: [],
    evidence: [],
    appeals: [],
    auditLogs: [],
    assessments: [],
    targets: [
      { id: 'tgt-1', candidate_id: 'cand-1', company_id: 'co-1', vacancy_id: 'vac-1', vacancy_version_id: 'vv-1' },
    ],
    requirements: [
      { id: 'req-node', role_id: 'vac-1', name: 'Node.js', skill_key: 'nodejs', importance: 'REQUIRED', mapping_status: 'mapped' },
      { id: 'req-sql', role_id: 'vac-1', name: 'PostgreSQL', skill_key: 'postgresql', importance: 'REQUIRED', mapping_status: 'mapped' },
    ],
    seq: 1,
  };
}

function attachMockDb(store) {
  const exec = async (sql, params = []) => {
    const q = String(sql).trim();
    if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK') return { rows: [], rowCount: 0 };

    if (q.includes('FROM public.skills')) {
      return {
        rowCount: 2,
        rows: [
          { skill_key: 'nodejs', display_name: 'Node.js', category: 'Backend' },
          { skill_key: 'postgresql', display_name: 'PostgreSQL', category: 'Database' },
        ],
      };
    }
    if (q.includes('FROM public.skill_aliases')) {
      return { rowCount: 0, rows: [] };
    }
    if (q.includes('FROM targets WHERE candidate_id = $1 AND company_id = $2')) {
      const hit = store.targets.some((t) => t.candidate_id === params[0] && t.company_id === params[1]);
      return { rowCount: hit ? 1 : 0, rows: hit ? [{ '?column?': 1 }] : [] };
    }
    if (q.includes('FROM targets WHERE id = $1 AND candidate_id = $2')) {
      const rows = store.targets.filter((t) => t.id === params[0] && t.candidate_id === params[1]);
      return { rowCount: rows.length, rows };
    }
    if (q.includes('FROM targets WHERE id = $1')) {
      const rows = store.targets.filter((t) => t.id === params[0]);
      return { rowCount: rows.length, rows };
    }
    if (q.includes('FROM requirements WHERE id = $1')) {
      const rows = store.requirements.filter((r) => r.id === params[0]);
      return { rowCount: rows.length, rows };
    }
    if (q.includes('FROM requirements') && q.includes('WHERE role_id = $1')) {
      const rows = store.requirements.filter((r) => r.role_id === params[0]);
      return { rowCount: rows.length, rows };
    }
    if (q.includes('FROM skill_claims') && q.includes('LOWER(TRIM(skill_name))')) {
      const rows = store.claims.filter(
        (c) => c.candidate_id === params[0] && c.skill_name.trim().toLowerCase() === String(params[1]).trim().toLowerCase() && !c.withdrawn_at
      );
      return { rowCount: rows.length, rows };
    }
    if (q.startsWith('INSERT INTO skill_claims')) {
      const row = {
        id: `claim-${store.seq++}`,
        candidate_id: params[0],
        skill_name: params[1],
        skill_key: params[2],
        skill_category: params[3],
        source: 'manual',
        confirmed_by_candidate: true,
        verification_status: 'CLAIMED',
        project_ownership_status: 'NOT_VERIFIED',
        withdrawn_at: null,
        created_at: new Date().toISOString(),
      };
      store.claims.push(row);
      return { rowCount: 1, rows: [row] };
    }
    if (q.includes('FROM skill_claims') && q.includes('WHERE candidate_id = $1')) {
      const rows = store.claims.filter((c) => c.candidate_id === params[0] && !c.withdrawn_at);
      return { rowCount: rows.length, rows };
    }
    if (q.startsWith('UPDATE skill_claims') && q.includes("SET verification_status = 'VERIFIED'")) {
      const c = store.claims.find((x) => x.id === params[4]);
      if (c) {
        c.verification_status = 'VERIFIED';
        c.verified_evidence_id = params[0];
        c.verification_method = params[1];
        c.verified_by = params[2];
        c.verified_at = new Date().toISOString();
        if (params[3]) c.project_ownership_status = 'VERIFIED';
        c.rejection_reason = null;
      }
      return { rowCount: c ? 1 : 0, rows: c ? [c] : [] };
    }
    if (q.startsWith('UPDATE skill_claims') && q.includes("ELSE 'REJECTED' END")) {
      const c = store.claims.find((x) => x.id === params[1]);
      if (c && c.verification_status !== 'VERIFIED') {
        c.verification_status = 'REJECTED';
        c.rejection_reason = params[0];
        if (c.project_ownership_status !== 'VERIFIED') c.project_ownership_status = 'REJECTED';
      }
      return { rowCount: c ? 1 : 0, rows: c ? [c] : [] };
    }

    // Duplicate evidence check
    if (q.includes('SELECT id, review_status, title FROM evidence')) {
      const [candId, scope, normTitle, normUrl, normHash] = params;
      const rows = store.evidence.filter((e) => {
        if (e.candidate_id !== candId) return false;
        if (e.review_status === 'WITHDRAWN' || e.review_status === 'REJECTED') return false;
        const evScope = e.requirement_id ? String(e.requirement_id) : (e.skill_key || '');
        if (evScope !== String(scope || '')) return false;
        const matchTitle = e.title.trim().toLowerCase().replace(/\s+/g, ' ') === normTitle;
        const matchUrl = normUrl && String(e.external_url || '').trim().toLowerCase().replace(/\/+$/, '') === normUrl;
        const matchHash = normHash && String(e.file_hash || '').trim().toLowerCase() === normHash;
        return matchTitle || matchUrl || matchHash;
      });
      return { rowCount: rows.length, rows };
    }
    // Previous rejected check
    if (q.includes("AND review_status = 'REJECTED'")) {
      const [candId, scope] = params;
      const rows = store.evidence.filter((e) => {
        if (e.candidate_id !== candId || e.review_status !== 'REJECTED') return false;
        const evScope = e.requirement_id ? String(e.requirement_id) : (e.skill_key || '');
        return evScope === String(scope || '');
      });
      return { rowCount: rows.length, rows };
    }
    if (q.startsWith('INSERT INTO evidence')) {
      const row = {
        id: `ev-${store.seq++}`,
        target_id: params[0],
        candidate_id: params[1],
        company_id: params[2],
        vacancy_id: params[3],
        vacancy_version_id: params[4],
        requirement_id: params[5],
        skill_key: params[6],
        skill_claim_id: params[7],
        evidence_type: params[8],
        proof_dimension: params[9],
        visibility: params[10],
        title: params[11],
        description: params[12],
        external_url: params[13],
        file_url: params[14],
        file_hash: params[15],
        metadata: JSON.parse(params[16] || '{}'),
        integrity_signals: JSON.parse(params[17] || '[]'),
        review_status: 'SUBMITTED',
        verification_method: null,
        reviewed_by: null,
        reviewed_at: null,
        reviewer_note: null,
        submitted_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };
      store.evidence.push(row);
      return { rowCount: 1, rows: [row] };
    }
    if (q.includes('FROM evidence e') && q.includes('WHERE e.id = $1')) {
      const rows = store.evidence.filter((e) => e.id === params[0]);
      return { rowCount: rows.length, rows };
    }
    if (q.includes('FROM evidence e') && q.includes('WHERE e.candidate_id = $1')) {
      let rows = store.evidence.filter((e) => e.candidate_id === params[0] && e.review_status !== 'WITHDRAWN');
      if (q.includes("!= 'PRIVATE'")) {
        rows = rows.filter((e) => e.visibility !== 'PRIVATE' && e.company_id === params[1]);
      }
      return {
        rowCount: rows.length,
        rows: rows.map((e) => ({
          ...e,
          requirement_name: store.requirements.find((r) => r.id === e.requirement_id)?.name || null,
          reviewer_name: e.reviewed_by ? 'Reviewer User' : null,
        })),
      };
    }
    if (q.includes('FROM evidence e') && q.includes('WHERE e.target_id = $1')) {
      const rows = store.evidence.filter((e) => e.target_id === params[0] && e.review_status !== 'WITHDRAWN');
      return { rowCount: rows.length, rows };
    }
    if (q.startsWith('UPDATE evidence')) {
      const ev = store.evidence.find((e) => e.id === params[4]);
      if (ev) {
        ev.review_status = params[0];
        if (params[1]) ev.verification_method = params[1];
        ev.reviewed_by = params[2];
        ev.reviewed_at = new Date().toISOString();
        ev.reviewer_note = params[3];
      }
      return { rowCount: ev ? 1 : 0, rows: ev ? [ev] : [] };
    }
    if (q.includes('FROM evidence') && q.includes('WHERE id = $1 AND candidate_id = $2')) {
      const rows = store.evidence.filter((e) => e.id === params[0] && e.candidate_id === params[1]);
      return { rowCount: rows.length, rows };
    }
    if (q.includes('FROM assessment_requirement_scores')) {
      let rows = store.assessments;
      if (q.includes('WHERE aa.candidate_id = $1')) {
        rows = rows.filter((a) => a.candidate_id === params[0]);
        if (q.includes('AND aa.company_id = $2')) {
          rows = rows.filter((a) => a.company_id === params[1]);
        }
      } else if (q.includes('WHERE aa.target_id = $1')) {
        rows = rows.filter((a) => a.target_id === params[0]);
      }
      return { rowCount: rows.length, rows };
    }
    if (q.includes('FROM skill_verification_appeals') && q.includes("IN ('OPEN', 'UNDER_REVIEW')")) {
      const rows = store.appeals.filter((a) => a.evidence_id === params[0] && ['OPEN', 'UNDER_REVIEW'].includes(a.status));
      return { rowCount: rows.length, rows };
    }
    if (q.includes('FROM skill_verification_appeals') && (q.includes('WHERE id = $1') || q.includes('WHERE a.id = $1'))) {
      const rows = store.appeals
        .filter((a) => a.id === params[0])
        .map((a) => {
          const ev = store.evidence.find((e) => e.id === a.evidence_id) || {};
          return {
            ...a,
            target_id: ev.target_id || null,
            requirement_id: ev.requirement_id || null,
            skill_key: ev.skill_key || null,
            skill_claim_id: ev.skill_claim_id || a.skill_claim_id || null,
            evidence_type: ev.evidence_type || null,
            proof_dimension: ev.proof_dimension || null,
            visibility: ev.visibility || 'SHARED',
            review_status: ev.review_status || null,
            title: ev.title || null,
          };
        });
      return { rowCount: rows.length, rows };
    }
    if (q.includes('FROM skill_verification_appeals a') && q.includes('WHERE a.candidate_id = $1')) {
      let rows = store.appeals.filter((a) => a.candidate_id === params[0]);
      if (q.includes('AND a.company_id = $2')) rows = rows.filter((a) => a.company_id === params[1]);
      return { rowCount: rows.length, rows };
    }
    if (q.startsWith('INSERT INTO skill_verification_appeals')) {
      const row = {
        id: `appeal-${store.seq++}`,
        evidence_id: params[0],
        skill_claim_id: params[1],
        candidate_id: params[2],
        company_id: params[3],
        reason: params[4],
        supporting_url: params[5],
        status: 'OPEN',
        created_at: new Date().toISOString(),
      };
      store.appeals.push(row);
      return { rowCount: 1, rows: [row] };
    }
    if (q.startsWith('UPDATE skill_verification_appeals')) {
      const ap = store.appeals.find((a) => a.id === params[3]);
      if (ap) {
        ap.status = params[0];
        ap.resolution_note = params[1];
        ap.resolved_by = params[2];
        ap.resolved_at = new Date().toISOString();
      }
      return { rowCount: ap ? 1 : 0, rows: ap ? [ap] : [] };
    }
    if (q.includes('INSERT INTO audit_logs')) {
      store.auditLogs.push({ action: params[6], entityType: params[7], entityId: params[8], oldStatus: params[9], newStatus: params[10], reason: params[11] });
      return { rowCount: 1, rows: [{ id: `audit-${store.auditLogs.length}` }] };
    }
    return { rowCount: 0, rows: [] };
  };

  pool.query = exec;
  pool.connect = async () => ({ query: exec, release() {} });
}

describe('Candidate Skill Verification System', () => {
  test('full 10-step workflow keeps claim, assessment performance, and project ownership distinct', async () => {
    const store = makeWorkflowStore();
    attachMockDb(store);

    const candidateUser = { id: 'u-cand-1', email: 'cand@example.com', role: 'CANDIDATE', first_name: 'Ana', last_name: 'Dev' };
    const reviewerUser = { id: 'u-rev-1', email: 'rev@co1.com', role: 'RECRUITER', first_name: 'Sam', last_name: 'Lead' };
    const membership = { company_id: 'co-1', member_role: 'RECRUITER' };

    // 1-2. Resume parsing extracts skill names only (never assessed or verified)
    const parsed = parseResumeText('Built APIs with Node.js and PostgreSQL', ['Node.js', 'PostgreSQL']);
    assert.ok(parsed.skills.includes('Node.js'));
    assert.ok(parsed.skills.includes('PostgreSQL'));

    // 3. Seed resume claim -> appears strictly as CLAIMED
    store.claims.push({
      id: 'claim-resume-node',
      candidate_id: 'cand-1',
      skill_name: 'Node.js',
      skill_key: 'nodejs',
      skill_category: 'Backend',
      source: 'resume',
      confirmed_by_candidate: false,
      verification_status: 'CLAIMED',
      project_ownership_status: 'NOT_VERIFIED',
      withdrawn_at: null,
    });
    let profile = await getCandidateSkillProfile('cand-1', { viewer: 'candidate' });
    const initialNode = profile.skills.find((s) => s.skillKey === 'nodejs');
    assert.equal(initialNode.verificationStatus, 'CLAIMED');
    assert.equal(initialNode.assessmentPerformance.status, 'NOT_ASSESSED');
    assert.equal(initialNode.projectOwnership.status, 'NOT_VERIFIED');

    // 4. Submit project evidence (GitHub repo) for Node.js
    const submitted = await submitSkillEvidence('cand-1', candidateUser, {
      targetId: 'tgt-1',
      requirementId: 'req-node',
      skillName: 'Node.js',
      evidenceType: 'GITHUB_REPO',
      title: 'Order API Microservice',
      description: 'Authored Express REST endpoints, migrations, and unit tests in production.',
      externalUrl: 'https://github.com/anadev/order-api',
      visibility: 'SHARED',
    });
    assert.equal(submitted.review_status, 'SUBMITTED');
    assert.equal(submitted.proof_dimension, 'PROJECT_OWNERSHIP');

    // Also submit PRIVATE evidence for PostgreSQL (must NOT appear to company)
    await submitSkillEvidence('cand-1', candidateUser, {
      targetId: 'tgt-1',
      requirementId: 'req-sql',
      skillName: 'PostgreSQL',
      evidenceType: 'WORK_SAMPLE',
      title: 'Private Internal Schema Export',
      description: 'Confidential company query tuning notes kept private.',
      visibility: 'PRIVATE',
    });

    // 5-6. Complete assessment -> score tied to exact winning attemptId; project ownership stays NOT_VERIFIED
    store.assessments.push(
      {
        candidate_id: 'cand-1',
        company_id: 'co-1',
        target_id: 'tgt-1',
        requirement_id: 'req-node',
        requirement_name: 'Node.js',
        requirement_skill_key: 'nodejs',
        attempt_id: 'attempt-old-low',
        score: 45,
        max_score: 100,
        grading_status: 'FULLY_GRADED',
        submitted_at: '2026-01-01T10:00:00Z',
      },
      {
        candidate_id: 'cand-1',
        company_id: 'co-1',
        target_id: 'tgt-1',
        requirement_id: 'req-node',
        requirement_name: 'Node.js',
        requirement_skill_key: 'nodejs',
        attempt_id: 'attempt-best-88',
        score: 88,
        max_score: 100,
        grading_status: 'FULLY_GRADED',
        submitted_at: '2026-01-10T10:00:00Z',
      }
    );

    profile = await getCandidateSkillProfile('cand-1', { viewer: 'candidate' });
    const assessedNode = profile.skills.find((s) => s.skillKey === 'nodejs');
    assert.equal(assessedNode.verificationStatus, 'ASSESSED');
    assert.equal(assessedNode.assessmentPerformance.attemptId, 'attempt-best-88');
    assert.equal(assessedNode.assessmentPerformance.score, 88);
    assert.equal(assessedNode.projectOwnership.status, 'PENDING_REVIEW');

    // 7-9. Authorized reviewer accepts GitHub evidence -> VERIFIED + audit trail + projectOwnership VERIFIED
    const reviewRes = await reviewEvidenceDecision(submitted.id, reviewerUser, {
      companyMembership: membership,
      decision: 'ACCEPTED',
      verificationMethod: 'GITHUB_HISTORY_REVIEW',
      reviewerNote: 'Verified commit history and API implementation.',
    });
    assert.equal(reviewRes.evidence.review_status, 'ACCEPTED');
    assert.equal(reviewRes.evidence.verification_method, 'GITHUB_HISTORY_REVIEW');
    assert.ok(store.auditLogs.some((l) => l.action === 'SKILL_EVIDENCE_VERIFIED' && l.entityId === submitted.id));

    // 10. Company views authorized profile: sees Node.js VERIFIED + shared evidence, NEVER sees PRIVATE PostgreSQL evidence
    const companyView = await getCandidateSkillProfile('cand-1', { viewer: 'company', companyId: 'co-1' });
    const coNode = companyView.skills.find((s) => s.skillKey === 'nodejs');
    assert.equal(coNode.verificationStatus, 'VERIFIED');
    assert.equal(coNode.projectOwnership.status, 'VERIFIED');
    assert.equal(coNode.assessmentPerformance.attemptId, 'attempt-best-88');
    assert.equal(coNode.supportingEvidence.length, 1);

    const coSql = companyView.skills.find((s) => s.skillKey === 'postgresql');
    assert.equal(coSql ? coSql.supportingEvidence.length : 0, 0);
  });

  test('blocks unauthorized reviewers, cross-tenant company access, and private evidence reviews', async () => {
    const store = makeWorkflowStore();
    attachMockDb(store);

    const candUser = { id: 'u-cand-1', role: 'CANDIDATE' };
    const privEv = await submitSkillEvidence('cand-1', candUser, {
      targetId: 'tgt-1',
      requirementId: 'req-node',
      skillName: 'Node.js',
      evidenceType: 'WORK_SAMPLE',
      title: 'Private Portfolio Draft',
      visibility: 'PRIVATE',
    });

    // Candidate cannot verify own evidence
    await assert.rejects(
      () => reviewEvidenceDecision(privEv.id, candUser, { decision: 'ACCEPTED' }),
      (err) => err.statusCode === 403 && err.code === 'FORBIDDEN_REVIEWER'
    );

    // Company 1 cannot read/verify PRIVATE evidence
    await assert.rejects(
      () => reviewEvidenceDecision(privEv.id, { id: 'u-rev', role: 'RECRUITER' }, {
        companyMembership: { company_id: 'co-1', member_role: 'RECRUITER' },
        decision: 'ACCEPTED',
      }),
      (err) => err.statusCode === 403 && err.code === 'PRIVATE_EVIDENCE'
    );

    // Company 2 has no target with cand-1 -> denied
    await assert.rejects(
      () => getCandidateSkillProfile('cand-1', { viewer: 'company', companyId: 'co-other' }),
      (err) => err.statusCode === 403
    );
  });

  test('prevents duplicate evidence, unsafe URLs, missing rejection reasons, and invalid transitions', async () => {
    const store = makeWorkflowStore();
    attachMockDb(store);
    const candUser = { id: 'u-cand-1', role: 'CANDIDATE' };
    const revUser = { id: 'u-rev-1', role: 'RECRUITER' };
    const membership = { company_id: 'co-1', member_role: 'RECRUITER' };

    // Unsafe URL rejected
    await assert.rejects(
      () => submitSkillEvidence('cand-1', candUser, {
        skillName: 'Node.js',
        title: 'Bad Link',
        externalUrl: 'javascript:alert(1)',
      }),
      (err) => err.statusCode === 400 && err.code === 'INVALID_URL'
    );

    // Submit valid evidence
    const ev = await submitSkillEvidence('cand-1', candUser, {
      targetId: 'tgt-1',
      requirementId: 'req-node',
      skillName: 'Node.js',
      evidenceType: 'LIVE_DEMO',
      title: 'Live API Walkthrough',
      externalUrl: 'https://demo.example.com/api',
    });

    // Duplicate evidence rejected (409)
    await assert.rejects(
      () => submitSkillEvidence('cand-1', candUser, {
        targetId: 'tgt-1',
        requirementId: 'req-node',
        skillName: 'Node.js',
        evidenceType: 'LIVE_DEMO',
        title: 'Live API Walkthrough',
        externalUrl: 'https://demo.example.com/api',
      }),
      (err) => err.statusCode === 409 && err.code === 'DUPLICATE_EVIDENCE'
    );

    // Reject without reason blocked
    await assert.rejects(
      () => reviewEvidenceDecision(ev.id, revUser, { companyMembership: membership, decision: 'REJECTED', reviewerNote: '   ' }),
      (err) => err.statusCode === 400 && err.code === 'REJECTION_REASON_REQUIRED'
    );

    // Reject with reason succeeds
    await reviewEvidenceDecision(ev.id, revUser, {
      companyMembership: membership,
      decision: 'REJECTED',
      reviewerNote: 'Demo link was inaccessible.',
    });

    // Direct jump REJECTED -> ACCEPTED without appeal is blocked (409)
    await assert.rejects(
      () => reviewEvidenceDecision(ev.id, revUser, { companyMembership: membership, decision: 'ACCEPTED' }),
      (err) => err.statusCode === 409 && err.code === 'INVALID_STATUS_TRANSITION'
    );

    // Appeal flow succeeds and blocks duplicate open appeals
    const appeal = await createVerificationAppeal(ev.id, 'cand-1', candUser, {
      reason: 'Updated access permissions so the demo link is now publicly reachable.',
      supportingUrl: 'https://demo.example.com/api',
    });
    await assert.rejects(
      () => createVerificationAppeal(ev.id, 'cand-1', candUser, {
        reason: 'Submitting a second duplicate appeal for the same item.',
      }),
      (err) => err.statusCode === 409 && err.code === 'DUPLICATE_OPEN_APPEAL'
    );

    // Reversing appeal transitions evidence to ACCEPTED via appeal + writes audit logs
    const resolved = await resolveVerificationAppeal(appeal.id, revUser, {
      companyMembership: membership,
      decision: 'REVERSED',
      resolutionNote: 'Confirmed demo link works and matches claimed implementation.',
      verificationMethod: 'PROJECT_DEMO',
    });
    assert.equal(resolved.appeal.status, 'REVERSED');
    assert.equal(resolved.evidenceResult.evidence.review_status, 'ACCEPTED');
    assert.ok(store.auditLogs.some((l) => l.action === 'VERIFICATION_APPEAL_REVERSED'));
  });

  test('pure rule checks: self-claims cannot verify, assessment pass does not verify project ownership, signals are non-accusatory', () => {
    const req = { id: 'req-1', name: 'Node.js', skill_key: 'nodejs', importance: 'REQUIRED', mapping_status: 'mapped' };

    const withSelfClaim = computeProofForRequirement(req, {
      evidence: [{ id: 'ev-sc', requirement_id: 'req-1', review_status: 'ACCEPTED', evidence_type: 'SELF_CLAIM' }],
      confirmedClaims: [{ id: 'c1', skill_name: 'Node.js', source: 'resume' }],
    });
    assert.equal(withSelfClaim.proofLevel, 'claimed');

    const withAssessmentOnly = computeProofForRequirement(req, {
      assessments: [{ requirement_id: 'req-1', score: 90, max_score: 100, attempt_id: 'att-90' }],
    });
    assert.equal(withAssessmentOnly.proofLevel, 'assessed');
    assert.equal(withAssessmentOnly.assessmentPerformance.attemptId, 'att-90');
    assert.equal(withAssessmentOnly.projectOwnership.status, 'NOT_VERIFIED');

    const withRejected = computeProofForRequirement(req, {
      evidence: [{ id: 'ev-rej', requirement_id: 'req-1', review_status: 'REJECTED', reviewer_note: 'Broken link' }],
    });
    assert.equal(withRejected.proofLevel, 'rejected');
    assert.equal(withRejected.status, 'rejected');
    assert.equal(withRejected.rejectionReason, 'Broken link');

    assert.equal(inferProofDimension('PRACTICAL_ASSESSMENT'), 'ASSESSMENT_PERFORMANCE');
    assert.equal(inferProofDimension('GITHUB_REPO'), 'PROJECT_OWNERSHIP');
    assert.equal(isSafeHttpUrl('https://github.com/org/repo'), true);
    assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
    assert.equal(canTransitionEvidenceStatus('ACCEPTED', 'REJECTED', { viaAppeal: false }), false);
    assert.equal(canTransitionEvidenceStatus('ACCEPTED', 'REJECTED', { viaAppeal: true }), true);

    const signals = evaluateEvidenceSignals({
      evidenceType: 'GITHUB_REPO',
      title: 'Repo',
      description: 'Short',
      externalUrl: '',
      isResubmission: true,
    });
    assert.ok(signals.some((s) => s.code === 'MISSING_ARTIFACT_LINK'));
    assert.ok(signals.some((s) => s.code === 'RESUBMISSION_AFTER_REJECTION'));
  });

  test('buildCandidateSkillProfile summarizes all 5 canonical statuses cleanly', () => {
    const profile = buildCandidateSkillProfile({
      claims: [
        { id: 'c1', skill_name: 'Node.js', skill_key: 'nodejs', source: 'resume', confirmed_by_candidate: false },
        { id: 'c2', skill_name: 'React', skill_key: 'react', source: 'manual', confirmed_by_candidate: true },
        { id: 'c3', skill_name: 'Docker', skill_key: 'docker', source: 'manual', confirmed_by_candidate: true },
        { id: 'c4', skill_name: 'SQL', skill_key: 'sql', source: 'manual', confirmed_by_candidate: true },
      ],
      evidence: [
        { id: 'e1', skill_key: 'nodejs', requirement_name: 'Node.js', evidence_type: 'GITHUB_REPO', review_status: 'ACCEPTED', visibility: 'SHARED' },
        { id: 'e2', skill_key: 'docker', requirement_name: 'Docker', evidence_type: 'PROJECT_SUBMISSION', review_status: 'REJECTED', reviewer_note: 'Missing Dockerfile', visibility: 'SHARED' },
      ],
      assessments: [
        { requirement_skill_key: 'react', requirement_name: 'React', score: 85, max_score: 100, attempt_id: 'att-react' },
      ],
      skillLibrary: [
        { skill_key: 'nodejs', display_name: 'Node.js', category: 'Backend' },
        { skill_key: 'react', display_name: 'React', category: 'Frontend' },
        { skill_key: 'docker', display_name: 'Docker', category: 'DevOps' },
        { skill_key: 'sql', display_name: 'SQL', category: 'Database' },
      ],
    });
    assert.equal(profile.summary.verified, 1);
    assert.equal(profile.summary.assessed, 1);
    assert.equal(profile.summary.rejected, 1);
    assert.equal(profile.summary.claimed, 1);
    assert.equal(profile.summary.total, 4);
  });
});
