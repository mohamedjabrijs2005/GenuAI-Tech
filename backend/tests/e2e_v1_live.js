'use strict';

/**
 * GenuAI v1 Phase 2 — Real HTTP + Real PostgreSQL End-to-End Acceptance Script.
 *
 * Zero mocks. All credentials come strictly from environment variables.
 * Fails fast if any required env var is missing.
 *
 * Required env vars:
 *   DATABASE_URL                 PostgreSQL connection string
 *   E2E_ADMIN_EMAIL              Platform admin email
 *   E2E_ADMIN_PASSWORD           Platform admin password
 *   E2E_COMPANY_EMAIL            Approved (or to-be-approved) company user email
 *   E2E_COMPANY_PASSWORD         Company user password
 *   E2E_CANDIDATE_EMAIL          Candidate 1 email
 *   E2E_CANDIDATE_PASSWORD       Candidate 1 password
 *   E2E_CANDIDATE2_EMAIL         Candidate 2 email (isolation check)
 *   E2E_CANDIDATE2_PASSWORD      Candidate 2 password
 *
 * Optional:
 *   E2E_API_URL                  Defaults to http://localhost:4000
 *   E2E_REPORT_PATH              Defaults to backend/tests/e2e_v1_report.md
 */

const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { Pool } = require('pg');

const REQUIRED_ENV = [
  'DATABASE_URL',
  'E2E_ADMIN_EMAIL',
  'E2E_ADMIN_PASSWORD',
  'E2E_COMPANY_EMAIL',
  'E2E_COMPANY_PASSWORD',
  'E2E_CANDIDATE_EMAIL',
  'E2E_CANDIDATE_PASSWORD',
  'E2E_CANDIDATE2_EMAIL',
  'E2E_CANDIDATE2_PASSWORD',
];

const missing = REQUIRED_ENV.filter((k) => !(process.env[k] || '').trim());
if (missing.length > 0) {
  console.error(`ERROR: Missing required env var(s) for live E2E test: ${missing.join(', ')}`);
  console.error('Set these in your shell or backend/.env (never commit real passwords) and re-run.');
  process.exit(1);
}

const API = (process.env.E2E_API_URL || 'http://localhost:4000').replace(/\/+$/, '');
const REPORT_PATH = process.env.E2E_REPORT_PATH || path.join(__dirname, 'e2e_v1_report.md');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const results = [];
function record(step, expected, actual, passed) {
  results.push({ step, expected, actual, status: passed ? 'PASS' : 'FAIL' });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${step} — expected: ${expected} | actual: ${actual}`);
}

async function httpJson(urlPath, { method = 'GET', token = null, body = undefined } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

async function login(email, password) {
  const res = await httpJson('/api/auth/login', { method: 'POST', body: { email, password } });
  if (res.status !== 200 || !res.data?.token) {
    throw new Error(`Login failed for ${email}: HTTP ${res.status} ${JSON.stringify(res.data)}`);
  }
  return { token: res.data.token, user: res.data.user };
}

function writeReport() {
  const lines = [
    '# GenuAI v1 Live E2E Acceptance Report',
    '',
    `Run at: ${new Date().toISOString()}`,
    `API Base: ${API}`,
    '',
    '| Step | Expected | Actual | Result |',
    '| --- | --- | --- | --- |',
    ...results.map((r) => `| ${r.step} | ${r.expected} | ${String(r.actual).replace(/\|/g, '/')} | ${r.status} |`),
    '',
    `Summary: ${results.filter((r) => r.status === 'PASS').length}/${results.length} PASS`,
    '',
  ];
  fs.writeFileSync(REPORT_PATH, lines.join('\n'), 'utf8');
  console.log(`\nReport written to ${REPORT_PATH}`);
}

async function main() {
  try {
    // Step 1: Admin logs in & approves a PENDING company; verify COMPANY_APPROVED audit log
    const admin = await login(process.env.E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD);
    const compUserRes = await pool.query(
      `SELECT cm.company_id, c.verification_status
         FROM company_members cm
         JOIN users u ON u.id = cm.user_id
         JOIN companies c ON c.id = cm.company_id
        WHERE LOWER(u.email) = LOWER($1)
        LIMIT 1`,
      [process.env.E2E_COMPANY_EMAIL]
    );
    if (compUserRes.rowCount === 0) {
      throw new Error('E2E company user has no company_members record. Seed or register the company first.');
    }
    const companyId = compUserRes.rows[0].company_id;
    await pool.query(`UPDATE companies SET verification_status = 'PENDING_VERIFICATION' WHERE id = $1`, [companyId]);
    const approveRes = await httpJson(`/api/admin/companies/${companyId}/status`, {
      method: 'PUT',
      token: admin.token,
      body: { status: 'APPROVED', note: 'E2E Phase 2 verification approval' },
    });
    const approveAudit = await pool.query(
      `SELECT id FROM audit_logs WHERE entity_id = $1 AND action = 'COMPANY_APPROVED' ORDER BY created_at DESC LIMIT 1`,
      [companyId]
    );
    record(
      '1. Admin approves pending company + audit log',
      'HTTP 200 APPROVED + COMPANY_APPROVED audit row',
      `HTTP ${approveRes.status} (${approveRes.data?.company?.verificationStatus}), auditRows=${approveAudit.rowCount}`,
      approveRes.status === 200 && approveRes.data?.company?.verificationStatus === 'APPROVED' && approveAudit.rowCount > 0
    );

    // Step 2: Company logs in, creates vacancy with 3 must-haves, publishes, checks 4th must-have returns 400
    const comp = await login(process.env.E2E_COMPANY_EMAIL, process.env.E2E_COMPANY_PASSWORD);
    const deptRes = await pool.query(`SELECT id FROM departments WHERE company_id = $1 LIMIT 1`, [companyId]);
    const departmentId = deptRes.rows[0]?.id || null;
    const vacTitle = `E2E v1 Engineer ${Date.now()}`;
    const createVac = await httpJson('/api/vacancies', {
      method: 'POST',
      token: comp.token,
      body: {
        title: vacTitle,
        departmentId,
        description: 'Live Phase 2 E2E test vacancy.',
        requirements: [
          { name: 'Node.js', reqType: 'Required' },
          { name: 'PostgreSQL', reqType: 'Required' },
          { name: 'Docker', reqType: 'Required' },
        ],
      },
    });
    const vacancyId = createVac.data?.vacancy?.id || createVac.data?.id;
    const fourthReq = await httpJson(`/api/vacancies/${vacancyId}/requirements`, {
      method: 'POST',
      token: comp.token,
      body: { name: 'Redis', reqType: 'Required' },
    });
    const pubVac = await httpJson(`/api/vacancies/${vacancyId}/publish`, { method: 'POST', token: comp.token });
    record(
      '2. Vacancy 3 must-haves + publish + 4th rejected',
      'create 201, 4th req 400, publish 200',
      `create=${createVac.status}, 4th=${fourthReq.status}, publish=${pubVac.status}`,
      createVac.status === 201 && fourthReq.status === 400 && (pubVac.status === 200 || pubVac.status === 201)
    );

    // Step 3: Candidate logs in (ensure verified via DB update), uploads valid.pdf, claims created CLAIMED
    await pool.query(`UPDATE users SET email_verified = TRUE WHERE LOWER(email) = LOWER($1)`, [process.env.E2E_CANDIDATE_EMAIL]);
    const cand1 = await login(process.env.E2E_CANDIDATE_EMAIL, process.env.E2E_CANDIDATE_PASSWORD);
    const pdfBuf = fs.readFileSync(path.join(__dirname, 'fixtures', 'valid.pdf'));
    const form = new FormData();
    form.append('resume', new Blob([pdfBuf], { type: 'application/pdf' }), 'valid.pdf');
    const uploadRes = await fetch(`${API}/api/candidate/resumes/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cand1.token}` },
      body: form,
    });
    const cand1Row = await pool.query(`SELECT id FROM candidates WHERE LOWER(email) = LOWER($1) LIMIT 1`, [process.env.E2E_CANDIDATE_EMAIL]);
    const cand1Id = cand1Row.rows[0]?.id;
    const claimsRes = await pool.query(
      `SELECT id, skill_name, skill_key, verification_status FROM skill_claims WHERE candidate_id = $1 AND withdrawn_at IS NULL`,
      [cand1Id]
    );
    const allClaimed = claimsRes.rows.every((r) => r.verification_status === 'CLAIMED');
    record(
      '3. Candidate uploads valid.pdf -> CLAIMED skills',
      'upload 200/201 + >=1 claim with CLAIMED status',
      `upload=${uploadRes.status}, claimCount=${claimsRes.rowCount}, allClaimed=${allClaimed}`,
      (uploadRes.status === 200 || uploadRes.status === 201) && claimsRes.rowCount >= 1 && allClaimed
    );

    // Ensure claims match our 3 must-haves for deterministic steps 4–8
    const reqRows = (await pool.query(`SELECT id, name, skill_key FROM requirements WHERE role_id = $1 ORDER BY created_at ASC`, [vacancyId])).rows;
    const targetClaimIds = [];
    for (const r of reqRows) {
      const existing = await pool.query(
        `SELECT id FROM skill_claims WHERE candidate_id = $1 AND (skill_key = $2 OR LOWER(skill_name) = LOWER($3)) AND withdrawn_at IS NULL LIMIT 1`,
        [cand1Id, r.skill_key, r.name]
      );
      if (existing.rowCount > 0) {
        targetClaimIds.push(existing.rows[0].id);
      } else {
        const ins = await pool.query(
          `INSERT INTO skill_claims (candidate_id, skill_name, skill_key, source, verification_status, confirmed_by_candidate)
           VALUES ($1, $2, $3, 'manual', 'CLAIMED', TRUE) RETURNING id`,
          [cand1Id, r.name, r.skill_key]
        );
        targetClaimIds.push(ins.rows[0].id);
      }
    }

    // Step 4: Attach 2 HTTPS evidence links -> PENDING; reject http://, javascript:, https://localhost
    const ev1 = await httpJson('/api/candidate/skill-claims/evidence', {
      method: 'POST',
      token: cand1.token,
      body: {
        skillClaimId: targetClaimIds[0],
        skillName: reqRows[0].name,
        evidenceType: 'GITHUB_REPO',
        title: 'Node API Proof',
        externalUrl: 'https://github.com/octocat/hello-world',
      },
    });
    const ev2 = await httpJson('/api/candidate/skill-claims/evidence', {
      method: 'POST',
      token: cand1.token,
      body: {
        skillClaimId: targetClaimIds[1],
        skillName: reqRows[1].name,
        evidenceType: 'GITHUB_REPO',
        title: 'Postgres Schema Proof',
        externalUrl: 'https://github.com/octocat/Spoon-Knife',
      },
    });
    const badHttp = await httpJson('/api/candidate/skill-claims/evidence', {
      method: 'POST',
      token: cand1.token,
      body: { skillClaimId: targetClaimIds[2], skillName: reqRows[2].name, evidenceType: 'GITHUB_REPO', title: 'Bad HTTP', externalUrl: 'http://example.com/repo' },
    });
    const badJs = await httpJson('/api/candidate/skill-claims/evidence', {
      method: 'POST',
      token: cand1.token,
      body: { skillClaimId: targetClaimIds[2], skillName: reqRows[2].name, evidenceType: 'GITHUB_REPO', title: 'Bad JS', externalUrl: 'javascript:alert(1)' },
    });
    const badLocal = await httpJson('/api/candidate/skill-claims/evidence', {
      method: 'POST',
      token: cand1.token,
      body: { skillClaimId: targetClaimIds[2], skillName: reqRows[2].name, evidenceType: 'GITHUB_REPO', title: 'Bad Local', externalUrl: 'http://localhost/repo' },
    });
    const ev1Id = ev1.data?.evidence?.id || ev1.data?.id;
    const ev2Id = ev2.data?.evidence?.id || ev2.data?.id;
    record(
      '4. HTTPS evidence PENDING + unsafe URLs rejected',
      '2 valid 201 PENDING; http/js/localhost 400',
      `ev1=${ev1.status}(${ev1.data?.v1ProofStatus}), ev2=${ev2.status}(${ev2.data?.v1ProofStatus}), http=${badHttp.status}, js=${badJs.status}, local=${badLocal.status}`,
      ev1.status === 201 && ev2.status === 201 && badHttp.status === 400 && badJs.status === 400 && badLocal.status === 400
    );

    // Step 5: Candidate applies to vacancy -> immutable application_snapshots row + targets.snapshot_id
    const applyRes = await httpJson('/api/candidate-portal/targets', {
      method: 'POST',
      token: cand1.token,
      body: { vacancyId },
    });
    const targetId = applyRes.data?.target?.id;
    const snapCheck = await pool.query(
      `SELECT t.snapshot_id, s.id AS snap_row_id, s.payload
         FROM targets t
         LEFT JOIN application_snapshots s ON s.target_id = t.id
        WHERE t.id = $1`,
      [targetId]
    );
    const snapBefore = snapCheck.rows[0]?.payload;
    record(
      '5. Apply creates immutable snapshot row',
      'HTTP 201 + targets.snapshot_id linked to application_snapshots',
      `apply=${applyRes.status}, snapshot_id=${snapCheck.rows[0]?.snapshot_id || 'null'}, rowFound=${Boolean(snapCheck.rows[0]?.snap_row_id)}`,
      applyRes.status === 201 && Boolean(snapCheck.rows[0]?.snapshot_id) && Boolean(snapCheck.rows[0]?.snap_row_id)
    );

    // Step 6: Candidate edits a claim after apply -> snapshot payload unchanged
    const editRes = await httpJson(`/api/candidate/skill-claims/${targetClaimIds[2]}`, {
      method: 'PATCH',
      token: cand1.token,
      body: { skillName: 'Docker Compose' },
    });
    const snapAfterRes = await pool.query(`SELECT payload FROM application_snapshots WHERE target_id = $1`, [targetId]);
    const snapUnchanged = JSON.stringify(snapBefore) === JSON.stringify(snapAfterRes.rows[0]?.payload);
    record(
      '6. Edit claim post-apply leaves snapshot unchanged',
      'PATCH 200 + identical snapshot JSONB',
      `patch=${editRes.status}, unchanged=${snapUnchanged}`,
      editRes.status === 200 && snapUnchanged
    );

    // Step 7: Reviewer accepts 2 evidence items (min 5-char note); self-review 403 & 4-char note 400
    const acc1 = await httpJson(`/api/company/skill-claims/evidence/${ev1Id}/verify`, {
      method: 'POST',
      token: comp.token,
      body: { decision: 'ACCEPT', reviewerNote: 'Verified repository ownership and code.' },
    });
    const acc2 = await httpJson(`/api/company/skill-claims/evidence/${ev2Id}/verify`, {
      method: 'POST',
      token: comp.token,
      body: { decision: 'ACCEPT', reviewerNote: 'Verified SQL migrations and schema.' },
    });
    const shortNote = await httpJson(`/api/company/skill-claims/evidence/${ev1Id}/verify`, {
      method: 'POST',
      token: comp.token,
      body: { decision: 'ACCEPT', reviewerNote: 'good' },
    });
    const selfReview = await httpJson(`/api/company/skill-claims/evidence/${ev1Id}/verify`, {
      method: 'POST',
      token: cand1.token,
      body: { decision: 'ACCEPT', reviewerNote: 'Self verifying my own work.' },
    });
    record(
      '7. Reviewer ACCEPT x2; short note 400; self-review 403',
      'acc1/acc2=200, shortNote=400, selfReview=403',
      `acc1=${acc1.status}, acc2=${acc2.status}, shortNote=${shortNote.status}, selfReview=${selfReview.status}`,
      acc1.status === 200 && acc2.status === 200 && shortNote.status === 400 && selfReview.status === 403
    );

    // Step 8: Coverage endpoint stays snapshot-frozen; post-apply acceptances appear only in informational live_review
    const covRes = await httpJson(`/api/company/vacancies/${vacancyId}/coverage`, { token: comp.token });
    const covPayload = covRes.data?.data ?? covRes.data;
    const covRow = covPayload?.candidates?.find((c) => c.targetId === targetId);
    const expectedSnapSummary = '0 of 3 VERIFIED, 2 PENDING, 1 gaps';
    const expectedLiveSummary = '2 of 3 VERIFIED';
    record(
      '8. GET /coverage snapshot-frozen + live_review badge',
      `HTTP 200, summary="${expectedSnapSummary}", live_review.summary="${expectedLiveSummary}", reviewed_after_apply=true`,
      `status=${covRes.status}, summary="${covRow?.summary || 'missing'}", live="${covRow?.live_review?.summary || 'missing'}", reviewed_after_apply=${covRow?.live_review?.reviewed_after_apply}`,
      covRes.status === 200 &&
        covRow?.summary === expectedSnapSummary &&
        covRow?.live_review?.reviewed_after_apply === true &&
        covRow?.live_review?.summary === expectedLiveSummary
    );

    // Step 9: HR records HOLD with <5 char reason (400), then valid reason (200) -> DB stores ON_HOLD + decision_snapshot_id
    const holdBad = await httpJson(`/api/company/vacancies/${vacancyId}/candidates/${targetId}/decision`, {
      method: 'POST',
      token: comp.token,
      body: { decision: 'HOLD', reason: 'wait' },
    });
    const holdReason = 'Holding pending second reviewer check on Docker evidence';
    const holdOk = await httpJson(`/api/company/vacancies/${vacancyId}/candidates/${targetId}/decision`, {
      method: 'POST',
      token: comp.token,
      body: { decision: 'HOLD', reason: holdReason },
    });
    const dbDec = await pool.query(
      `SELECT status, recruiter_decision, snapshot_id, decision_snapshot_id FROM targets WHERE id = $1`,
      [targetId]
    );
    const decRow = dbDec.rows[0] || {};
    const snapshotLinked = Boolean(decRow.snapshot_id) && decRow.decision_snapshot_id === decRow.snapshot_id;
    record(
      '9. HOLD short reason 400; valid HOLD 200 -> DB ON_HOLD + decision_snapshot_id',
      'bad=400, ok=200, status=HOLD, recruiter_decision=ON_HOLD, decision_snapshot_id=snapshot_id',
      `bad=${holdBad.status}, ok=${holdOk.status}, status=${decRow.status}, recruiter_decision=${decRow.recruiter_decision}, decision_snapshot_id=${decRow.decision_snapshot_id || 'null'}, matchesSnapshot=${snapshotLinked}`,
      holdBad.status === 400 && holdOk.status === 200 && decRow.recruiter_decision === 'ON_HOLD' && snapshotLinked
    );

    // Step 10: Candidate tracker shows On Hold + reason; candidate 2 cannot see candidate 1 target
    await pool.query(`UPDATE users SET email_verified = TRUE WHERE LOWER(email) = LOWER($1)`, [process.env.E2E_CANDIDATE2_EMAIL]);
    const cand2 = await login(process.env.E2E_CANDIDATE2_EMAIL, process.env.E2E_CANDIDATE2_PASSWORD);
    const tr1 = await httpJson('/api/candidate-portal/tracker', { token: cand1.token });
    const tr2 = await httpJson('/api/candidate-portal/tracker', { token: cand2.token });
    const t1Row = (tr1.data?.targets || []).find((t) => t.target_id === targetId);
    const leaked = (tr2.data?.targets || []).some((t) => t.target_id === targetId);
    record(
      '10. Tracker shows On Hold + reason; isolated per candidate',
      'cand1 sees On Hold + reason; cand2 sees none',
      `status=${t1Row?.status}, reasonMatch=${t1Row?.decision_reason === holdReason}, leakedToCand2=${leaked}`,
      t1Row?.status === 'On Hold' && t1Row?.decision_reason === holdReason && !leaked
    );

    // Step 11: Audit logs contain approval, evidence review, and decision entries
    const auditRes = await pool.query(
      `SELECT action, actor_role, old_status, new_status, reason
         FROM audit_logs
        WHERE entity_id IN ($1, $2, $3, $4)
        ORDER BY created_at DESC`,
      [companyId, ev1Id, ev2Id, targetId]
    );
    const actions = new Set(auditRes.rows.map((r) => r.action));
    const hasApproval = actions.has('COMPANY_APPROVED');
    const hasReview = auditRes.rows.some((r) => String(r.action).includes('EVIDENCE') && Boolean(r.reason));
    const hasDecision = actions.has('RECRUITER_DECISION_ON_HOLD');
    record(
      '11. Audit logs recorded for approval, review, decision',
      'COMPANY_APPROVED + evidence review + RECRUITER_DECISION_ON_HOLD',
      `hasApproval=${hasApproval}, hasReview=${hasReview}, hasDecision=${hasDecision}`,
      hasApproval && hasReview && hasDecision
    );
  } catch (err) {
    console.error('E2E script error:', err);
    record('Unhandled E2E error', 'No exception', err.message, false);
  } finally {
    writeReport();
    await pool.end().catch(() => {});
  }
  const failed = results.filter((r) => r.status === 'FAIL').length;
  process.exit(failed > 0 ? 1 : 0);
}

main();
