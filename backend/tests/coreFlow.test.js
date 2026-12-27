process.env.NODE_ENV = 'test';
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const pool = require('../src/database/pool');
const app = require('../src/server');
const { computeProofForRequirement, computeOverallFit } = require('../src/services/skillProofService');

function signToken(user) {
  return jwt.sign(
    { userId: user.id, role: user.role, tokenVersion: user.token_version },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

function requestJson(baseUrl, method, path, { token = null, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      url,
      {
        method,
        agent: false,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          let data = null;
          try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
          resolve({ status: res.statusCode, data });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('Unit: skillProofService deterministic proof engine', () => {
  const reqNode = { id: 'req-1', name: 'Node.js & Express Ecosystem', importance: 'REQUIRED', skill_key: 'nodejs' };
  const reqDocker = { id: 'req-2', name: 'Docker', importance: 'REQUIRED', skill_key: 'docker' };
  const reqNice = { id: 'req-3', name: 'GraphQL', importance: 'PREFERRED', skill_key: 'graphql' };

  test('computes not_assessed / missing when no claim, evidence, or assessment exists', () => {
    const res = computeProofForRequirement(reqNode, {});
    assert.equal(res.proofLevel, 'not_assessed');
    assert.equal(res.status, 'missing');
  });

  test('computes claimed / partial when candidate confirms claim', () => {
    const res = computeProofForRequirement(reqNode, {
      confirmedClaims: [{ id: 'clm-1', skill_name: 'Node.js & Express Ecosystem', source: 'manual' }],
    });
    assert.equal(res.proofLevel, 'claimed');
    assert.equal(res.status, 'partial');
  });

  test('computes assessed / meets (>=70%) and assessed / partial (40-69%)', () => {
    const passRes = computeProofForRequirement(reqNode, {
      assessments: [{ requirement_id: 'req-1', score: 85, max_score: 100, attempt_id: 'att-1' }],
    });
    assert.equal(passRes.proofLevel, 'assessed');
    assert.equal(passRes.status, 'meets');

    const partialRes = computeProofForRequirement(reqNode, {
      assessments: [{ requirement_id: 'req-1', score: 55, max_score: 100, attempt_id: 'att-2' }],
    });
    assert.equal(partialRes.proofLevel, 'assessed');
    assert.equal(partialRes.status, 'partial');
  });

  test('computes verified / meets when external evidence is accepted', () => {
    const res = computeProofForRequirement(reqNode, {
      evidence: [{ id: 'ev-1', requirement_id: 'req-1', review_status: 'ACCEPTED', evidence_type: 'REPO', title: 'API Repo' }],
    });
    assert.equal(res.proofLevel, 'verified');
    assert.equal(res.status, 'meets');
  });

  test('marks trainable gap for adjacent skill or preferred skill', () => {
    const adjacent = computeProofForRequirement(reqDocker, { hasStrongAdjacentEvidence: true });
    assert.equal(adjacent.proofLevel, 'not_assessed');
    assert.equal(adjacent.status, 'trainable');
    assert.equal(adjacent.trainable, true);

    const pref = computeProofForRequirement(reqNice, {});
    assert.equal(pref.status, 'trainable');
  });

  test('computeOverallFit returns vacancy-specific categorical fit', () => {
    assert.equal(computeOverallFit([{ importance: 'REQUIRED', status: 'meets' }]), 'strong');
    assert.equal(computeOverallFit([
      { importance: 'REQUIRED', status: 'meets' },
      { importance: 'REQUIRED', status: 'partial' },
    ]), 'promising');
    assert.equal(computeOverallFit([
      { importance: 'REQUIRED', status: 'meets' },
      { importance: 'REQUIRED', status: 'meets' },
      { importance: 'REQUIRED', status: 'missing' },
    ]), 'partial');
    assert.equal(computeOverallFit([{ importance: 'REQUIRED', status: 'missing' }]), 'not_ready');
  });
});

describe('Integration: Core Product Spine & Tenant Isolation', () => {
  let server;
  let baseUrl;
  const runTag = crypto.randomBytes(4).toString('hex');

  const ids = {
    adminUserId: null,
    companyAId: null,
    companyBId: null,
    ownerAUserId: null,
    ownerBUserId: null,
    candAUserId: null,
    candBUserId: null,
    candAId: null,
    candBId: null,
    vacancyId: null,
    targetId: null,
    claimId: null,
  };

  const tokens = {};

  before(async () => {
    if (!process.env.JWT_SECRET) {
      process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
    }

    // Clean any orphaned rows from prior interrupted runs
    await pool.query("DELETE FROM companies WHERE name LIKE 'CoreTest Org%'").catch(() => {});
    await pool.query("DELETE FROM candidates WHERE email LIKE 'coretest-%@genuai.test'").catch(() => {});
    await pool.query("DELETE FROM users WHERE email LIKE 'coretest-%@genuai.test'").catch(() => {});

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // Seed isolated ephemeral users & companies
    const createUser = async (email, role, first, last) => {
      const r = await pool.query(
        `INSERT INTO users (email, password_hash, first_name, last_name, role, is_active, email_verified, token_version)
         VALUES ($1, 'test-hash', $2, $3, $4, TRUE, TRUE, 0)
         RETURNING id, email, first_name, last_name, role, token_version`,
        [email, first, last, role]
      );
      return r.rows[0];
    };

    const adminUser = await createUser(`coretest-admin-${runTag}@genuai.test`, 'SUPER_ADMIN', 'Test', 'Admin');
    const ownerA = await createUser(`coretest-ownera-${runTag}@genuai.test`, 'COMPANY_OWNER', 'Owner', 'Alpha');
    const ownerB = await createUser(`coretest-ownerb-${runTag}@genuai.test`, 'COMPANY_OWNER', 'Owner', 'Beta');
    const candA = await createUser(`coretest-canda-${runTag}@genuai.test`, 'CANDIDATE', 'Alice', 'Tester');
    const candB = await createUser(`coretest-candb-${runTag}@genuai.test`, 'CANDIDATE', 'Bob', 'Tester');

    ids.adminUserId = adminUser.id;
    ids.ownerAUserId = ownerA.id;
    ids.ownerBUserId = ownerB.id;
    ids.candAUserId = candA.id;
    ids.candBUserId = candB.id;

    tokens.admin = signToken(adminUser);
    tokens.ownerA = signToken(ownerA);
    tokens.ownerB = signToken(ownerB);
    tokens.candA = signToken(candA);
    tokens.candB = signToken(candB);

    const compA = await pool.query(
      `INSERT INTO companies (name, official_email, verification_status)
       VALUES ($1, $2, 'PENDING_VERIFICATION') RETURNING id`,
      [`CoreTest Org A ${runTag}`, `hr-a-${runTag}@genuai.test`]
    );
    const compB = await pool.query(
      `INSERT INTO companies (name, official_email, verification_status)
       VALUES ($1, $2, 'APPROVED') RETURNING id`,
      [`CoreTest Org B ${runTag}`, `hr-b-${runTag}@genuai.test`]
    );
    ids.companyAId = compA.rows[0].id;
    ids.companyBId = compB.rows[0].id;

    await pool.query(
      `INSERT INTO company_members (company_id, user_id, member_role) VALUES ($1, $2, 'COMPANY_OWNER'), ($3, $4, 'COMPANY_OWNER')`,
      [ids.companyAId, ids.ownerAUserId, ids.companyBId, ids.ownerBUserId]
    );
  });

  after(async () => {
    try {
      const userIds = [ids.adminUserId, ids.ownerAUserId, ids.ownerBUserId, ids.candAUserId, ids.candBUserId].filter(Boolean);
      const compIds = [ids.companyAId, ids.companyBId].filter(Boolean);
      const candEmails = [`coretest-canda-${runTag}@genuai.test`, `coretest-candb-${runTag}@genuai.test`];

      if (compIds.length) {
        await pool.query('DELETE FROM audit_logs WHERE company_id = ANY($1)', [compIds]).catch(() => {});
        await pool.query('DELETE FROM shortlist_overrides WHERE company_id = ANY($1)', [compIds]).catch(() => {});
        await pool.query('DELETE FROM hiring_outcomes WHERE company_id = ANY($1)', [compIds]).catch(() => {});
        await pool.query('DELETE FROM companies WHERE id = ANY($1)', [compIds]).catch(() => {});
      }
      await pool.query('DELETE FROM candidates WHERE email = ANY($1)', [candEmails]).catch(() => {});
      await pool.query("DELETE FROM email_jobs WHERE recipient_email LIKE 'coretest-%@genuai.test'").catch(() => {});
      if (userIds.length) {
        await pool.query('DELETE FROM audit_logs WHERE actor_user_id = ANY($1) OR user_id = ANY($1)', [userIds]).catch(() => {});
        await pool.query('DELETE FROM users WHERE id = ANY($1)', [userIds]).catch(() => {});
      }
    } finally {
      if (server) {
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(resolve));
      }
      await pool.end();
    }
  });

  test('1. Admin approves Company A and records audit log', async () => {
    const res = await requestJson(baseUrl, 'PUT', `/api/admin/companies/${ids.companyAId}/status`, {
      token: tokens.admin,
      body: { status: 'APPROVED', reason: 'Core flow verification' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.company.verificationStatus, 'APPROVED');
  });

  test('2. Company A creates vacancy, generates checklist, approves & locks it', async () => {
    // Create vacancy
    const createVac = await requestJson(baseUrl, 'POST', '/api/vacancies', {
      token: tokens.ownerA,
      body: {
        title: 'Backend Developer',
        experienceLevel: 'senior',
        employmentType: 'full_time',
        location: 'Remote',
        jobDescription: 'Node.js & PostgreSQL backend role',
      },
    });
    assert.equal(createVac.status, 201, JSON.stringify(createVac.data));
    ids.vacancyId = createVac.data.vacancy.id;
    assert.ok(ids.vacancyId);

    // Generate rules-based checklist (draft -> ai_generated)
    const genRes = await requestJson(baseUrl, 'POST', `/api/vacancies/${ids.vacancyId}/checklist/generate`, {
      token: tokens.ownerA,
      body: { includeCommon: false },
    });
    assert.equal(genRes.status, 201, JSON.stringify(genRes.data));
    assert.equal(genRes.data.checklist.status, 'ai_generated');
    assert.ok(genRes.data.items.length >= 6);

    // Approve checklist (ai_generated -> approved)
    const appRes = await requestJson(baseUrl, 'POST', `/api/vacancies/${ids.vacancyId}/checklist/approve`, {
      token: tokens.ownerA,
      body: { notes: 'HR approved skills' },
    });
    assert.equal(appRes.status, 200);
    assert.equal(appRes.data.checklist.status, 'approved');

    // Lock checklist (approved -> locked)
    const lockRes = await requestJson(baseUrl, 'POST', `/api/vacancies/${ids.vacancyId}/checklist/lock`, {
      token: tokens.ownerA,
      body: { notes: 'Locked for applicants' },
    });
    assert.equal(lockRes.status, 200);
    assert.equal(lockRes.data.checklist.status, 'locked');

    // Verify locked checklist rejects mutations (409)
    const editLocked = await requestJson(baseUrl, 'PUT', `/api/vacancies/${ids.vacancyId}/checklist/items`, {
      token: tokens.ownerA,
      body: { items: [{ name: 'Tampered Skill', importance: 'REQUIRED' }] },
    });
    assert.equal(editLocked.status, 409);

    // Admin approves & Company publishes vacancy so candidates can apply
    const adminVac = await requestJson(baseUrl, 'PUT', `/api/admin/vacancies/${ids.vacancyId}/status`, {
      token: tokens.admin,
      body: { status: 'APPROVED', note: 'Approved for core flow' },
    });
    assert.equal(adminVac.status, 200);

    const pubVac = await requestJson(baseUrl, 'POST', `/api/vacancies/${ids.vacancyId}/publish`, {
      token: tokens.ownerA,
    });
    assert.equal(pubVac.status, 200, JSON.stringify(pubVac.data));
  });

  test('3. Candidate A applies and confirms skill claims -> proof level updates', async () => {
    const targetRes = await requestJson(baseUrl, 'POST', '/api/candidate-portal/targets', {
      token: tokens.candA,
      body: { vacancyId: ids.vacancyId },
    });
    assert.equal(targetRes.status, 201, JSON.stringify(targetRes.data));
    ids.targetId = targetRes.data.target.id;

    // Create unconfirmed claim
    const claimCreate = await requestJson(baseUrl, 'POST', '/api/candidate/skill-claims', {
      token: tokens.candA,
      body: {
        claims: [{ skillName: 'Node.js & Express Ecosystem', claimText: '4 years API work', source: 'manual' }],
      },
    });
    assert.equal(claimCreate.status, 201, JSON.stringify(claimCreate.data));
    ids.claimId = claimCreate.data.claims[0].id;
    assert.equal(claimCreate.data.claims[0].confirmed_by_candidate, false);

    // Confirm claim explicitly
    const confirmRes = await requestJson(baseUrl, 'PATCH', `/api/candidate/skill-claims/${ids.claimId}/confirm`, {
      token: tokens.candA,
    });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.data.claim.confirmed_by_candidate, true);

    // Verify target proof reflects 'claimed' on Node.js skill
    const proofRes = await requestJson(baseUrl, 'GET', `/api/candidate/skill-claims/targets/${ids.targetId}/proof`, {
      token: tokens.candA,
    });
    assert.equal(proofRes.status, 200);
    const nodeProof = proofRes.data.skills.find((s) => s.skillName === 'Node.js & Express Ecosystem');
    assert.ok(nodeProof);
    assert.equal(nodeProof.proofLevel, 'claimed');
    assert.equal(nodeProof.status, 'partial');
  });

  test('4. Tenant isolation: Candidate B and Company B are blocked from Tenant A resources', async () => {
    // Candidate B cannot confirm/withdraw Candidate A's claim or view Candidate A's target proof
    const candBConfirm = await requestJson(baseUrl, 'PATCH', `/api/candidate/skill-claims/${ids.claimId}/confirm`, {
      token: tokens.candB,
    });
    assert.equal(candBConfirm.status, 404);

    const candBProof = await requestJson(baseUrl, 'GET', `/api/candidate/skill-claims/targets/${ids.targetId}/proof`, {
      token: tokens.candB,
    });
    assert.equal(candBProof.status, 404);

    // Company B cannot view Company A's checklist, shortlist, override, or record hiring outcome
    const compBChecklist = await requestJson(baseUrl, 'GET', `/api/vacancies/${ids.vacancyId}/checklist`, {
      token: tokens.ownerB,
    });
    assert.equal(compBChecklist.status, 404);

    const compBShortlist = await requestJson(baseUrl, 'GET', `/api/company/vacancies/${ids.vacancyId}/shortlist`, {
      token: tokens.ownerB,
    });
    assert.equal(compBShortlist.status, 404);

    const compBOutcome = await requestJson(
      baseUrl,
      'POST',
      `/api/company/vacancies/${ids.vacancyId}/candidates/${ids.targetId}/hiring-outcome`,
      { token: tokens.ownerB, body: { decision: 'offered' } }
    );
    assert.equal(compBOutcome.status, 404);
  });

  test('5. Company A views explainable shortlist, overrides rank, records outcome, and verifies audit logs', async () => {
    const shortlistRes = await requestJson(baseUrl, 'GET', `/api/company/vacancies/${ids.vacancyId}/shortlist`, {
      token: tokens.ownerA,
    });
    assert.equal(shortlistRes.status, 200, JSON.stringify(shortlistRes.data));
    assert.equal(shortlistRes.data.checklistStatus, 'locked');
    assert.equal(shortlistRes.data.candidates.length, 1);

    const cand = shortlistRes.data.candidates[0];
    assert.equal(cand.targetId, ids.targetId);
    assert.ok(Array.isArray(cand.skills));
    assert.ok(Array.isArray(cand.missingSkills));
    assert.ok(Array.isArray(cand.trainableGaps));
    assert.ok(Array.isArray(cand.interviewFocus));

    // Override ranking
    const overrideRes = await requestJson(
      baseUrl,
      'POST',
      `/api/company/vacancies/${ids.vacancyId}/candidates/${ids.targetId}/shortlist-override`,
      {
        token: tokens.ownerA,
        body: { overrideRank: 1, overrideFit: 'strong', reason: 'Strong OSS Node portfolio verified in call' },
      }
    );
    assert.equal(overrideRes.status, 200, JSON.stringify(overrideRes.data));

    // Reject invalid hiring outcome cleanly with 422
    const invalidOutcome = await requestJson(
      baseUrl,
      'POST',
      `/api/company/vacancies/${ids.vacancyId}/candidates/${ids.targetId}/hiring-outcome`,
      { token: tokens.ownerA, body: { decision: 'maybe_later' } }
    );
    assert.equal(invalidOutcome.status, 422);

    // Record valid hiring outcome
    const outcomeRes = await requestJson(
      baseUrl,
      'POST',
      `/api/company/vacancies/${ids.vacancyId}/candidates/${ids.targetId}/hiring-outcome`,
      { token: tokens.ownerA, body: { decision: 'offered', reasonCode: 'TECH_FIT', notes: 'Strong backend fundamentals' } }
    );
    assert.equal(outcomeRes.status, 201, JSON.stringify(outcomeRes.data));
    assert.equal(outcomeRes.data.outcome.decision, 'offered');

    // Re-read shortlist and verify override + hiringOutcome appear
    const shortlistAfter = await requestJson(baseUrl, 'GET', `/api/company/vacancies/${ids.vacancyId}/shortlist`, {
      token: tokens.ownerA,
    });
    assert.equal(shortlistAfter.status, 200);
    assert.equal(shortlistAfter.data.candidates[0].overallFit, 'strong');
    assert.equal(shortlistAfter.data.candidates[0].override.overrideRank, 1);
    assert.equal(shortlistAfter.data.candidates[0].hiringOutcome.decision, 'offered');

    // Verify audit logs exist for checklist, override, and outcome
    const logs = await pool.query(
      `SELECT action FROM audit_logs WHERE company_id = $1 ORDER BY created_at ASC`,
      [ids.companyAId]
    );
    const actions = logs.rows.map((r) => r.action);
    assert.ok(actions.includes('COMPANY_APPROVED'));
    assert.ok(actions.includes('VACANCY_CHECKLIST_GENERATED'));
    assert.ok(actions.includes('VACANCY_CHECKLIST_APPROVED'));
    assert.ok(actions.includes('VACANCY_CHECKLIST_LOCKED'));
    assert.ok(actions.includes('TARGET_CREATED'));
    assert.ok(actions.includes('SHORTLIST_RANK_OVERRIDDEN'));
    assert.ok(actions.includes('RECRUITER_HIRING_OUTCOME'));
  });

  test('6. RBAC: Owner invites recruiter; recruiter permissions & deactivation enforced', async () => {
    const recruiterEmail = `coretest-recruiter-${runTag}@genuai.test`;
    const inviteRes = await requestJson(baseUrl, 'POST', '/api/company/members/invite', {
      token: tokens.ownerA,
      body: { email: recruiterEmail, role: 'COMPANY_RECRUITER' },
    });
    assert.equal(inviteRes.status, 201, JSON.stringify(inviteRes.data));
    const recruiterMemberId = inviteRes.data.member.member_id || inviteRes.data.member.id;
    const tempPassword = inviteRes.data.temporaryPassword;
    assert.ok(tempPassword);

    // Login as recruiter
    const loginRes = await requestJson(baseUrl, 'POST', '/api/auth/login', {
      body: { email: recruiterEmail, password: tempPassword },
    });
    assert.equal(loginRes.status, 200, JSON.stringify(loginRes.data));
    const recruiterToken = loginRes.data.token;

    // Recruiter CANNOT invite team members -> 403
    const forbiddenInvite = await requestJson(baseUrl, 'POST', '/api/company/members/invite', {
      token: recruiterToken,
      body: { email: `blocked-${runTag}@genuai.test`, role: 'COMPANY_RECRUITER' },
    });
    assert.equal(forbiddenInvite.status, 403);

    // Recruiter CANNOT publish vacancy -> 403
    const forbiddenPublish = await requestJson(baseUrl, 'POST', `/api/vacancies/${ids.vacancyId}/publish`, {
      token: recruiterToken,
    });
    assert.equal(forbiddenPublish.status, 403);

    // Recruiter CAN view shortlist -> 200
    const recShortlist = await requestJson(baseUrl, 'GET', `/api/company/vacancies/${ids.vacancyId}/shortlist`, {
      token: recruiterToken,
    });
    assert.equal(recShortlist.status, 200);

    // Recruiter CAN update interview stage -> 200
    const stageRes = await requestJson(
      baseUrl,
      'PATCH',
      `/api/company/vacancies/${ids.vacancyId}/candidates/${ids.targetId}/interview-stage`,
      { token: recruiterToken, body: { stage: 'technical_round', notes: 'Moved to tech round' } }
    );
    assert.equal(stageRes.status, 200, JSON.stringify(stageRes.data));
    assert.equal(stageRes.data.interview_stage, 'technical_round');

    // Shortlist filter by proofLevel=claimed returns candidate
    const filteredRes = await requestJson(
      baseUrl,
      'GET',
      `/api/company/vacancies/${ids.vacancyId}/shortlist?proofLevel=claimed`,
      { token: recruiterToken }
    );
    assert.equal(filteredRes.status, 200);
    assert.equal(filteredRes.data.candidates.length, 1);

    // Owner deactivates recruiter -> recruiter is blocked with 403
    const deactivateRes = await requestJson(baseUrl, 'PATCH', `/api/company/members/${recruiterMemberId}/status`, {
      token: tokens.ownerA,
      body: { isActive: false },
    });
    assert.equal(deactivateRes.status, 200);

    const blockedAfterDeactivate = await requestJson(baseUrl, 'GET', `/api/company/vacancies/${ids.vacancyId}/shortlist`, {
      token: recruiterToken,
    });
    assert.equal(blockedAfterDeactivate.status, 403);
  });

  test('7. Candidate privacy: export & deletion requests work and are isolated', async () => {
    const delRes = await requestJson(baseUrl, 'POST', '/api/candidate-portal/privacy-requests', {
      token: tokens.candA,
      body: { requestType: 'deletion', reason: 'Test deletion request' },
    });
    assert.equal(delRes.status, 201, JSON.stringify(delRes.data));
    assert.equal(delRes.data.request.request_type, 'deletion');

    const listRes = await requestJson(baseUrl, 'GET', '/api/candidate-portal/privacy-requests', {
      token: tokens.candA,
    });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.requests.some((r) => r.request_type === 'deletion'));

    // Candidate B does not see Candidate A's privacy request
    const listBRes = await requestJson(baseUrl, 'GET', '/api/candidate-portal/privacy-requests', {
      token: tokens.candB,
    });
    assert.equal(listBRes.status, 200);
    assert.equal(listBRes.data.requests.length, 0);

    const exportRes = await requestJson(baseUrl, 'GET', '/api/candidate-portal/privacy-export', {
      token: tokens.candA,
    });
    assert.equal(exportRes.status, 200);
    assert.ok(exportRes.data.exportedAt);
  });

  test('8. Vacancy creation normalizes lowercase/variant workMode without 500', async () => {
    const res = await requestJson(baseUrl, 'POST', '/api/vacancies', {
      token: tokens.ownerA,
      body: {
        title: 'Normalized WorkMode Role',
        employmentType: 'full_time',
        workMode: 'remote',
      },
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.equal(res.data.vacancy.work_mode, 'Remote');
  });

  test('9. Recruiter decision (interview stage / override / outcome) creates candidate notification', async () => {
    const notifRes = await requestJson(baseUrl, 'GET', '/api/candidate-portal/notifications', {
      token: tokens.candA,
    });
    assert.equal(notifRes.status, 200, JSON.stringify(notifRes.data));
    const titles = (notifRes.data.notifications || []).map((n) => n.title || '');
    assert.ok(
      titles.some((t) => t.includes('Application Review Updated') || t.includes('Hiring Outcome') || t.includes('Interview Stage')),
      `Expected recruiter decision notification, got: ${JSON.stringify(titles)}`
    );
  });

  test('10. Recruiter-first wizard flow: draft create/update, requirement CRUD, submit check, lazy assessment group on invite', async () => {
    // 1. Step 1 creates DRAFT vacancy with zero assessment_groups created yet
    const draftRes = await requestJson(baseUrl, 'POST', '/api/vacancies', {
      token: tokens.ownerA,
      body: {
        title: 'Recruiter Wizard Test Role',
        workMode: 'Hybrid',
        location: 'Remote',
        experienceLevel: 'mid',
        employmentType: 'full_time',
        vacancyCount: 2,
      },
    });
    assert.equal(draftRes.status, 201, JSON.stringify(draftRes.data));
    const draftId = draftRes.data.vacancy.id;
    assert.equal(draftRes.data.vacancy.status, 'DRAFT');

    const agBefore = await pool.query('SELECT id FROM assessment_groups WHERE role_id = $1', [draftId]);
    assert.equal(agBefore.rowCount, 0, 'Draft vacancy creation should not create assessment_groups');

    // 2. Submitting without requirements fails cleanly
    const submitEmpty = await requestJson(baseUrl, 'POST', `/api/vacancies/${draftId}/submit`, {
      token: tokens.ownerA,
    });
    assert.equal(submitEmpty.status, 400);

    // 3. Step 2: Add requirement without template, update it, add another & delete one
    const req1 = await requestJson(baseUrl, 'POST', `/api/vacancies/${draftId}/requirements`, {
      token: tokens.ownerA,
      body: {
        name: 'PostgreSQL',
        reqType: 'Required',
        proficiency: 'Advanced',
        evalMethod: 'Official Technical Assessment',
        description: 'Query tuning and indexing',
      },
    });
    assert.equal(req1.status, 201, JSON.stringify(req1.data));
    const req1Id = req1.data.requirement.id;

    const req2 = await requestJson(baseUrl, 'POST', `/api/vacancies/${draftId}/requirements`, {
      token: tokens.ownerA,
      body: { name: 'Docker', reqType: 'Preferred' },
    });
    assert.equal(req2.status, 201);
    const req2Id = req2.data.requirement.id;

    const updReq1 = await requestJson(baseUrl, 'PUT', `/api/vacancies/${draftId}/requirements/${req1Id}`, {
      token: tokens.ownerA,
      body: { proficiency: 'Expert' },
    });
    assert.equal(updReq1.status, 200);
    assert.equal(updReq1.data.requirement.proficiency, 'Expert');

    const delReq2 = await requestJson(baseUrl, 'DELETE', `/api/vacancies/${draftId}/requirements/${req2Id}`, {
      token: tokens.ownerA,
    });
    assert.equal(delReq2.status, 200);

    const listReqs = await requestJson(baseUrl, 'GET', `/api/vacancies/${draftId}/requirements`, {
      token: tokens.ownerA,
    });
    assert.equal(listReqs.status, 200);
    assert.equal(listReqs.data.requirements.length, 1);

    // 4. Step 3: Persist eligibility settings via PUT /api/vacancies/:id
    const updVac = await requestJson(baseUrl, 'PUT', `/api/vacancies/${draftId}`, {
      token: tokens.ownerA,
      body: { eligibility: { candidateType: 'All', maxApplications: 1, allowMessaging: true } },
    });
    assert.equal(updVac.status, 200);
    assert.ok(updVac.data.vacancy.eligibility);

    // 5. Invite candidate to assessment creates assessment_groups lazily on invite
    const invRes = await requestJson(baseUrl, 'POST', '/api/assessments/company/invite', {
      token: tokens.ownerA,
      body: {
        candidateEmail: `cand-a-${runTag}@genuai.test`,
        vacancyId: draftId,
        durationMinutes: 45,
        assessmentConfig: {
          title: 'Backend Practical',
          questionCount: 10,
          durationMinutes: 45,
          passMark: 60,
          attemptsAllowed: 2,
          instructions: 'Timed assessment.',
        },
      },
    });
    assert.equal(invRes.status, 200, JSON.stringify(invRes.data));
    assert.ok(invRes.data.assessmentGroupId, 'Expected assessmentGroupId created on invite');

    const agAfter = await pool.query('SELECT name, duration FROM assessment_groups WHERE role_id = $1', [draftId]);
    assert.equal(agAfter.rowCount, 1);
    assert.equal(agAfter.rows[0].name, 'Backend Practical');
    assert.equal(agAfter.rows[0].duration, 45);

    // 6. Submitting vacancy with requirements succeeds without requiring manual AI blueprint approval
    const submitWithReq = await requestJson(baseUrl, 'POST', `/api/vacancies/${draftId}/submit`, {
      token: tokens.ownerA,
    });
    assert.equal(submitWithReq.status, 200, JSON.stringify(submitWithReq.data));
    assert.equal(submitWithReq.data.vacancy.status, 'PENDING_ADMIN_REVIEW');
  });

  test('11. Evidence approval stores canonical ACCEPTED, produces Verified proof, updates coverage & shortlist, and v33 migrates legacy APPROVED rows', async () => {
    // Submit evidence for Target A's second requirement
    const reqsRes = await pool.query(
      `SELECT id, name FROM requirements WHERE role_id = $1 ORDER BY created_at ASC`,
      [ids.vacancyId]
    );
    const secondReq = reqsRes.rows[1] || reqsRes.rows[0];
    assert.ok(secondReq, 'Expected requirement on vacancy');

    const evSubmit = await requestJson(baseUrl, 'POST', `/api/candidate-portal/targets/${ids.targetId}/evidence`, {
      token: tokens.candA,
      body: {
        requirementId: secondReq.id,
        evidenceType: 'PORTFOLIO',
        title: 'Batch 1 Canonical Proof Repo',
        description: 'Production system implementation',
        url: 'https://github.com/example/batch1-proof',
      },
    });
    assert.equal(evSubmit.status, 201, JSON.stringify(evSubmit.data));
    const evId = evSubmit.data.evidence.id;

    // Review using legacy alias 'APPROVED' -> must persist canonical 'ACCEPTED'
    const reviewRes = await requestJson(
      baseUrl,
      'POST',
      `/api/company/vacancies/${ids.vacancyId}/candidates/${ids.targetId}/evidence/${evId}/review`,
      { token: tokens.ownerA, body: { reviewStatus: 'APPROVED', note: 'Verified portfolio repo' } }
    );
    assert.equal(reviewRes.status, 200, JSON.stringify(reviewRes.data));
    assert.equal(reviewRes.data.evidence.review_status, 'ACCEPTED');
    assert.ok(reviewRes.data.coverage.supportedCount >= 1);
    assert.ok(reviewRes.data.coverage.coveragePct > 0);

    // Proof API shows Verified
    const proofRes = await requestJson(baseUrl, 'GET', `/api/candidate/skill-claims/targets/${ids.targetId}/proof`, {
      token: tokens.candA,
    });
    assert.equal(proofRes.status, 200);
    const verifiedItem = proofRes.data.skills.find((s) => s.requirementId === secondReq.id);
    assert.equal(verifiedItem?.proofLevel, 'verified');
    assert.equal(verifiedItem?.status, 'meets');

    // Shortlist shows Verified
    const slRes = await requestJson(baseUrl, 'GET', `/api/company/vacancies/${ids.vacancyId}/shortlist`, {
      token: tokens.ownerA,
    });
    assert.equal(slRes.status, 200);
    const slCand = slRes.data.candidates.find((c) => c.targetId === ids.targetId);
    const slSkill = slCand?.skills.find((s) => s.requirementId === secondReq.id);
    assert.equal(slSkill?.proofLevel, 'verified');

    // Legacy migration v33 safely updates any APPROVED rows -> ACCEPTED
    await pool.query(`UPDATE evidence SET review_status = 'APPROVED' WHERE id = $1`, [evId]);
    const runV33 = require('../src/database/migrate_v33');
    await runV33();
    const afterMig = await pool.query(`SELECT review_status FROM evidence WHERE id = $1`, [evId]);
    assert.equal(afterMig.rows[0].review_status, 'ACCEPTED');
  });

  test('12. Assessment invitation responds quickly even when SMTP fails/hangs', async () => {
    const emailService = require('../src/services/email');
    emailService.setMockTransporter({
      // 6s hanging SMTP must NOT block the HTTP response
      sendMail: () => new Promise((_, reject) => setTimeout(() => reject(new Error('SMTP connection refused')), 6000)),
    });
    const t0 = Date.now();
    try {
      const invRes = await requestJson(baseUrl, 'POST', '/api/assessments/company/invite', {
        token: tokens.ownerA,
        body: {
          candidateEmail: `cand-a-${runTag}@genuai.test`,
          vacancyId: ids.vacancyId,
          targetId: ids.targetId,
          durationMinutes: 45,
          assessmentConfig: { title: 'Resilience Invite Test', durationMinutes: 45 },
        },
      });
      const elapsed = Date.now() - t0;
      assert.equal(invRes.status, 200, JSON.stringify(invRes.data));
      assert.equal(invRes.data.success, true);
      assert.ok(elapsed < 5000, `Expected non-blocking response under 5000ms (with 6s SMTP hang), got ${elapsed}ms`);
    } finally {
      emailService.resetTransporterForTesting();
    }
  });

  test('13. Checklist generation preserves manually added requirements by default', async () => {
    const customVac = await requestJson(baseUrl, 'POST', '/api/vacancies', {
      token: tokens.ownerA,
      body: {
        title: 'Custom Skills Role',
        location: 'Remote',
        workMode: 'Remote',
        requirements: [
          { name: 'Rust Systems', category: 'Technical', type: 'Required', priority: 'High' },
          { name: 'eBPF Tracing', category: 'Infrastructure', type: 'Preferred', priority: 'Medium' },
        ],
      },
    });
    assert.equal(customVac.status, 201);
    const customVacId = customVac.data.vacancy.id;

    // Default checklist generate returns suggestions without wiping custom requirements
    const genRes = await requestJson(baseUrl, 'POST', `/api/vacancies/${customVacId}/checklist/generate`, {
      token: tokens.ownerA,
      body: { includeCommon: true },
    });
    assert.equal(genRes.status, 201, JSON.stringify(genRes.data));
    assert.equal(genRes.data.hasExistingRequirements, true);
    assert.ok(Array.isArray(genRes.data.suggestedItems) && genRes.data.suggestedItems.length > 0);
    const preservedNames = genRes.data.items.map((i) => i.name);
    assert.ok(preservedNames.includes('Rust Systems'));
    assert.ok(preservedNames.includes('eBPF Tracing'));

    // Explicit merge adds suggestions without dropping custom requirements
    const mergeRes = await requestJson(baseUrl, 'POST', `/api/vacancies/${customVacId}/checklist/generate`, {
      token: tokens.ownerA,
      body: { mode: 'merge', items: [{ name: 'Kubernetes', importance: 'PREFERRED' }] },
    });
    assert.equal(mergeRes.status, 201);
    const mergedNames = mergeRes.data.items.map((i) => i.name);
    assert.ok(mergedNames.includes('Rust Systems'));
    assert.ok(mergedNames.includes('Kubernetes'));
  });

  test('14. Target-based candidate appears in GET /api/candidates for owner company and is isolated from Company B', async () => {
    const candsA = await requestJson(baseUrl, 'GET', '/api/candidates', { token: tokens.ownerA });
    assert.equal(candsA.status, 200, JSON.stringify(candsA.data));
    const matched = (candsA.data.candidates || []).find(
      (c) => c.target_id === ids.targetId || c.application_id === ids.targetId
    );
    assert.ok(matched, 'Expected target-based Candidate A application in Company A /api/candidates');

    const detailA = await requestJson(baseUrl, 'GET', `/api/candidates/${ids.targetId}`, { token: tokens.ownerA });
    assert.equal(detailA.status, 200);
    assert.ok(Array.isArray(detailA.data.skillProof) && detailA.data.skillProof.length > 0);

    // Company B cannot see or read Company A target via /api/candidates
    const candsB = await requestJson(baseUrl, 'GET', '/api/candidates', { token: tokens.ownerB });
    assert.equal(candsB.status, 200);
    assert.equal(
      (candsB.data.candidates || []).some((c) => c.target_id === ids.targetId || c.application_id === ids.targetId),
      false
    );

    const detailB = await requestJson(baseUrl, 'GET', `/api/candidates/${ids.targetId}`, { token: tokens.ownerB });
    assert.equal(detailB.status, 404);
  });
});
