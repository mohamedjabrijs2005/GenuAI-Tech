const express = require('express');
const pool = require('../database/pool');
const { authenticate, requireCandidate } = require('../middleware/auth');
const { mutationLimiter } = require('../middleware/rateLimiter');
const { recomputeTargetCoverage } = require('../services/evidenceService');
const { computeTargetSkillProof } = require('../services/skillProofService');
const { createSnapshotForTarget } = require('../services/applicationSnapshotService');
const { sendEmail } = require('../services/email');
const { trackEvent } = require('../services/analyticsService');
const candidatePracticeService = require('../services/candidatePracticeService');
const candidateSessionService = require('../services/candidateSessionService');
const {
  ensureOfficialQuestionsForRole,
  sanitizeQuestionsForCandidate,
  checkAssessmentEligibility,
} = require('../services/officialAssessmentService');

const { evaluateTargetQuota } = require('../services/targetQuotaPolicy');
const { recommendRoles } = require('../services/roleRecommendationService');
const { evaluateAlert, ALERT_THRESHOLD } = require('../config/jobAlerts');
const { buildLedger } = require('../config/skillLedger');
const { whatWouldChange } = require('../config/whatWouldChange');
const { toPublicDecision, toCandidateTrackerLabel } = require('../config/v1Decision');
const { toV1ProofStatus } = require('../config/skillVerification');
const { validateEvidenceUrl, inspectEvidenceLink } = require('../utils/evidenceLinkChecker');
const { lookupSkillKey } = require('../services/skillLibraryService');
const PROOF_RANK = { claimed: 1, assessed: 2, verified: 3 };
const router = express.Router();

/**
 * Safely parse persisted autosave answers (may be JSON string or object).
 */
function safeParseAnswers(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch (_) { return {}; }
}

/**
 * Helper: Calculate Profile Completion Checklist & Percentage
 */
function calculateProfileCompletion(profile) {
  const items = [
    {
      key: 'basic',
      label: 'Basic information (Name, Email, Phone)',
      completed: !!(profile.first_name && profile.last_name && profile.email && profile.phone && profile.phone !== '—'),
    },
    {
      key: 'location',
      label: 'Location',
      completed: !!(profile.location && profile.location !== 'Global' && profile.location.trim() !== ''),
    },
    {
      key: 'resume',
      label: 'Upload resume or CV',
      completed: !!(profile.resume_url && profile.resume_url.trim() !== ''),
    },
    {
      key: 'education',
      label: 'Education background',
      completed: Array.isArray(profile.education) && profile.education.length > 0,
    },
    {
      key: 'skills',
      label: 'General skills checklist',
      completed: Array.isArray(profile.general_skills) && profile.general_skills.length > 0,
    },
    {
      key: 'experience',
      label: 'Experience summary or employment history',
      completed: !!(
        (profile.experience_summary && profile.experience_summary.trim() !== '') ||
        (Array.isArray(profile.employment_history) && profile.employment_history.length > 0)
      ),
    },
    {
      key: 'links',
      label: 'Portfolio, GitHub or LinkedIn link',
      completed: !!(profile.github_url || profile.portfolio_url || profile.linkedin_url),
    },
  ];

  const completedCount = items.filter((i) => i.completed).length;
  const percentage = Math.round((completedCount / items.length) * 100);
  const missingItems = items.filter((i) => !i.completed).map((i) => i.label);

  return {
    percentage,
    items: items.map((i) => ({ key: i.key, label: i.label, completed: i.completed })),
    completedCount,
    totalCount: items.length,
    items,
    missingItems,
  };
}

// ============================================================
// PUBLIC / CANDIDATE VACANCY DISCOVERY
// ============================================================

// GET /api/candidate-portal/vacancies
// Public / candidate discovery: Returns ONLY published vacancies from approved, non-suspended companies
router.get('/vacancies', async (req, res) => {
  try {
    const { search, department, level, workMode } = req.query;

    let query = `
      SELECT cr.id, cr.title, cr.job_description, cr.experience_level, cr.employment_type,
             cr.location, cr.work_mode, cr.salary_range, cr.vacancy_count,
             cr.published_at, cr.created_at, cr.closing_date, cr.application_deadline,
             cr.id AS role_id,
             d.id AS department_id, d.name AS department_name,
             c.id AS company_id, c.name AS company_name, c.verification_status AS company_status,
             vv.id AS vacancy_version_id, vv.version_number,
             COUNT(DISTINCT r.id) AS requirements_count
      FROM company_roles cr
      JOIN companies c ON c.id = cr.company_id
      LEFT JOIN departments d ON d.id = cr.department_id
      LEFT JOIN vacancy_versions vv ON vv.role_id = cr.id AND (vv.status = 'Published' OR vv.status = 'Approved')
      LEFT JOIN requirements r ON r.role_id = cr.id
      WHERE cr.status = 'PUBLISHED'
        AND (c.verification_status = 'APPROVED' OR c.verification_status = 'ACTIVE')
        AND c.suspended_at IS NULL
        AND c.onboarding_submitted = TRUE
        AND c.name IS NOT NULL AND c.name != 'N/A' AND TRIM(c.name) != ''
        AND (cr.closing_date IS NULL OR cr.closing_date >= CURRENT_DATE)
        AND (cr.application_deadline IS NULL OR cr.application_deadline >= CURRENT_DATE)
    `;
    const params = [];

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      query += ` AND (cr.title ILIKE $${params.length} OR c.name ILIKE $${params.length})`;
    }
    if (department && department !== 'ALL') {
      params.push(department);
      query += ` AND d.name = $${params.length}`;
    }
    if (level && level !== 'ALL') {
      params.push(level);
      query += ` AND cr.experience_level = $${params.length}`;
    }
    if (workMode && workMode !== 'ALL') {
      params.push(workMode);
      query += ` AND cr.work_mode = $${params.length}`;
    }

    query += ` GROUP BY cr.id, d.id, d.name, c.id, c.name, c.verification_status, vv.id, vv.version_number ORDER BY cr.published_at DESC NULLS LAST, cr.created_at DESC`;

    const result = await pool.query(query, params);
    return res.json({ vacancies: result.rows });
  } catch (err) {
    if (err.code === 'ECONNREFUSED' || err.message?.includes('ECONNREFUSED')) {
      return res.json({ vacancies: [] });
    }
    console.error('Candidate vacancies discovery error:', err);
    return res.status(500).json({ error: 'Failed to fetch published vacancies' });
  }
});

// GET /api/candidate-portal/vacancies/:id
// Public / candidate detail view of a verified published vacancy
router.get('/vacancies/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return res.status(404).json({ error: 'Vacancy not found or is not currently published.' });
    }

    const roleRes = await pool.query(
      `SELECT cr.id, cr.title, cr.job_description, cr.experience_level, cr.employment_type,
              cr.location, cr.work_mode, cr.salary_range, cr.vacancy_count, cr.status,
              cr.published_at, cr.created_at, cr.closing_date, cr.application_deadline,
              cr.id AS role_id,
              d.id AS department_id, d.name AS department_name,
              c.id AS company_id, c.name AS company_name, c.website AS company_website,
              c.industry AS company_industry, c.description AS company_description,
              c.location AS company_location, c.verification_status AS company_status,
              vv.id AS vacancy_version_id, vv.version_number
       FROM company_roles cr
       JOIN companies c ON c.id = cr.company_id
       LEFT JOIN departments d ON d.id = cr.department_id
       LEFT JOIN vacancy_versions vv ON vv.role_id = cr.id AND (vv.status = 'Published' OR vv.status = 'Approved')
       WHERE cr.id = $1
         AND cr.status = 'PUBLISHED'
         AND (c.verification_status = 'APPROVED' OR c.verification_status = 'ACTIVE')
         AND c.suspended_at IS NULL
         AND c.onboarding_submitted = TRUE
         AND c.name IS NOT NULL AND c.name != 'N/A' AND TRIM(c.name) != ''
         AND (cr.closing_date IS NULL OR cr.closing_date >= CURRENT_DATE)
         AND (cr.application_deadline IS NULL OR cr.application_deadline >= CURRENT_DATE)`,
      [id]
    );

    if (roleRes.rowCount === 0) {
      return res.status(404).json({ error: 'Vacancy not found or is not currently published.' });
    }

    const vacancy = roleRes.rows[0];

    // Fetch requirements mapped to this vacancy
    const reqRes = await pool.query(
      `SELECT id, name, description, requirement_type, importance, eval_method, evaluation_methods, weight
       FROM requirements
       WHERE role_id = $1
       ORDER BY created_at ASC`,
      [id]
    );

    return res.json({
      vacancy,
      requirements: reqRes.rows,
    });
  } catch (err) {
    console.error('Candidate vacancy detail error:', err);
    return res.status(500).json({ error: 'Failed to fetch vacancy details' });
  }
});

// ============================================================
// CANDIDATE AUTHENTICATED WORKSPACE ENDPOINTS
// ============================================================

// GET /api/candidate-portal/dashboard
// Honest, action-oriented candidate home metrics
router.get('/dashboard', authenticate, requireCandidate, async (req, res) => {
  try {
    const candRes = await pool.query(
      `SELECT id, email, first_name, last_name, phone, location, resume_url, education,
              general_skills, experience_summary, employment_history, github_url, portfolio_url,
              linkedin_url, languages, work_preferences, accessibility_needs, privacy_settings, created_at
       FROM candidates WHERE email = $1`,
      [req.user.email]
    );

    let candidate;
    if (candRes.rowCount === 0) {
      const newCand = await pool.query(
        `INSERT INTO candidates (first_name, last_name, email, phone, location)
         VALUES ($1, $2, $3, '—', 'Global')
         RETURNING *`,
        [req.user.first_name, req.user.last_name, req.user.email]
      );
      candidate = newCand.rows[0];
    } else {
      candidate = candRes.rows[0];
    }

    const candidateId = candidate.id;
    const completion = calculateProfileCompletion(candidate);

    // 1. Active Targets count & list
    const targetsRes = await pool.query(
      `SELECT t.id AS target_id, t.status AS target_status, t.targeted_at, t.last_activity_at,
              cr.id AS vacancy_id, cr.title AS vacancy_title, cr.experience_level, cr.location, cr.work_mode,
              cr.status AS vacancy_status,
              c.id AS company_id, c.name AS company_name, c.verification_status AS company_status,
              d.name AS department_name,
              vv.id AS vacancy_version_id, vv.version_number,
              COUNT(DISTINCT r.id) AS requirements_count,
              tc.total_requirements, tc.supported_count, tc.limited_count, tc.pending_count, tc.gap_count, tc.coverage_pct
       FROM targets t
       JOIN company_roles cr ON cr.id = t.vacancy_id
       JOIN companies c ON c.id = t.company_id
       LEFT JOIN departments d ON d.id = cr.department_id
       LEFT JOIN vacancy_versions vv ON vv.id = t.vacancy_version_id
       LEFT JOIN requirements r ON r.role_id = cr.id
       LEFT JOIN target_coverage tc ON tc.target_id = t.id
       WHERE t.candidate_id = $1
       GROUP BY t.id, cr.id, c.id, d.name, vv.id, vv.version_number,
                tc.total_requirements, tc.supported_count, tc.limited_count, tc.pending_count, tc.gap_count, tc.coverage_pct
       ORDER BY t.targeted_at DESC`,
      [candidateId]
    );
    const allTargets = targetsRes.rows;
    const activeTargets = allTargets.filter((t) => !['WITHDRAWN', 'CLOSED'].includes(t.target_status));

    // 2. Published Vacancies count
    const vacCountRes = await pool.query(
      `SELECT COUNT(DISTINCT cr.id) AS count
       FROM company_roles cr
       JOIN companies c ON c.id = cr.company_id
       WHERE cr.status = 'PUBLISHED'
         AND c.verification_status = 'APPROVED'
         AND c.suspended_at IS NULL`
    );
    const publishedVacanciesCount = parseInt(vacCountRes.rows[0]?.count || 0, 10);

    // 3. Evidence Awaiting Action count (drafts + more info requested)
    const evActionRes = await pool.query(
      `SELECT COUNT(e.id) AS count
       FROM evidence e
       WHERE e.candidate_id = $1 AND e.review_status IN ('DRAFT', 'MORE_INFORMATION_REQUESTED')`,
      [candidateId]
    );
    const evidenceAwaitingActionCount = parseInt(evActionRes.rows[0]?.count || 0, 10);

    // 4. Upcoming schedule (candidate interviews)
    let upcomingSchedule = null;
    try {
      const interviewRes = await pool.query(
        `SELECT i.id, i.scheduled_at, i.duration_mins AS duration_minutes, i.interview_type, i.status, i.video_link AS meeting_link,
                cr.title AS vacancy_title, c.name AS company_name
         FROM interviews i
         JOIN applications a ON a.id = i.application_id
         LEFT JOIN company_roles cr ON cr.id = a.role_id
         LEFT JOIN companies c ON c.id = i.company_id
         WHERE a.candidate_id = $1 AND i.scheduled_at >= NOW() AND LOWER(i.status) != 'cancelled'
         ORDER BY i.scheduled_at ASC LIMIT 1`,
        [candidateId]
      );
      if (interviewRes.rowCount > 0) {
        upcomingSchedule = interviewRes.rows[0];
      }
    } catch (_) { }

    // 5. Action Required items (honest, real tasks)
    const actionRequired = [];
    if (completion.percentage < 100 && completion.missingItems.length > 0) {
      actionRequired.push({
        id: 'complete-profile',
        title: 'Complete your Global Profile',
        description: `Your profile is ${completion.percentage}% complete. Consider adding: ${completion.missingItems.slice(0, 2).join(', ')}.`,
        link: '/candidate/profile',
        priority: 'MEDIUM',
      });
    }

    if (evidenceAwaitingActionCount > 0) {
      actionRequired.push({
        id: 'evidence-action',
        title: 'Evidence Awaiting Submission or Review Response',
        description: `You have ${evidenceAwaitingActionCount} evidence item(s) saved as draft or requiring additional information.`,
        link: activeTargets.length > 0 ? `/candidate/targets/${activeTargets[0].target_id}/evidence` : '/candidate/targets',
        priority: 'HIGH',
      });
    }

    // Check if any active target has zero evidence submitted
    const targetsWithoutEvidence = activeTargets.filter(
      (t) => (t.supported_count || 0) === 0 && (t.pending_count || 0) === 0 && (t.requirements_count || 0) > 0
    );
    if (targetsWithoutEvidence.length > 0) {
      actionRequired.push({
        id: 'target-evidence-needed',
        title: `Submit evidence for ${targetsWithoutEvidence[0].vacancy_title}`,
        description: `You have an active target with ${targetsWithoutEvidence[0].requirements_count} role requirement(s) awaiting supporting evidence.`,
        link: `/candidate/targets/${targetsWithoutEvidence[0].target_id}/requirements`,
        priority: 'HIGH',
      });
    }

    // 6. Recent Candidate-Visible Activity (never internal admin / recruiter private notes)
    const activityRes = await pool.query(
      `SELECT a.id, a.action, a.entity_type, a.entity_id, a.new_status, a.reason, a.created_at,
              c.name AS company_name
       FROM audit_logs a
       LEFT JOIN companies c ON c.id = a.company_id
       WHERE (a.actor_user_id = $1 OR a.entity_id IN (
         SELECT id::text FROM targets WHERE candidate_id = $2
         UNION
         SELECT id::text FROM evidence WHERE candidate_id = $2
       ))
       AND a.action IN (
         'TARGET_CREATED', 'TARGET_WITHDRAWN', 'EVIDENCE_SUBMITTED', 'EVIDENCE_DRAFT_SAVED',
         'EVIDENCE_WITHDRAWN', 'EVIDENCE_ACCEPTED', 'EVIDENCE_LIMITED', 'EVIDENCE_MORE_INFORMATION_REQUESTED',
         'EVIDENCE_REJECTED', 'PROFILE_UPDATED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_RESCHEDULED', 'ACCOMMODATION_REQUESTED'
       )
       ORDER BY a.created_at DESC
       LIMIT 10`,
      [req.user.id, candidateId]
    );

    return res.json({
      candidate,
      profileCompletion: completion,
      activeTargetsCount: activeTargets.length,
      publishedVacanciesCount,
      evidenceAwaitingActionCount,
      upcomingSchedule,
      actionRequired,
      targets: allTargets,
      recentActivity: activityRes.rows,
    });
  } catch (err) {
    console.error('Candidate dashboard error:', err);
    return res.status(500).json({ error: 'Failed to fetch candidate dashboard metrics' });
  }
});

// GET /api/candidate-portal/profile
// Fetch full candidate profile
router.get('/profile', authenticate, requireCandidate, async (req, res) => {
  try {
    const candRes = await pool.query(
      `SELECT id, email, first_name, last_name, phone, location, resume_url, education,
              general_skills, experience_summary, employment_history, github_url, portfolio_url,
              linkedin_url, languages, work_preferences, accessibility_needs, privacy_settings,
              created_at, updated_at
       FROM candidates
       WHERE LOWER(email) = LOWER($1)`,
      [req.user.email]
    );

    if (candRes.rowCount === 0) {
      const newCand = await pool.query(
        `INSERT INTO candidates (first_name, last_name, email, phone, location)
         VALUES ($1, $2, $3, '—', 'Global')
         RETURNING id, email, first_name, last_name, phone, location, resume_url, created_at, updated_at`,
        [req.user.first_name, req.user.last_name, req.user.email]
      );
      const profile = newCand.rows[0];
      return res.json({ profile, completion: calculateProfileCompletion(profile) });
    }

    const profile = candRes.rows[0];
    return res.json({ profile, completion: calculateProfileCompletion(profile) });
  } catch (err) {
    console.error('Get candidate profile error:', err);
    return res.status(500).json({ error: 'Failed to fetch candidate profile' });
  }
});

// PUT & PATCH /api/candidate-portal/profile
// Update candidate profile
const handleProfileUpdate = async (req, res) => {
  const firstName = req.body.firstName || req.body.first_name;
  const lastName = req.body.lastName || req.body.last_name;
  const phone = req.body.phone;
  const location = req.body.location;
  const resumeUrl = req.body.resumeUrl !== undefined ? req.body.resumeUrl : req.body.resume_url;
  const education = req.body.education;
  const generalSkills = req.body.generalSkills !== undefined ? req.body.generalSkills : req.body.general_skills;
  const experienceSummary = req.body.experienceSummary !== undefined ? req.body.experienceSummary : req.body.experience_summary;
  const employmentHistory = req.body.employmentHistory !== undefined ? req.body.employmentHistory : req.body.employment_history;
  const githubUrl = req.body.githubUrl !== undefined ? req.body.githubUrl : req.body.github_url;
  const portfolioUrl = req.body.portfolioUrl !== undefined ? req.body.portfolioUrl : req.body.portfolio_url;
  const linkedinUrl = req.body.linkedinUrl !== undefined ? req.body.linkedinUrl : req.body.linkedin_url;
  const languages = req.body.languages;
  const workPreferences = req.body.workPreferences !== undefined ? req.body.workPreferences : req.body.work_preferences;
  const accessibilityNeeds = req.body.accessibilityNeeds !== undefined ? req.body.accessibilityNeeds : req.body.accessibility_needs;
  const privacySettings = req.body.privacySettings !== undefined ? req.body.privacySettings : req.body.privacy_settings;

  const onboardingSubmitted = req.body.onboardingSubmitted === true || req.body.onboarding_submitted === true;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Update users table for name if provided
    if (firstName || lastName) {
      await client.query(
        `UPDATE users
         SET first_name = COALESCE($1, first_name),
             last_name = COALESCE($2, last_name),
             updated_at = NOW()
         WHERE LOWER(email) = LOWER($3)`,
        [firstName || null, lastName || null, req.user.email]
      );
    }

    // Ensure candidate row exists
    await client.query(
      `INSERT INTO candidates (first_name, last_name, email, phone, location)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO NOTHING`,
      [req.user.first_name || firstName || 'Candidate', req.user.last_name || lastName || 'User', req.user.email, phone || '—', location || 'Global']
    );

    // Update candidates table
    const updateRes = await client.query(
      `UPDATE candidates
       SET first_name = COALESCE($1, first_name),
           last_name = COALESCE($2, last_name),
           phone = COALESCE($3, phone),
           location = COALESCE($4, location),
           resume_url = COALESCE($5, resume_url),
           education = COALESCE($6, education),
           general_skills = COALESCE($7, general_skills),
           experience_summary = COALESCE($8, experience_summary),
           employment_history = COALESCE($9, employment_history),
           github_url = COALESCE($10, github_url),
           portfolio_url = COALESCE($11, portfolio_url),
           linkedin_url = COALESCE($12, linkedin_url),
           languages = COALESCE($13, languages),
           work_preferences = COALESCE($14, work_preferences),
           accessibility_needs = COALESCE($15, accessibility_needs),
           privacy_settings = COALESCE($16, privacy_settings),
           onboarding_submitted = CASE WHEN $18 = TRUE THEN TRUE ELSE onboarding_submitted END,
           updated_at = NOW()
       WHERE LOWER(email) = LOWER($17)
       RETURNING id, email, first_name, last_name, phone, location, resume_url, education,
                 general_skills, experience_summary, employment_history, github_url, portfolio_url,
                 linkedin_url, languages, work_preferences, accessibility_needs, privacy_settings,
                 onboarding_submitted, created_at, updated_at`,
      [
        firstName || null,
        lastName || null,
        phone || null,
        location || null,
        resumeUrl || null,
        education ? JSON.stringify(education) : null,
        generalSkills ? JSON.stringify(generalSkills) : null,
        experienceSummary !== undefined ? experienceSummary : null,
        employmentHistory ? JSON.stringify(employmentHistory) : null,
        githubUrl !== undefined ? githubUrl : null,
        portfolioUrl !== undefined ? portfolioUrl : null,
        linkedinUrl !== undefined ? linkedinUrl : null,
        languages ? JSON.stringify(languages) : null,
        workPreferences ? JSON.stringify(workPreferences) : null,
        accessibilityNeeds !== undefined ? accessibilityNeeds : null,
        privacySettings ? JSON.stringify(privacySettings) : null,
        req.user.email,
        onboardingSubmitted,
      ]
    );

    if (updateRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Candidate profile not found' });
    }

    const updatedProfile = updateRes.rows[0];

    // Candidate activity log
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, new_status, reason, metadata)
       VALUES ($1, 'CANDIDATE', 'PROFILE_UPDATED', 'Candidate', $2, 'UPDATED', 'Candidate updated global profile', $3)`,
      [
        req.user.id,
        updatedProfile.id,
        JSON.stringify({ email: req.user.email, timestamp: new Date().toISOString() }),
      ]
    );

    await client.query('COMMIT');

    const completion = calculateProfileCompletion(updatedProfile);

    return res.json({
      message: 'Profile updated successfully',
      profile: updatedProfile,
      completion,
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { }
    console.error('Update candidate profile error:', err);
    return res.status(500).json({ error: 'Failed to update candidate profile' });
  } finally {
    client.release();
  }
};

router.put('/profile', authenticate, requireCandidate, handleProfileUpdate);
router.patch('/profile', authenticate, requireCandidate, handleProfileUpdate);

// GET /api/candidate-portal/targets
// List active targets for the authenticated candidate
router.get('/targets', authenticate, requireCandidate, async (req, res) => {
  try {
    const candRes = await pool.query(
      'SELECT id FROM candidates WHERE email = $1',
      [req.user.email]
    );

    if (candRes.rowCount === 0) {
      return res.json({ targets: [] });
    }

    const candidateId = candRes.rows[0].id;

    const targetsRes = await pool.query(
      `SELECT t.id AS target_id, t.status AS target_status, t.targeted_at, t.last_activity_at,
              cr.id AS vacancy_id, cr.title AS vacancy_title, cr.experience_level, cr.location, cr.work_mode,
              cr.status AS vacancy_status,
              c.id AS company_id, c.name AS company_name, c.verification_status AS company_status,
              d.name AS department_name,
              vv.id AS vacancy_version_id, vv.version_number,
              COUNT(DISTINCT r.id) AS requirements_count,
              tc.total_requirements, tc.supported_count, tc.limited_count, tc.pending_count, tc.gap_count, tc.coverage_pct
       FROM targets t
       JOIN company_roles cr ON cr.id = t.vacancy_id
       JOIN companies c ON c.id = t.company_id
       LEFT JOIN departments d ON d.id = cr.department_id
       LEFT JOIN vacancy_versions vv ON vv.id = t.vacancy_version_id
       LEFT JOIN requirements r ON r.role_id = cr.id
       LEFT JOIN target_coverage tc ON tc.target_id = t.id
       WHERE t.candidate_id = $1 AND t.status <> 'WITHDRAWN'
       GROUP BY t.id, cr.id, c.id, d.name, vv.id, vv.version_number,
                tc.total_requirements, tc.supported_count, tc.limited_count, tc.pending_count, tc.gap_count, tc.coverage_pct
       ORDER BY t.targeted_at DESC`,
      [candidateId]
    );

    return res.json({ targets: targetsRes.rows });
  } catch (err) {
    if (err.code === 'ECONNREFUSED' || err.message?.includes('ECONNREFUSED')) {
      return res.json({ targets: [] });
    }
    console.error('Get targets error:', err);
    return res.status(500).json({ error: 'Failed to fetch candidate targets' });
  }
});

// GET /api/candidate-portal/targets/:id
// Get single target workspace detail for authenticated candidate
// POST /api/candidate-portal/education/replace-from-resume
// Rebuilds the profile's education from the most recent resume parse (replaces old or wrong rows).
router.post('/education/replace-from-resume', authenticate, requireCandidate, async (req, res) => {
  try {
    const latest = await pool.query(
      `SELECT extracted_education FROM parsed_resumes
        WHERE candidate_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [req.candidateId]
    );
    if (latest.rowCount === 0) {
      return res.status(404).json({ error: 'Upload your resume first, then replace education from it.' });
    }
    const entries = Array.isArray(latest.rows[0].extracted_education) ? latest.rows[0].extracted_education : [];
    const clean = entries
      .slice(0, 10)
      .map((e) => ({
        degree: String(e?.degree || '').trim().slice(0, 160),
        institution: String(e?.institution || '').trim().slice(0, 160),
        year: String(e?.year || '').trim().slice(0, 20),
      }))
      .filter((e) => e.degree || e.institution);
    if (clean.length === 0) {
      return res.status(422).json({ error: 'No education was found in your latest resume. Re-upload the resume and try again.' });
    }
    await pool.query(`UPDATE candidates SET education = $2::jsonb WHERE id = $1`, [req.candidateId, JSON.stringify(clean)]);
    return res.json({ education: clean });
  } catch (err) {
    console.error('Replace education error:', err);
    return res.status(500).json({ error: 'Could not replace education from your resume.' });
  }
});

// GET /api/candidate-portal/tracker — applications & targets by stage, plus interests not yet applied
router.get('/tracker', authenticate, requireCandidate, async (req, res) => {
  try {
    const candidateId = req.candidateId;
    const [appsRes, interestsRes, targetsRes] = await Promise.all([
      pool.query(
        `SELECT a.id, a.status, a.verification_status, a.created_at,
                cr.id AS vacancy_id, cr.title AS vacancy_title, cr.location, cr.work_mode,
                c.name AS company_name
           FROM applications a
           JOIN company_roles cr ON cr.id = a.role_id
           JOIN companies c ON c.id = cr.company_id
          WHERE a.candidate_id = $1
          ORDER BY a.created_at DESC
          LIMIT 200`,
        [candidateId]
      ),
      pool.query(
        `SELECT t.id AS target_id, t.status AS target_status, t.targeted_at,
                cr.id AS vacancy_id, cr.title AS vacancy_title, cr.location, cr.work_mode,
                c.name AS company_name
           FROM targets t
           JOIN company_roles cr ON cr.id = t.vacancy_id
           JOIN companies c ON c.id = cr.company_id
          WHERE t.candidate_id = $1
            AND t.status NOT IN ('WITHDRAWN', 'CLOSED')
            AND NOT EXISTS (
              SELECT 1 FROM applications a
               WHERE a.candidate_id = t.candidate_id AND a.role_id = t.vacancy_id
            )
          ORDER BY t.targeted_at DESC
          LIMIT 200`,
        [candidateId]
      ),
      pool.query(
        `SELECT t.id AS target_id, t.status AS target_status, t.recruiter_decision,
                t.recruiter_notes, t.rejection_reasons, t.recruiter_decided_at,
                t.targeted_at AS applied_at, t.snapshot_id,
                cr.id AS vacancy_id, cr.title AS vacancy_title, cr.location, cr.work_mode,
                c.name AS company_name
           FROM targets t
           JOIN company_roles cr ON cr.id = t.vacancy_id
           JOIN companies c ON c.id = cr.company_id
          WHERE t.candidate_id = $1
            AND t.status NOT IN ('WITHDRAWN', 'CLOSED')
          ORDER BY t.targeted_at DESC
          LIMIT 200`,
        [candidateId]
      ),
    ]);

    const targets = targetsRes.rows.map((row) => {
      const publicDecision = toPublicDecision(row.recruiter_decision);
      const hasDecision = publicDecision !== 'APPLIED';
      let decisionReason = null;
      if (hasDecision) {
        if (typeof row.recruiter_notes === 'string' && row.recruiter_notes.trim()) {
          decisionReason = row.recruiter_notes.trim();
        } else if (Array.isArray(row.rejection_reasons) && row.rejection_reasons.length > 0) {
          decisionReason = row.rejection_reasons.join(', ');
        }
      }
      return {
        target_id: row.target_id,
        vacancy_id: row.vacancy_id,
        vacancy_title: row.vacancy_title,
        company_name: row.company_name,
        location: row.location,
        work_mode: row.work_mode,
        status: toCandidateTrackerLabel(row.recruiter_decision),
        decision: publicDecision,
        decision_reason: decisionReason,
        decided_at: hasDecision ? row.recruiter_decided_at : null,
        applied_at: row.applied_at,
        snapshot_id: row.snapshot_id || null,
      };
    });

    const counts = {};
    for (const row of appsRes.rows) counts[row.status] = (counts[row.status] || 0) + 1;
    const targetCounts = {};
    for (const row of targets) targetCounts[row.status] = (targetCounts[row.status] || 0) + 1;

    return res.json({
      applications: appsRes.rows,
      interests: interestsRes.rows,
      targets,
      counts,
      targetCounts,
    });
  } catch (err) {
    console.error('Tracker error:', err);
    return res.status(500).json({ error: 'Could not load your application tracker' });
  }
});

// GET /api/candidate-portal/job-alerts — published vacancies the candidate matches (50% of required skills)
router.get('/job-alerts', authenticate, requireCandidate, async (req, res) => {
  try {
    const [claimsRes, rolesRes] = await Promise.all([
      pool.query(
        `SELECT skill_name FROM skill_claims
          WHERE candidate_id = $1 AND confirmed_by_candidate = TRUE AND withdrawn_at IS NULL
            AND UPPER(verification_status) <> 'REJECTED'`,
        [req.candidateId]
      ),
      pool.query(
        `SELECT cr.id, cr.title, c.name AS company_name
           FROM company_roles cr
           JOIN companies c ON c.id = cr.company_id
          WHERE cr.status = 'PUBLISHED' AND c.verification_status = 'APPROVED' AND c.suspended_at IS NULL`
      ),
    ]);

    const confirmedKeys = claimsRes.rows.map((r) => lookupSkillKey(r.skill_name)).filter(Boolean);
    const roleIds = rolesRes.rows.map((r) => r.id);
    const reqRes = roleIds.length
      ? await pool.query(
          `SELECT role_id, skill_key, importance, mapping_status FROM requirements WHERE role_id = ANY($1)`,
          [roleIds]
        )
      : { rows: [] };
    const reqsByRole = new Map();
    for (const r of reqRes.rows) {
      if (!reqsByRole.has(r.role_id)) reqsByRole.set(r.role_id, []);
      reqsByRole.get(r.role_id).push(r);
    }

    const alerts = rolesRes.rows
      .map((role) => {
        const result = evaluateAlert(confirmedKeys, reqsByRole.get(role.id) || []);
        return { roleId: role.id, title: role.title, companyName: role.company_name, ...result };
      })
      .filter((a) => a.matches)
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
      .slice(0, 20);

    return res.json({ threshold: Math.round(ALERT_THRESHOLD * 100), alerts });
  } catch (err) {
    console.error('Job alerts error:', err);
    return res.status(500).json({ error: 'Could not load job alerts' });
  }
});

// GET /api/candidate-portal/alert-inbox — this candidate's job alerts, newest first
router.get('/alert-inbox', authenticate, requireCandidate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ja.vacancy_id, ja.score, ja.created_at, ja.read_at,
              cr.title, c.name AS company_name
         FROM job_alerts ja
         JOIN company_roles cr ON cr.id = ja.vacancy_id
         JOIN companies c ON c.id = cr.company_id
        WHERE ja.candidate_id = $1
        ORDER BY ja.created_at DESC
        LIMIT 50`,
      [req.candidateId]
    );
    const unread = result.rows.filter((r) => !r.read_at).length;
    return res.json({ alerts: result.rows, unread });
  } catch (err) {
    console.error('Alert inbox error:', err);
    return res.status(500).json({ error: 'Could not load your alerts' });
  }
});

// POST /api/candidate-portal/alert-inbox/read — mark all alerts as read
router.post('/alert-inbox/read', authenticate, requireCandidate, async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE job_alerts SET read_at = NOW() WHERE candidate_id = $1 AND read_at IS NULL`,
      [req.candidateId]
    );
    return res.json({ updated: result.rowCount });
  } catch (err) {
    console.error('Mark alerts read error:', err);
    return res.status(500).json({ error: 'Could not update your alerts' });
  }
});

// GET /api/candidate-portal/skill-ledger — each skill with its proof level and the next step
router.get('/skill-ledger', authenticate, requireCandidate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT skill_name, verification_status, confirmed_by_candidate
         FROM skill_claims
        WHERE candidate_id = $1 AND withdrawn_at IS NULL`,
      [req.candidateId]
    );
    const rows = result.rows.map((r) => ({ ...r, key: lookupSkillKey(r.skill_name) || null }));
    return res.json(buildLedger(rows));
  } catch (err) {
    console.error('Skill ledger error:', err);
    return res.status(500).json({ error: 'Could not load your skill ledger' });
  }
});

// GET /api/candidate-portal/what-would-change — the single proof that would raise each top role
router.get('/what-would-change', authenticate, requireCandidate, async (req, res) => {
  try {
    const [claimsRes, rolesRes] = await Promise.all([
      pool.query(
        `SELECT skill_name FROM skill_claims
          WHERE candidate_id = $1 AND confirmed_by_candidate = TRUE AND withdrawn_at IS NULL
            AND UPPER(verification_status) <> 'REJECTED'`,
        [req.candidateId]
      ),
      pool.query(
        `SELECT cr.id, cr.title FROM company_roles cr
           JOIN companies c ON c.id = cr.company_id
          WHERE cr.status = 'PUBLISHED' AND c.verification_status = 'APPROVED' AND c.suspended_at IS NULL`
      ),
    ]);
    const confirmedKeys = claimsRes.rows.map((r) => lookupSkillKey(r.skill_name)).filter(Boolean);
    const roleIds = rolesRes.rows.map((r) => r.id);
    const reqRes = roleIds.length
      ? await pool.query(`SELECT role_id, skill_key, importance, mapping_status FROM requirements WHERE role_id = ANY($1)`, [roleIds])
      : { rows: [] };
    const reqsByRole = new Map();
    for (const r of reqRes.rows) {
      if (!reqsByRole.has(r.role_id)) reqsByRole.set(r.role_id, []);
      reqsByRole.get(r.role_id).push(r);
    }
    const results = rolesRes.rows
      .map((role) => whatWouldChange({ title: role.title, requirements: reqsByRole.get(role.id) || [] }, confirmedKeys))
      .filter((r) => r.suggestions.length > 0 && r.currentPct > 0)
      .sort((a, b) => b.currentPct - a.currentPct)
      .slice(0, 3);
    return res.json({ roles: results });
  } catch (err) {
    console.error('What would change error:', err);
    return res.status(500).json({ error: 'Could not load suggestions' });
  }
});

// POST /api/candidate-portal/alert-preferences — opt in or out of job-alert emails
router.post('/alert-preferences', authenticate, requireCandidate, async (req, res) => {
  const value = req.body?.jobAlertEmail;
  if (typeof value !== 'boolean') return res.status(400).json({ error: 'jobAlertEmail must be true or false' });
  try {
    await pool.query(`UPDATE candidates SET job_alert_email = $2 WHERE id = $1`, [req.candidateId, value]);
    return res.json({ jobAlertEmail: value });
  } catch (err) {
    console.error('Alert preference error:', err);
    return res.status(500).json({ error: 'Could not save your preference' });
  }
});

// GET /api/candidate-portal/recommended-roles — top roles ranked by the candidate's skill proof
router.get('/recommended-roles', authenticate, requireCandidate, async (req, res) => {
  try {
    const candidateId = req.candidateId;
    const [claimsRes, rolesRes] = await Promise.all([
      pool.query(
        `SELECT skill_name, verification_status FROM skill_claims
         WHERE candidate_id = $1 AND confirmed_by_candidate = TRUE AND withdrawn_at IS NULL`,
        [candidateId]
      ),
      pool.query(
        `SELECT cr.id, cr.title, c.name AS company_name
         FROM company_roles cr
         JOIN companies c ON c.id = cr.company_id
         WHERE cr.status = 'PUBLISHED' AND c.verification_status = 'APPROVED' AND c.suspended_at IS NULL`
      ),
    ]);

    const proof = new Map();
    for (const row of claimsRes.rows) {
      // Map the confirmed skill name to its library key; unknown skills cannot match a requirement.
      row.skill_key = lookupSkillKey(row.skill_name);
      if (!row.skill_key) continue;
      const status = String(row.verification_status || '').toUpperCase();
      if (status === 'REJECTED') continue;
      const level = status === 'VERIFIED' ? 'verified' : status === 'ASSESSED' ? 'assessed' : 'claimed';
      const prev = proof.get(row.skill_key);
      if (!prev || PROOF_RANK[level] > PROOF_RANK[prev]) proof.set(row.skill_key, level);
    }

    const roleIds = rolesRes.rows.map((r) => r.id);
    const reqRes = roleIds.length
      ? await pool.query(
          `SELECT role_id, skill_key, importance, mapping_status FROM requirements WHERE role_id = ANY($1)`,
          [roleIds]
        )
      : { rows: [] };

    const reqsByRole = new Map();
    for (const r of reqRes.rows) {
      if (!reqsByRole.has(r.role_id)) reqsByRole.set(r.role_id, []);
      reqsByRole.get(r.role_id).push(r);
    }

    const roles = rolesRes.rows.map((r) => ({
      id: r.id,
      title: r.title,
      company_name: r.company_name,
      requirements: reqsByRole.get(r.id) || [],
    }));

    return res.json({ roles: recommendRoles(proof, roles, { limit: 3 }) });
  } catch (err) {
    console.error('Recommended roles error:', err);
    return res.status(500).json({ error: 'Failed to load recommended roles' });
  }
});

router.get('/targets/:id', authenticate, requireCandidate, async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return res.status(404).json({ error: 'Target workspace not found or access denied.' });
    }

    const candRes = await pool.query(
      'SELECT id FROM candidates WHERE email = $1',
      [req.user.email]
    );
    if (candRes.rowCount === 0) {
      return res.status(404).json({ error: 'Candidate profile not found' });
    }
    const candidateId = candRes.rows[0].id;

    const targetRes = await pool.query(
      `SELECT t.id AS target_id, t.status AS target_status, t.targeted_at, t.last_activity_at,
              cr.id AS vacancy_id, cr.title AS vacancy_title, cr.job_description, cr.experience_level,
              cr.employment_type, cr.location, cr.work_mode, cr.salary_range, cr.status AS vacancy_status,
              c.id AS company_id, c.name AS company_name, c.website AS company_website,
              c.industry AS company_industry, c.verification_status AS company_status,
              d.name AS department_name,
              vv.id AS vacancy_version_id, vv.version_number
       FROM targets t
       JOIN company_roles cr ON cr.id = t.vacancy_id
       JOIN companies c ON c.id = t.company_id
       LEFT JOIN departments d ON d.id = cr.department_id
       LEFT JOIN vacancy_versions vv ON vv.id = t.vacancy_version_id
       WHERE t.id = $1 AND t.candidate_id = $2`,
      [id, candidateId]
    );

    if (targetRes.rowCount === 0) {
      return res.status(404).json({ error: 'Target workspace not found or access denied.' });
    }

    const target = targetRes.rows[0];

    // Fetch requirements
    const reqRes = await pool.query(
      `SELECT id, name, description, requirement_type, importance, eval_method, evaluation_methods, weight
       FROM requirements
       WHERE role_id = $1
       ORDER BY created_at ASC`,
      [target.vacancy_id]
    );

    // Fetch coverage snapshot
    const coverage = await recomputeTargetCoverage(pool, id);

    // Compute separate module progress states
    const reqNames = reqRes.rows.map(r => r.name);
    const reqIds = reqRes.rows.map(r => r.id);

    // 1. Learning progress via versioned requirement mapping with fallback
    let totalLearnCount = 0;
    let completedLearnCount = 0;
    if (reqIds.length > 0) {
      const totalLearnRes = await pool.query(
        `SELECT COUNT(DISTINCT lr.id)
         FROM learning_resources lr
         LEFT JOIN learning_resource_requirement_map lrrm ON lrrm.resource_id = lr.id AND lrrm.requirement_id = ANY($1)
         LEFT JOIN requirements r ON LOWER(TRIM(r.name)) = LOWER(TRIM(lr.requirement_name)) AND r.id = ANY($1)
         WHERE (lrrm.requirement_id IS NOT NULL OR r.id IS NOT NULL)
           AND (lr.status IS NULL OR lr.status = 'PUBLISHED')`,
        [reqIds]
      );
      totalLearnCount = parseInt(totalLearnRes.rows[0].count, 10);

      const compLearnRes = await pool.query(
        `SELECT COUNT(DISTINCT tlp.resource_id)
         FROM target_learning_progress tlp
         JOIN learning_resources lr ON lr.id = tlp.resource_id
         LEFT JOIN learning_resource_requirement_map lrrm ON lrrm.resource_id = lr.id AND lrrm.requirement_id = ANY($3)
         LEFT JOIN requirements r ON LOWER(TRIM(r.name)) = LOWER(TRIM(lr.requirement_name)) AND r.id = ANY($3)
         WHERE tlp.target_id = $1 AND tlp.candidate_id = $2 AND tlp.status = 'COMPLETED'
           AND (lrrm.requirement_id IS NOT NULL OR r.id IS NOT NULL)
           AND (lr.status IS NULL OR lr.status = 'PUBLISHED')`,
        [id, candidateId, reqIds]
      );
      completedLearnCount = parseInt(compLearnRes.rows[0].count, 10);
    }
    const learningStatus = totalLearnCount === 0
      ? 'NOT_STARTED'
      : (completedLearnCount === totalLearnCount ? 'COMPLETED' : (completedLearnCount > 0 ? 'IN_PROGRESS' : 'NOT_STARTED'));

    // 2. Practice progress via versioned requirement mapping with fallback
    const practiceAttemptsRes = await pool.query(
      `SELECT COUNT(DISTINCT COALESCE(pa.requirement_id, r.id)) as completed_sets, COUNT(*) as total_attempts
       FROM practice_attempts pa
       LEFT JOIN requirements r ON LOWER(TRIM(r.name)) = LOWER(TRIM(pa.requirement_name)) AND r.id = ANY($3)
       WHERE pa.target_id = $1 AND pa.candidate_id = $2 AND pa.status = 'COMPLETED'
         AND (pa.requirement_id = ANY($3) OR r.id IS NOT NULL)`,
      [id, candidateId, reqIds]
    );
    const completedPracticeSets = parseInt(practiceAttemptsRes.rows[0]?.completed_sets || 0, 10);
    const totalPracticeAttempts = parseInt(practiceAttemptsRes.rows[0]?.total_attempts || 0, 10);
    const practiceStatus = completedPracticeSets === 0
      ? 'NOT_STARTED'
      : (completedPracticeSets >= reqIds.length ? 'COMPLETED' : 'IN_PROGRESS');

    // 3. Official assessment status (Honest states: NOT_REQUIRED, NOT_ASSIGNED, AVAILABLE, IN_PROGRESS, SUBMITTED, PARTIALLY_GRADED, FULLY_GRADED)
    const attemptRes = await pool.query(
      `SELECT id, status, score, objective_score, scenario_score, grading_status, submitted_at, expires_at
       FROM assessment_attempts
       WHERE target_id = $1 AND candidate_id = $2
       ORDER BY created_at DESC LIMIT 1`,
      [id, candidateId]
    );
    let assessmentState = 'AVAILABLE';
    let latestAttempt = null;
    if (reqRes.rows.length === 0) {
      assessmentState = 'NOT_REQUIRED';
    } else if (attemptRes.rowCount > 0) {
      latestAttempt = attemptRes.rows[0];
      if (latestAttempt.status === 'SUBMITTED' || latestAttempt.status === 'GRADED') {
        assessmentState = latestAttempt.grading_status === 'FULLY_GRADED'
          ? 'FULLY_GRADED'
          : (latestAttempt.grading_status === 'PARTIALLY_GRADED' ? 'PARTIALLY_GRADED' : 'SUBMITTED');
      } else if (latestAttempt.status === 'IN_PROGRESS') {
        assessmentState = 'IN_PROGRESS';
      }
    }

    // 4. Evidence submissions
    const evidenceRes = await pool.query(
      `SELECT COUNT(*) as total_evidence,
              COUNT(*) FILTER (WHERE review_status IN ('ACCEPTED', 'APPROVED')) as approved_evidence,
              COUNT(*) FILTER (WHERE review_status IN ('SUBMITTED', 'PENDING_REVIEW', 'UNDER_REVIEW')) as pending_evidence
       FROM evidence
       WHERE target_id = $1 AND candidate_id = $2`,
      [id, candidateId]
    );
    const evidenceCount = parseInt(evidenceRes.rows[0]?.total_evidence || 0, 10);
    const approvedEvidence = parseInt(evidenceRes.rows[0]?.approved_evidence || 0, 10);
    const pendingEvidence = parseInt(evidenceRes.rows[0]?.pending_evidence || 0, 10);

    return res.json({
      target,
      requirements: reqRes.rows,
      coverage,
      modulesStatus: {
        learn: 'LIVE',
        practice: 'LIVE',
        prove: 'LIVE',
        evidence: 'LIVE',
      },
      progress: {
        learning: {
          totalResources: totalLearnCount,
          completedResources: completedLearnCount,
          status: learningStatus,
          summary: `${completedLearnCount} of ${totalLearnCount} resources completed`,
        },
        practice: {
          completedSets: completedPracticeSets,
          totalAttempts: totalPracticeAttempts,
          status: practiceStatus,
          summary: `${completedPracticeSets} practice sets completed`,
        },
        assessment: {
          status: assessmentState,
          attemptId: latestAttempt?.id || null,
          score: latestAttempt?.score || null,
          objectiveScore: latestAttempt?.objective_score || null,
          scenarioScore: latestAttempt?.scenario_score || null,
          gradingStatus: latestAttempt?.grading_status || null,
          submittedAt: latestAttempt?.submitted_at || null,
          summary: latestAttempt?.status === 'SUBMITTED' ? `Submitted — ${latestAttempt.grading_status || 'PENDING_REVIEW'}` : 'Available for target',
        },
        evidence: {
          totalSubmitted: evidenceCount,
          approved: approvedEvidence,
          pending: pendingEvidence,
          summary: `${evidenceCount} items submitted`,
        },
        coverage: {
          supportedCount: coverage?.supportedCount || 0,
          limitedCount: coverage?.limitedCount || 0,
          pendingCount: coverage?.pendingCount || 0,
          gapCount: coverage?.gapCount || 0,
          summary: `${coverage?.supportedCount || 0} Supported · ${coverage?.limitedCount || 0} Limited · ${coverage?.pendingCount || 0} Pending`,
        },
        recruitment: {
          status: target.status,
          label: target.status === 'DECIDED' ? 'Decided' : (target.status === 'UNDER_REVIEW' || target.status === 'INTERVIEW' ? 'Under Recruiter Review' : 'Active Preparation'),
        },
      },
    });
  } catch (err) {
    console.error('Get target workspace error:', err);
    return res.status(500).json({ error: 'Failed to fetch target workspace' });
  }
});

// ============================================================
// LEARN ENGINE: TARGET-LINKED PREPARATION CURRICULUM
// ============================================================
const handlePracticeErr = (res, err, fallback) => {
  if (err.statusCode) return res.status(err.statusCode).json({ error: err.message, ...(err.extras || {}) });
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
};

router.get('/targets/:id/learn', authenticate, requireCandidate, async (req, res) => {
  try { return res.json(await candidatePracticeService.getTargetLearn(req.candidateId, req.params.id)); }
  catch (err) { return handlePracticeErr(res, err, 'Failed to fetch learning curriculum'); }
});

router.post('/targets/:id/learn/progress', authenticate, requireCandidate, async (req, res) => {
  try { return res.json(await candidatePracticeService.updateLearnProgress(req.candidateId, req.params.id, req.body || {})); }
  catch (err) { return handlePracticeErr(res, err, 'Failed to update learning progress'); }
});

router.get('/targets/:id/practice', authenticate, requireCandidate, async (req, res) => {
  try { return res.json(await candidatePracticeService.getTargetPractice(req.candidateId, req.params.id)); }
  catch (err) { return handlePracticeErr(res, err, 'Failed to fetch practice sets'); }
});

router.post('/targets/:id/practice/start', authenticate, requireCandidate, async (req, res) => {
  try { return res.json(await candidatePracticeService.startPracticeAttempt(req.candidateId, req.params.id, req.body || {})); }
  catch (err) { return handlePracticeErr(res, err, 'Failed to start practice session'); }
});

router.post('/targets/:id/practice/submit', authenticate, requireCandidate, async (req, res) => {
  try { return res.json(await candidatePracticeService.submitPracticeAttempt(req.candidateId, req.params.id, req.body || {})); }
  catch (err) { return handlePracticeErr(res, err, 'Failed to submit practice attempt'); }
});

router.get('/targets/:id/practice/attempts/:attemptId', authenticate, requireCandidate, async (req, res) => {
  try { return res.json(await candidatePracticeService.getPracticeAttemptDetail(req.candidateId, req.params.id, req.params.attemptId)); }
  catch (err) { return handlePracticeErr(res, err, 'Failed to fetch practice attempt details'); }
});

// ============================================================
// ASSESSMENT ENGINE: TARGET ASSESSMENT WORKSPACE
// ============================================================

function generateQuestionsForRequirements(requirements) {
  return requirements.map((req) => {
    return {
      id: `q_${req.id}`,
      requirementId: req.id,
      requirementName: req.name,
      importance: req.importance || 'REQUIRED',
      title: `Capability Evaluation: ${req.name}`,
      prompt: `In the context of production-grade engineering for this role, explain how you design and implement solutions satisfying "${req.name}". Address resilience, data integrity, and failure recovery.`,
      mcqQuestion: `Which principle is most critical when verifying and implementing "${req.name}" under high throughput?`,
      options: [
        { key: 'A', text: 'Bypassing strict input schemas to optimize raw throughput latency' },
        { key: 'B', text: 'Decoupled asynchronous processing with idempotent handlers and audit logging' },
        { key: 'C', text: 'In-memory caching without invalidation triggers or database synchronization' },
        { key: 'D', text: 'Relying exclusively on client-side state verification without backend enforcement' },
      ],
      correctOption: 'B',
      maxScore: Math.round(100 / Math.max(requirements.length, 1)),
    };
  });
}

// ============================================================
// OFFICIAL ASSESSMENT FLOW (V24): ELIGIBILITY, SESSIONS, QUESTIONS
// ============================================================

// GET /api/candidate-portal/targets/:id/assessment/eligibility
const handleSessionErr = (res, err, fallback) => {
  if (err.statusCode) return res.status(err.statusCode).json({ error: err.message, ...(err.extras || {}) });
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
};

router.get('/targets/:id/assessment/eligibility', authenticate, requireCandidate, async (req, res) => {
  try { return res.json(await candidateSessionService.getEligibility(req.user.email, req.params.id)); }
  catch (err) { return handleSessionErr(res, err, 'Failed to check assessment eligibility'); }
});

router.get('/targets/:id/assessment/sessions', authenticate, requireCandidate, async (req, res) => {
  try { return res.json(await candidateSessionService.listSessions(req.user.email, req.params.id)); }
  catch (err) { return handleSessionErr(res, err, 'Failed to list assessment sessions'); }
});

router.get('/targets/:id/assessment/session/:sessionId', authenticate, requireCandidate, async (req, res) => {
  try { return res.json(await candidateSessionService.getSession(req.user.email, req.params.id, req.params.sessionId)); }
  catch (err) { return handleSessionErr(res, err, 'Failed to fetch assessment session'); }
});

router.post('/targets/:id/assessment/session/autosave', authenticate, requireCandidate, async (req, res) => {
  try { return res.json(await candidateSessionService.autosaveSession(req.user.email, req.params.id, req.body || {})); }
  catch (err) { return handleSessionErr(res, err, 'Failed to autosave assessment answers'); }
});

router.post('/targets/:id/assessment/session/start', authenticate, requireCandidate, async (req, res) => {
  try {
    const { statusCode, payload } = await candidateSessionService.startSession(req.user.email, req.params.id, req.body || {});
    return res.status(statusCode).json(payload);
  } catch (err) { return handleSessionErr(res, err, 'Failed to start assessment session'); }
});

router.post('/targets/:id/assessment/session/submit', authenticate, requireCandidate, async (req, res) => {
  try { return res.json(await candidateSessionService.submitSession(req.user.email, req.params.id, req.body || {})); }
  catch (err) { return handleSessionErr(res, err, 'Failed to submit assessment session'); }
});

router.get('/targets/:id/assessment', authenticate, requireCandidate, async (req, res) => {
  try {
    const { id } = req.params;
    const candRes = await pool.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.status(404).json({ error: 'Candidate profile not found' });
    const candidateId = candRes.rows[0].id;

    // Eligibility check
    const eligibility = await checkAssessmentEligibility(candidateId, id);
    if (!eligibility.found) {
      return res.status(404).json({ error: eligibility.error });
    }

    // Target
    const targetRes = await pool.query(
      `SELECT t.id, t.status AS target_status, t.targeted_at,
              cr.id AS vacancy_id, cr.title AS vacancy_title,
              c.id AS company_id, c.name AS company_name
       FROM targets t
       JOIN company_roles cr ON cr.id = t.vacancy_id
       JOIN companies c ON c.id = t.company_id
       WHERE t.id = $1 AND t.candidate_id = $2`,
      [id, candidateId]
    );

    if (targetRes.rowCount === 0) {
      return res.status(404).json({ error: 'Target workspace not found or access denied.' });
    }
    const target = targetRes.rows[0];

    // Requirements
    const reqRes = await pool.query(
      `SELECT id, name, description, requirement_type, importance, weight
       FROM requirements
       WHERE role_id = $1
       ORDER BY created_at ASC`,
      [target.vacancy_id]
    );
    const requirements = reqRes.rows;

    // Official sessions
    const sessionsRes = await pool.query(
      `SELECT id, attempt_number, status, score, pass_fail, time_limit_minutes, started_at, expires_at, submitted_at, result_summary
       FROM assessment_sessions
       WHERE target_id = $1 AND candidate_id = $2
       ORDER BY attempt_number DESC, created_at DESC`,
      [id, candidateId]
    );
    const sessions = sessionsRes.rows;
    const latestSession = sessions.length > 0 ? sessions[0] : null;

    // Questions: if active session exists, return sanitized questions from official questions
    let sanitizedQuestions = [];
    if (eligibility.activeSession) {
      const qRes = await pool.query(
        `SELECT id, requirement_id, question_text, question_type, options, marks, display_order
         FROM official_assessment_questions
         WHERE role_id = $1
         ORDER BY display_order ASC`,
        [target.vacancy_id]
      );
      sanitizedQuestions = sanitizeQuestionsForCandidate(qRes.rows);
    }

    // Provide restored autosaved answers for active sessions (refresh/network recovery)
    let restoredAnswers = {};
    if (eligibility.activeSession && eligibility.activeSession.answers) {
      restoredAnswers = safeParseAnswers(eligibility.activeSession.answers);
    }

    // Latest attempt compatibility
    const attemptRes = await pool.query(
      `SELECT id, status, duration_minutes, started_at, expires_at, submitted_at, score, max_score, answers
       FROM assessment_attempts
       WHERE target_id = $1 AND candidate_id = $2
       ORDER BY created_at DESC LIMIT 1`,
      [id, candidateId]
    );
    const attempt = attemptRes.rowCount > 0 ? attemptRes.rows[0] : null;

    return res.json({
      target,
      isConfigured: requirements.length > 0,
      eligibility,
      activeSession: eligibility.activeSession,
      latestSession,
      sessions,
      attempt,
      requirements,
      questions: sanitizedQuestions,
      restoredAnswers,
    });
  } catch (err) {
    console.error('Get target assessment error:', err);
    return res.status(500).json({ error: 'Failed to fetch assessment workspace' });
  }
});

// POST /api/candidate-portal/targets/:id/assessment/start
router.post('/targets/:id/assessment/start', authenticate, requireCandidate, async (req, res) => {
  try {
    const { id } = req.params;
    const candRes = await pool.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.status(404).json({ error: 'Candidate profile not found' });
    const candidateId = candRes.rows[0].id;

    const targetRes = await pool.query(
      `SELECT t.id, t.status, t.vacancy_id, t.company_id, cr.title AS vacancy_title, c.name AS company_name
       FROM targets t
       JOIN company_roles cr ON cr.id = t.vacancy_id
       JOIN companies c ON c.id = t.company_id
       WHERE t.id = $1 AND t.candidate_id = $2`,
      [id, candidateId]
    );
    if (targetRes.rowCount === 0) return res.status(404).json({ error: 'Target not found' });
    const target = targetRes.rows[0];

    // Enforce target assignment eligibility
    if (['WITHDRAWN', 'DECIDED', 'REJECTED'].includes(target.status)) {
      return res.status(403).json({ error: `Cannot start assessment: Target is ${target.status}.` });
    }

    // Check for existing active in-progress attempt
    const activeRes = await pool.query(
      `SELECT id, status, duration_minutes, started_at, expires_at, answers
       FROM assessment_attempts
       WHERE target_id = $1 AND candidate_id = $2 AND status = 'IN_PROGRESS' AND expires_at > NOW()
       LIMIT 1`,
      [id, candidateId]
    );

    if (activeRes.rowCount > 0) {
      return res.json({ attempt: activeRes.rows[0], resumed: true });
    }

    // Fresh 45-minute attempt
    const durationMinutes = 45;
    // Enforce server-side 45-minute interval: NOW() + ($5 || ' minutes')::interval
    const insertRes = await pool.query(
      `INSERT INTO assessment_attempts
        (target_id, candidate_id, role_id, company_id, status, duration_minutes, started_at, expires_at)
       VALUES ($1, $2, $3, $4, 'IN_PROGRESS', $5, NOW(), NOW() + ($5 || ' minutes')::interval)
       RETURNING id, status, duration_minutes, started_at, expires_at, answers`,
      [id, candidateId, target.vacancy_id, target.company_id, durationMinutes]
    );

    return res.status(201).json({ attempt: insertRes.rows[0], resumed: false });
  } catch (err) {
    console.error('Start assessment error:', err);
    return res.status(500).json({ error: 'Failed to start assessment session' });
  }
});

// POST /api/candidate-portal/targets/:id/assessment/save-draft
router.post('/targets/:id/assessment/save-draft', authenticate, requireCandidate, async (req, res) => {
  try {
    const { id } = req.params;
    const { attemptId, answers } = req.body;
    if (!attemptId) return res.status(400).json({ error: 'Attempt ID is required' });

    const candRes = await pool.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.status(404).json({ error: 'Candidate profile not found' });
    const candidateId = candRes.rows[0].id;

    // Server deadline enforcement: cannot extend deadline or save draft if attempt has expired
    const updateRes = await pool.query(
      `UPDATE assessment_attempts
       SET answers = $1, updated_at = NOW()
       WHERE id = $2 AND target_id = $3 AND candidate_id = $4 AND status = 'IN_PROGRESS'
         AND (expires_at IS NULL OR expires_at > NOW())
       RETURNING id`,
      [JSON.stringify(answers || {}), attemptId, id, candidateId]
    );

    if (updateRes.rowCount === 0) {
      return res.status(400).json({ error: 'Cannot save draft. Assessment session has expired or ended.' });
    }

    return res.json({ success: true, savedAt: new Date().toISOString() });
  } catch (err) {
    console.error('Save draft error:', err);
    return res.status(500).json({ error: 'Failed to save draft answers' });
  }
});

// POST /api/candidate-portal/targets/:id/assessment/submit
router.post('/targets/:id/assessment/submit', authenticate, requireCandidate, async (req, res) => {
  try {
    const { id } = req.params;
    const { attemptId, answers } = req.body;
    if (!attemptId) return res.status(400).json({ error: 'Attempt ID is required' });

    const candRes = await pool.query('SELECT id, first_name, last_name, email FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.status(404).json({ error: 'Candidate profile not found' });
    const candidate = candRes.rows[0];

    const targetRes = await pool.query(
      `SELECT t.id, t.vacancy_id, t.company_id, cr.title AS vacancy_title, c.name AS company_name, c.official_email
       FROM targets t
       JOIN company_roles cr ON cr.id = t.vacancy_id
       JOIN companies c ON c.id = t.company_id
       WHERE t.id = $1 AND t.candidate_id = $2`,
      [id, candidate.id]
    );
    if (targetRes.rowCount === 0) return res.status(404).json({ error: 'Target not found' });
    const target = targetRes.rows[0];

    const attemptRes = await pool.query(
      `SELECT id, started_at, expires_at, status, score, grading_status
       FROM assessment_attempts
       WHERE id = $1 AND target_id = $2 AND candidate_id = $3`,
      [attemptId, id, candidate.id]
    );
    if (attemptRes.rowCount === 0) return res.status(404).json({ error: 'Attempt not found' });
    const attempt = attemptRes.rows[0];

    // Idempotent submission: if already submitted, return the existing recorded submission without re-evaluating
    if (attempt.status === 'SUBMITTED' || attempt.status === 'GRADED') {
      return res.json({
        success: true,
        attemptId: attempt.id,
        score: attempt.score,
        status: attempt.status,
        gradingStatus: attempt.grading_status,
        message: 'Assessment already submitted. Returning recorded evaluation.',
      });
    }

    // Server deadline enforcement: reject answers submitted after deadline (+ 60s network grace period)
    if (attempt.expires_at && new Date() > new Date(new Date(attempt.expires_at).getTime() + 60000)) {
      return res.status(400).json({ error: 'Assessment deadline has expired. Submissions are no longer accepted.' });
    }

    const reqRes = await pool.query(
      `SELECT id, name, importance, weight FROM requirements WHERE role_id = $1 ORDER BY created_at ASC`,
      [target.vacancy_id]
    );
    const requirements = reqRes.rows;
    const questions = generateQuestionsForRequirements(requirements);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Row-level lock on attempt row to prevent concurrent submission race conditions
      const lockedRes = await client.query(
        `SELECT id, status, score, grading_status FROM assessment_attempts WHERE id = $1 FOR UPDATE NOWAIT`,
        [attemptId]
      );
      if (lockedRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Attempt not found' });
      }
      if (lockedRes.rows[0].status === 'SUBMITTED' || lockedRes.rows[0].status === 'GRADED') {
        await client.query('COMMIT');
        return res.json({
          success: true,
          attemptId: lockedRes.rows[0].id,
          score: lockedRes.rows[0].score,
          status: lockedRes.rows[0].status,
          gradingStatus: lockedRes.rows[0].grading_status,
          message: 'Assessment already submitted. Returning recorded evaluation.',
        });
      }

      let totalEarnedScore = 0;
      const finalAnswers = answers || {};

      for (const q of questions) {
        const candidateAnswer = finalAnswers[q.id] || {};
        const chosenMcq = candidateAnswer.mcq;
        const textExplanation = candidateAnswer.text || '';

        // Objective scoring only: 50% max score allocated to objective MCQ
        const objectiveMax = q.maxScore * 0.5;
        const scenarioMax = q.maxScore * 0.5;

        let qObjectiveEarned = 0;
        if (chosenMcq && chosenMcq === q.correctOption) {
          qObjectiveEarned = objectiveMax;
        }

        totalEarnedScore += qObjectiveEarned;

        // Predefined rubric definition (independent of candidate submission)
        const rubricDefinition = {
          scenarioMax,
          criteria: [
            { name: 'Technical Accuracy & Problem Formulation', maxPoints: Math.round(scenarioMax * 0.5 * 10) / 10 },
            { name: 'Implementation Feasibility & Architecture', maxPoints: Math.round(scenarioMax * 0.5 * 10) / 10 },
          ],
        };

        const candidateSubmission = {
          textExplanation,
          chosenMcq,
          submittedAt: new Date().toISOString(),
        };

        // Store objective component separately — never modify after submission
        await client.query(
          `INSERT INTO assessment_requirement_scores
             (attempt_id, requirement_id,
              score, max_score,
              objective_score, objective_max_score,
              scenario_score, scenario_max_score,
              required_scenario_evaluation,
              assessment_notes, scoring_source, rubric_criteria, candidate_answers, evaluation_status)
           VALUES ($1, $2, $3, $4, $5, $6, 0, $7, TRUE, $8, 'OBJECTIVE_MCQ', $9, $10, 'PENDING_REVIEW')`,
          [
            attemptId,
            q.requirementId,
            Math.round(qObjectiveEarned * 10) / 10,  // score = objective only at this stage
            q.maxScore,
            Math.round(qObjectiveEarned * 10) / 10,  // objective_score (immutable after submit)
            objectiveMax,                             // objective_max_score
            scenarioMax,                              // scenario_max_score (from rubric)
            `MCQ: ${chosenMcq === q.correctOption ? 'Correct' : 'Incorrect'}; Scenario evaluation pending recruiter review.`,
            JSON.stringify(rubricDefinition),
            JSON.stringify(candidateSubmission),
          ]
        );
      }

      const objectiveTotal = Math.min(100, Math.round(totalEarnedScore));

      // Freeze immutable version snapshot of requirements and criteria
      const versionSnapshot = {
        requirements: requirements.map(r => ({ id: r.id, name: r.name, importance: r.importance, weight: r.weight })),
        capturedAt: new Date().toISOString(),
      };

      await client.query(
        `UPDATE assessment_attempts
         SET status = 'SUBMITTED', submitted_at = NOW(), score = $1, objective_score = $1, scenario_score = 0,
             grading_status = 'PENDING_REVIEW', answers = $2, version_snapshot = $3, updated_at = NOW()
         WHERE id = $4`,
        [objectiveTotal, JSON.stringify(finalAnswers), JSON.stringify(versionSnapshot), attemptId]
      );

      // Recompute Target Coverage in same transaction
      await recomputeTargetCoverage(client, id);

      await client.query('COMMIT');

      // Send confirmation email (async outside transaction)
      sendEmail({
        to: candidate.email,
        toName: `${candidate.first_name} ${candidate.last_name}`,
        subject: `Assessment Completed: ${target.vacancy_title} (${target.company_name})`,
        html: `<p>Hi ${candidate.first_name},</p><p>You have successfully submitted your assessment for <strong>${target.vacancy_title}</strong> at <strong>${target.company_name}</strong>.</p><p>Objective score recorded: <strong>${objectiveTotal} pts</strong>. Written scenarios have been queued for recruiter rubric review.</p>`,
        templateName: 'assessment_submitted',
      }).catch(err => console.warn('Assessment completion email note:', err.message));

      return res.json({
        success: true,
        objectiveScore: objectiveTotal,
        gradingStatus: 'PENDING_REVIEW',
        message: 'Objective portion scored. Scenario responses queued for recruiter rubric evaluation.',
      });
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Submit assessment error:', err);
    return res.status(500).json({ error: 'Failed to submit assessment' });
  }
});

// POST /api/candidate-portal/targets/:id/assessment/attempts/:attemptId/evaluate
// Recruiter rubric evaluation for scenario/free-text responses
router.post('/targets/:id/assessment/attempts/:attemptId/evaluate', authenticate, async (req, res) => {
  const { id, attemptId } = req.params;
  const { evaluations } = req.body; // Array of { requirementId, scenarioScore, feedback }

  if (!Array.isArray(evaluations)) {
    return res.status(400).json({ error: 'Evaluations array is required' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Verify target and attempt belong to recruiter's authorized company
    const attemptRes = await client.query(
      `SELECT aa.id, aa.target_id, aa.company_id, aa.objective_score, aa.status
       FROM assessment_attempts aa
       WHERE aa.id = $1 AND aa.target_id = $2`,
      [attemptId, id]
    );
    if (attemptRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Assessment attempt not found' });
    }
    const attempt = attemptRes.rows[0];

    // Check recruiter authorization (must belong to the exact non-null owning company or be platform admin)
    const isAdmin = ['SUPER_ADMIN', 'GENUAI_ADMIN'].includes((req.user.role || '').toUpperCase());
    if (!isAdmin && (!attempt.company_id || req.companyMembership?.company_id !== attempt.company_id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Unauthorized to evaluate assessments for this company' });
    }

    let totalScenarioEarned = 0;

    for (const ev of evaluations) {
      const parsedScore = Number(ev.scenarioScore);
      if (!Number.isFinite(parsedScore) || parsedScore < 0 || parsedScore > 100) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Each scenarioScore must be a finite number between 0 and 100.' });
      }
      const scoreNum = Math.round(parsedScore * 100) / 100;
      totalScenarioEarned += scoreNum;

      await client.query(
        `UPDATE assessment_requirement_scores
         SET score = COALESCE(objective_score, 0) + $1,
             scenario_score = $1,
             evaluation_status = 'EVALUATED',
             assessment_notes = COALESCE(assessment_notes, '') || ' | ' || $2,
             last_graded_at = NOW()
         WHERE attempt_id = $3 AND requirement_id = $4`,
        [scoreNum, String(ev.feedback || 'Recruiter rubric applied').slice(0, 1000), attemptId, ev.requirementId]
      );
    }

    const finalScore = Math.min(100, Math.round((Number(attempt.objective_score) || 0) + totalScenarioEarned));

    await client.query(
      `UPDATE assessment_attempts
       SET scenario_score = $1, score = $2, grading_status = 'FULLY_GRADED', evaluator_id = $3, evaluated_at = NOW(), updated_at = NOW()
       WHERE id = $4`,
      [totalScenarioEarned, finalScore, req.user.id, attemptId]
    );

    const { logAudit } = require('../services/auditService');
    await logAudit(client, {
      companyId: attempt.company_id,
      user: req.user,
      actorRole: req.companyMembership?.member_role || req.user.role,
      action: 'ASSESSMENT_SCENARIO_EVALUATED',
      entityType: 'AssessmentAttempt',
      entityId: attemptId,
      newStatus: 'FULLY_GRADED',
      details: { targetId: id, totalScenarioEarned, finalScore, evaluationCount: evaluations.length },
      ipAddress: req.ip || null,
    });

    // Recompute target coverage with fully evaluated results
    await recomputeTargetCoverage(client, id);

    await client.query('COMMIT');

    return res.json({
      success: true,
      finalScore,
      gradingStatus: 'FULLY_GRADED',
      message: 'Scenario evaluation saved and requirement coverage updated.',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Evaluate assessment error:', err);
    return res.status(500).json({ error: 'Failed to evaluate assessment scenarios' });
  } finally {
    client.release();
  }
});

// POST /api/candidate-portal/targets
// Create a new target for a published vacancy
router.post('/targets', authenticate, requireCandidate, mutationLimiter, async (req, res) => {
  const { vacancyId } = req.body;
  if (!vacancyId) {
    return res.status(400).json({ error: 'Vacancy ID (vacancyId) is required' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Verify vacancy exists, is PUBLISHED, and belongs to an APPROVED non-suspended company
    const vacancyRes = await client.query(
      `SELECT cr.id, cr.company_id, cr.title, cr.status AS vacancy_status, cr.approved_role_blueprint_id, cr.role_master_id,
              c.name AS company_name, c.verification_status AS company_status, c.suspended_at
       FROM company_roles cr
       JOIN companies c ON c.id = cr.company_id
       WHERE cr.id = $1`,
      [vacancyId]
    );

    if (vacancyRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Vacancy not found' });
    }

    const vacancy = vacancyRes.rows[0];

    if (vacancy.vacancy_status !== 'PUBLISHED') {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Cannot target vacancy: Vacancy status is ${vacancy.vacancy_status}. Only PUBLISHED vacancies can be targeted.`,
      });
    }

    if (vacancy.company_status !== 'APPROVED' || vacancy.suspended_at) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Cannot target vacancy: Hiring company is not an active verified entity.',
      });
    }

    // Rule 8: Do not allow candidate Target creation if the vacancy has no approved checklist/blueprint
    let hasApprovedBlueprint = Boolean(vacancy.approved_role_blueprint_id);
    if (!hasApprovedBlueprint) {
      const checklistCheck = await client.query(
        `SELECT id FROM vacancy_skill_checklists
         WHERE vacancy_id = $1 AND status IN ('approved', 'locked')
         ORDER BY version DESC LIMIT 1`,
        [vacancyId]
      );
      if (checklistCheck.rowCount > 0) {
        hasApprovedBlueprint = true;
      }
    }
    if (!hasApprovedBlueprint) {
      const bpCheck = await client.query(
        `SELECT id FROM ai_role_blueprint_suggestions 
         WHERE (vacancy_id = $1 OR (role_master_id IS NOT NULL AND role_master_id = $2))
           AND status = 'APPROVED'
         ORDER BY updated_at DESC LIMIT 1`,
        [vacancyId, vacancy.role_master_id || null]
      );
      if (bpCheck.rowCount > 0) {
        hasApprovedBlueprint = true;
        await client.query('UPDATE company_roles SET approved_role_blueprint_id = $1 WHERE id = $2', [bpCheck.rows[0].id, vacancyId]);
      }
    }

    // Fallback for legacy published vacancies that have verified requirements
    if (!hasApprovedBlueprint) {
      const reqCountRes = await client.query('SELECT COUNT(*) FROM requirements WHERE role_id = $1', [vacancyId]);
      if (Number(reqCountRes.rows[0].count) > 0) {
        const autoBp = await client.query(
          `INSERT INTO ai_role_blueprint_suggestions
             (company_id, vacancy_id, role_title, suggested_skills, status, prompt_version, ai_model)
           VALUES ($1, $2, $3, '[]'::jsonb, 'APPROVED', 'v2.1', 'genuai-legacy-compat')
           RETURNING id`,
          [vacancy.company_id, vacancyId, vacancy.title]
        );
        await client.query('UPDATE company_roles SET approved_role_blueprint_id = $1 WHERE id = $2', [autoBp.rows[0].id, vacancyId]);
        hasApprovedBlueprint = true;
      }
    }

    if (!hasApprovedBlueprint) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Cannot target vacancy: Vacancy does not have an approved role skill blueprint.',
      });
    }

    // 2. Resolve active vacancy_version
    let versionRes = await client.query(
      `SELECT id, version_number FROM vacancy_versions
       WHERE role_id = $1 AND (status = 'Published' OR status = 'Approved')
       ORDER BY version_number DESC LIMIT 1`,
      [vacancyId]
    );

    let vacancyVersionId = null;
    if (versionRes.rowCount > 0) {
      vacancyVersionId = versionRes.rows[0].id;
    } else {
      const newVer = await client.query(
        `INSERT INTO vacancy_versions (role_id, company_id, version_number, status, change_summary, published_at)
         VALUES ($1, $2, 1, 'Published', 'Initial Published Version', NOW())
         RETURNING id`,
        [vacancyId, vacancy.company_id]
      );
      vacancyVersionId = newVer.rows[0].id;
    }

    // 3. Ensure candidate record exists
    let candRes = await client.query(
      'SELECT id FROM candidates WHERE email = $1',
      [req.user.email]
    );
    let candidateId;
    if (candRes.rowCount === 0) {
      const newCand = await client.query(
        `INSERT INTO candidates (first_name, last_name, email, phone, location)
         VALUES ($1, $2, $3, '—', 'Global')
         RETURNING id`,
        [req.user.first_name, req.user.last_name, req.user.email]
      );
      candidateId = newCand.rows[0].id;
    } else {
      candidateId = candRes.rows[0].id;
    }

    // 3b. Plan quota: free = 1 active target; paid = 3 targets per 90 days
    const planRes = await client.query(
      `SELECT COALESCE(plan_tier, 'free') AS plan FROM candidates WHERE id = $1`,
      [candidateId]
    );
    const activeRes = await client.query(
      `SELECT COUNT(*)::int AS n FROM targets WHERE candidate_id = $1 AND status NOT IN ('WITHDRAWN', 'CLOSED')`,
      [candidateId]
    );
    const recentRes = await client.query(
      `SELECT COUNT(*)::int AS n FROM targets WHERE candidate_id = $1 AND created_at > NOW() - INTERVAL '90 days'`,
      [candidateId]
    );
    const quota = evaluateTargetQuota({
      plan: planRes.rows[0]?.plan,
      activeTargets: activeRes.rows[0].n,
      createdInWindow: recentRes.rows[0].n,
    });
    if (!quota.allowed) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: quota.message, code: quota.code, plan: quota.plan });
    }

    // 4. Block duplicate active target
    const existing = await client.query(
      `SELECT id, status FROM targets WHERE candidate_id = $1 AND vacancy_id = $2 AND status NOT IN ('WITHDRAWN', 'CLOSED')`,
      [candidateId, vacancyId]
    );
    if (existing.rowCount > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'Duplicate target: You already have an active target for this vacancy.',
        targetId: existing.rows[0].id,
      });
    }

    // 5. Insert target record linking candidate, company, vacancy, vacancy version, and role
    const targetInsert = await client.query(
      `INSERT INTO targets (candidate_id, company_id, vacancy_id, role_id, vacancy_version_id, status, targeted_at, last_activity_at)
       VALUES ($1, $2, $3, $3, $4, 'TARGETED', NOW(), NOW())
       RETURNING id, candidate_id, company_id, vacancy_id, role_id, vacancy_version_id, status, targeted_at, created_at`,
      [candidateId, vacancy.company_id, vacancyId, vacancyVersionId]
    );
    const target = targetInsert.rows[0];

    // Ensure candidate interest is recorded
    await client.query(
      `INSERT INTO candidate_interest (candidate_id, company_id, vacancy_id, role_id, vacancy_version_id, interest_status, created_at, updated_at)
       VALUES ($1, $2, $3, $3, $4, 'EXPRESSED', NOW(), NOW())
       ON CONFLICT DO NOTHING`,
      [candidateId, vacancy.company_id, vacancyId, vacancyVersionId]
    ).catch(() => { });

    // 6. Record TARGET_CREATED audit log
    await client.query(
      `INSERT INTO audit_logs (company_id, actor_user_id, actor_role, action, entity_type, entity_id, new_status, reason, metadata)
       VALUES ($1, $2, 'CANDIDATE', 'TARGET_CREATED', 'Target', $3, 'TARGETED', 'Candidate created role target', $4)`,
      [
        vacancy.company_id,
        req.user.id,
        target.id,
        JSON.stringify({ vacancyId, vacancyVersionId, candidateEmail: req.user.email }),
      ]
    );

    // 7. Insert Notification for candidate
    await client.query(
      `INSERT INTO candidate_notifications (candidate_id, title, message, type, link)
       VALUES ($1, $2, $3, 'SUCCESS', $4)`,
      [
        candidateId,
        `Target Created: ${vacancy.title}`,
        `You have targeted ${vacancy.title} at ${vacancy.company_name}. You can now prepare and submit evidence against role requirements.`,
        `/candidate/targets/${target.id}`,
      ]
    );

    // 7b. R5: Capture immutable application snapshot at apply time (inside same transaction)
    const snapshot = await createSnapshotForTarget(client, target.id, {
      candidateId,
      vacancyId,
      appliedAt: target.targeted_at,
    });
    target.snapshot_id = snapshot?.id || null;
    target.snapshotId = snapshot?.id || null;

    await client.query('COMMIT');

    await trackEvent('candidate_applied', {
      userId: req.user.id,
      companyId: vacancy.company_id,
      vacancyId,
      targetId: target.id,
    });

    try {
      await recomputeTargetCoverage(pool, target.id);
      await computeTargetSkillProof(pool, target.id);
    } catch (_) { }

    // Dispatch async notification to company hiring team
    try {
      const companyUserRes = await pool.query(
        `SELECT u.email, u.first_name, u.last_name
         FROM company_members cm
         JOIN users u ON u.id = cm.user_id
         WHERE cm.company_id = $1 AND u.is_active = TRUE
         LIMIT 1`,
        [vacancy.company_id]
      );
      if (companyUserRes.rowCount > 0) {
        const compUser = companyUserRes.rows[0];
        const { sendNewCandidateInterestNotification } = require('../services/email');
        const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
        sendNewCandidateInterestNotification({
          to: compUser.email,
          companyUserName: `${compUser.first_name || ''} ${compUser.last_name || ''}`.trim() || 'Hiring Team',
          candidateName: `${req.user.first_name || ''} ${req.user.last_name || ''}`.trim() || 'Candidate',
          vacancyTitle: vacancy.title,
          actionUrl: `${frontendUrl}/company/vacancies/${vacancyId}/readiness`,
        }).catch(err => console.warn('New candidate interest email note:', err.message));
      }
      if (vacancy.company_id) {
        const { createCompanyNotification } = require('../services/notificationService');
        const realtime = require('../services/realtimeService');
        realtime.emitToCompany(vacancy.company_id, 'candidate:target_created', {
          vacancyId,
          targetId: target?.id,
          candidateId: req.candidateId,
        });
        await createCompanyNotification(pool, {
          companyId: vacancy.company_id,
          type: 'candidate_applied',
          title: 'New candidate interest',
          message: `${`${req.user.first_name || ''} ${req.user.last_name || ''}`.trim() || 'A candidate'} targeted "${vacancy.title}".`,
          entityType: 'vacancy',
          entityId: vacancyId,
        }).catch(() => {});
      }
    } catch (_) {}

    return res.status(201).json({
      message: 'Target created successfully',
      target,
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { }
    console.error('Target creation error:', err);
    return res.status(500).json({ error: 'Failed to create role target' });
  } finally {
    client.release();
  }
});

// POST /api/candidate-portal/targets/:id/withdraw
// Candidate withdraws own active target before final decision
router.post('/targets/:id/withdraw', authenticate, requireCandidate, async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body || {};

  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return res.status(404).json({ error: 'Target not found or access denied.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const targetRes = await client.query(
      `SELECT t.id, t.candidate_id, t.company_id, t.vacancy_id, t.status, cr.title AS vacancy_title, c.name AS company_name
       FROM targets t
       JOIN candidates c_cand ON c_cand.id = t.candidate_id
       JOIN company_roles cr ON cr.id = t.vacancy_id
       JOIN companies c ON c.id = t.company_id
       WHERE t.id = $1 AND c_cand.email = $2`,
      [id, req.user.email]
    );

    if (targetRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Target not found or access denied.' });
    }

    const target = targetRes.rows[0];

    if (['DECIDED', 'CLOSED'].includes(target.status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Cannot withdraw target: Target has already reached final status (${target.status}).`,
      });
    }

    if (target.status === 'WITHDRAWN') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Target is already withdrawn.' });
    }

    // Update target status to WITHDRAWN
    await client.query(
      `UPDATE targets
       SET status = 'WITHDRAWN',
           last_activity_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [id]
    );

    // Audit log
    await client.query(
      `INSERT INTO audit_logs (company_id, actor_user_id, actor_role, action, entity_type, entity_id, new_status, reason, metadata)
       VALUES ($1, $2, 'CANDIDATE', 'TARGET_WITHDRAWN', 'Target', $3, 'WITHDRAWN', $4, $5)`,
      [
        target.company_id,
        req.user.id,
        id,
        reason ? `Candidate withdrew target: ${reason}` : 'Candidate withdrew active target',
        JSON.stringify({ previousStatus: target.status, candidateEmail: req.user.email }),
      ]
    );

    // Keep the vacancy interest in step: withdrawing the target withdraws the interest too.
    await client.query(
      `UPDATE candidate_interest SET interest_status = 'WITHDRAWN', updated_at = NOW()
       WHERE candidate_id = $1 AND vacancy_id = $2 AND interest_status = 'EXPRESSED'`,
      [target.candidate_id, target.vacancy_id]
    );

    await client.query('COMMIT');

    return res.json({
      message: 'Target withdrawn successfully',
      target: { ...target, status: 'WITHDRAWN' },
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { }
    console.error('Target withdrawal error:', err);
    return res.status(500).json({ error: 'Failed to withdraw target' });
  } finally {
    client.release();
  }
});

// ============================================================
// TARGET-SPECIFIC EVIDENCE ENDPOINTS
// ============================================================

// GET /api/candidate-portal/targets/:targetId/evidence
// List all evidence submitted for this target
router.get('/targets/:targetId/evidence', authenticate, requireCandidate, async (req, res) => {
  try {
    const { targetId } = req.params;
    if (!targetId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) {
      return res.status(404).json({ error: 'Target not found' });
    }

    const targetRes = await pool.query(
      `SELECT t.id, t.candidate_id FROM targets t
       JOIN candidates c ON c.id = t.candidate_id
       WHERE t.id = $1 AND c.email = $2`,
      [targetId, req.user.email]
    );
    if (targetRes.rowCount === 0) {
      return res.status(404).json({ error: 'Target not found or access denied' });
    }

    const evidenceRes = await pool.query(
      `SELECT e.id, e.requirement_id, e.evidence_type, e.proof_dimension, e.visibility,
              e.verification_method, e.title, e.description,
              e.external_url, e.file_url, e.file_hash, e.review_status,
              e.reviewer_note, e.integrity_signals, e.submitted_at, e.reviewed_at, e.created_at, e.updated_at,
              r.name AS requirement_name, r.importance, r.requirement_type
       FROM evidence e
       JOIN requirements r ON r.id = e.requirement_id
       WHERE e.target_id = $1 AND e.review_status != 'WITHDRAWN'
       ORDER BY e.created_at DESC`,
      [targetId]
    );

    return res.json({ evidence: evidenceRes.rows });
  } catch (err) {
    console.error('Get target evidence error:', err);
    return res.status(500).json({ error: 'Failed to fetch target evidence' });
  }
});

// POST /api/candidate-portal/targets/:targetId/evidence
// Submit or save draft evidence for a specific requirement on this target
router.post('/targets/:targetId/evidence', authenticate, requireCandidate, mutationLimiter, async (req, res) => {
  const {
    EVIDENCE_TYPES,
    inferProofDimension,
    evaluateEvidenceSignals,
    buildEvidenceDuplicateKey,
  } = require('../config/skillVerification');

  const { targetId } = req.params;
  const requirementId = req.body.requirementId || req.body.requirement_id;
  const evidenceType = String(req.body.evidenceType || req.body.evidence_type || 'PROJECT').toUpperCase();
  const visibility = String(req.body.visibility || 'SHARED').toUpperCase();
  const title = req.body.title;
  const description = req.body.description;
  const externalUrl = req.body.externalUrl || req.body.url;
  const fileUrl = req.body.fileUrl || req.body.file_url;
  const fileHash = req.body.fileHash || req.body.file_hash;
  const action = req.body.action || 'SUBMIT';

  if (!targetId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) {
    return res.status(404).json({ error: 'Target not found' });
  }
  if (!requirementId) {
    return res.status(400).json({ error: 'Requirement ID is required' });
  }
  if (!title || !title.trim()) {
    return res.status(400).json({ error: 'Evidence title is required' });
  }
  if (!EVIDENCE_TYPES.includes(evidenceType)) {
    return res.status(400).json({ error: `Unsupported evidenceType. Allowed: ${EVIDENCE_TYPES.join(', ')}` });
  }
  if (!['PRIVATE', 'SHARED'].includes(visibility)) {
    return res.status(400).json({ error: 'visibility must be PRIVATE or SHARED' });
  }
  if (externalUrl) {
    const extCheck = validateEvidenceUrl(externalUrl);
    if (!extCheck.valid) {
      return res.status(400).json({ error: extCheck.reason || 'Evidence URL must use https and a public host.' });
    }
  }
  if (fileUrl) {
    const fileCheck = validateEvidenceUrl(fileUrl);
    if (!fileCheck.valid) {
      return res.status(400).json({ error: fileCheck.reason || 'Evidence file URL must use https and a public host.' });
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const targetRes = await client.query(
      `SELECT t.id, t.candidate_id, t.company_id, t.vacancy_id, t.vacancy_version_id
       FROM targets t
       JOIN candidates c ON c.id = t.candidate_id
       WHERE t.id = $1 AND c.email = $2`,
      [targetId, req.user.email]
    );
    if (targetRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Target not found or access denied' });
    }
    const target = targetRes.rows[0];

    const reqRes = await client.query(
      'SELECT id, name, skill_key FROM requirements WHERE id = $1 AND role_id = $2',
      [requirementId, target.vacancy_id]
    );
    if (reqRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Invalid requirement: The specified requirement does not belong to this target vacancy.',
      });
    }

    // Prevent duplicate active submissions for the same target requirement
    const fp = buildEvidenceDuplicateKey({
      requirementId,
      skillKey: reqRes.rows[0].skill_key,
      title,
      externalUrl,
      fileHash,
    });
    const dupRes = await client.query(
      `SELECT id, title, review_status FROM evidence
       WHERE target_id = $1 AND requirement_id = $2
         AND review_status NOT IN ('WITHDRAWN', 'REJECTED')
         AND (
           LOWER(TRIM(title)) = $3
           OR ($4 != '' AND LOWER(TRIM(COALESCE(external_url, ''))) = $4)
           OR ($5 != '' AND LOWER(TRIM(COALESCE(file_hash, ''))) = $5)
         )
       LIMIT 1`,
      [targetId, requirementId, fp.normTitle, fp.normUrl, fp.normHash]
    );
    if (dupRes.rowCount > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `Duplicate evidence detected: "${dupRes.rows[0].title}" is already submitted (${dupRes.rows[0].review_status}).`,
        code: 'DUPLICATE_EVIDENCE',
      });
    }

    const reviewStatus = action === 'DRAFT' ? 'DRAFT' : 'SUBMITTED';
    const submittedAt = action === 'DRAFT' ? null : new Date().toISOString();
    const proofDimension = inferProofDimension(evidenceType);
    const linkCheck = externalUrl
      ? await inspectEvidenceLink({ url: externalUrl.trim(), evidenceType }, { probeGitHub: false }).catch(() => ({ signals: [] }))
      : { signals: [] };
    const warnings = Array.isArray(linkCheck?.signals)
      ? linkCheck.signals.filter((s) => s && (s.severity === 'warning' || s.severity === 'review')).map((s) => s.message || s.code)
      : [];
    const baseSignals = evaluateEvidenceSignals({
      evidenceType,
      title,
      description,
      externalUrl,
      fileUrl,
    });
    const linkSignals = Array.isArray(linkCheck?.signals) ? linkCheck.signals : [];
    const signals = [...(Array.isArray(baseSignals) ? baseSignals : []), ...linkSignals];

    const insertRes = await client.query(
      `INSERT INTO evidence
         (target_id, candidate_id, company_id, vacancy_id, vacancy_version_id,
          requirement_id, skill_key, evidence_type, proof_dimension, visibility,
          title, description, external_url, file_url, file_hash,
          integrity_signals, review_status, submitted_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, $17, $18, NOW(), NOW())
       RETURNING id, target_id, requirement_id, evidence_type, proof_dimension, visibility, title, integrity_signals, review_status, submitted_at, created_at`,
      [
        targetId,
        target.candidate_id,
        target.company_id,
        target.vacancy_id,
        target.vacancy_version_id,
        requirementId,
        reqRes.rows[0].skill_key || null,
        evidenceType,
        proofDimension,
        visibility,
        title.trim(),
        description ? description.trim() : null,
        externalUrl ? externalUrl.trim() : null,
        fileUrl ? fileUrl.trim() : null,
        fileHash ? fileHash.trim() : null,
        JSON.stringify(signals),
        reviewStatus,
        submittedAt,
      ]
    );
    const evidenceItem = insertRes.rows[0];
    const v1ProofStatus = toV1ProofStatus(
      { verification_status: 'CLAIMED' },
      [{ review_status: reviewStatus, evidence_type: evidenceType }],
      null
    );

    // Update target last activity
    await client.query(
      `UPDATE targets SET last_activity_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [targetId]
    );

    const auditAction = action === 'DRAFT' ? 'EVIDENCE_DRAFT_SAVED' : 'EVIDENCE_SUBMITTED';
    await client.query(
      `INSERT INTO audit_logs (company_id, actor_user_id, actor_role, action, entity_type, entity_id, new_status, reason, metadata)
       VALUES ($1, $2, 'CANDIDATE', $3, 'Evidence', $4, $5, $6, $7)`,
      [
        target.company_id,
        req.user.id,
        auditAction,
        evidenceItem.id,
        reviewStatus,
        `Candidate ${action === 'DRAFT' ? 'saved draft' : 'submitted'} evidence for requirement ${reqRes.rows[0].name}`,
        JSON.stringify({ targetId, requirementId, evidenceType, proofDimension, visibility, title, v1ProofStatus, warningCount: warnings.length }),
      ]
    );

    await client.query('COMMIT');

    const [coverage] = await Promise.all([
      recomputeTargetCoverage(pool, targetId),
      computeTargetSkillProof(pool, targetId).catch(() => null),
    ]);

    return res.status(201).json({
      message: action === 'DRAFT' ? 'Evidence draft saved' : 'Evidence submitted successfully for review',
      evidence: evidenceItem,
      v1ProofStatus,
      warnings,
      linkCheck,
      coverage,
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { }
    console.error('Evidence submission error:', err);
    return res.status(500).json({ error: 'Failed to submit evidence' });
  } finally {
    client.release();
  }
});

// POST /api/candidate-portal/targets/:targetId/evidence/:evidenceId/withdraw
// Candidate withdraws own evidence item if not yet reviewed/locked
router.post('/targets/:targetId/evidence/:evidenceId/withdraw', authenticate, requireCandidate, async (req, res) => {
  const { targetId, evidenceId } = req.params;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const evRes = await client.query(
      `SELECT e.id, e.target_id, e.company_id, e.review_status, e.title
       FROM evidence e
       JOIN targets t ON t.id = e.target_id
       JOIN candidates c ON c.id = t.candidate_id
       WHERE e.id = $1 AND e.target_id = $2 AND c.email = $3`,
      [evidenceId, targetId, req.user.email]
    );
    if (evRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Evidence record not found or access denied' });
    }
    const ev = evRes.rows[0];

    if (['ACCEPTED', 'REJECTED'].includes(ev.review_status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Cannot withdraw evidence that has already reached final decision: ${ev.review_status}`,
      });
    }

    await client.query(
      "UPDATE evidence SET review_status = 'WITHDRAWN', updated_at = NOW() WHERE id = $1",
      [evidenceId]
    );

    await client.query(
      `INSERT INTO audit_logs (company_id, actor_user_id, actor_role, action, entity_type, entity_id, new_status, reason, metadata)
       VALUES ($1, $2, 'CANDIDATE', 'EVIDENCE_WITHDRAWN', 'Evidence', $3, 'WITHDRAWN', 'Candidate withdrew submitted evidence', $4)`,
      [
        ev.company_id,
        req.user.id,
        evidenceId,
        JSON.stringify({ targetId, title: ev.title }),
      ]
    );

    await client.query('COMMIT');

    const coverage = await recomputeTargetCoverage(pool, targetId);

    return res.json({
      message: 'Evidence item withdrawn',
      coverage,
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { }
    console.error('Evidence withdrawal error:', err);
    return res.status(500).json({ error: 'Failed to withdraw evidence' });
  } finally {
    client.release();
  }
});

// GET /api/candidate-portal/targets/:targetId/coverage
// Get requirement coverage for target
router.get('/targets/:targetId/coverage', authenticate, requireCandidate, async (req, res) => {
  try {
    const { targetId } = req.params;
    if (!targetId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) {
      return res.status(404).json({ error: 'Target not found' });
    }

    const targetRes = await pool.query(
      `SELECT t.id FROM targets t
       JOIN candidates c ON c.id = t.candidate_id
       WHERE t.id = $1 AND c.email = $2`,
      [targetId, req.user.email]
    );
    if (targetRes.rowCount === 0) {
      return res.status(404).json({ error: 'Target not found or access denied' });
    }

    const coverage = await recomputeTargetCoverage(pool, targetId);
    return res.json({ coverage });
  } catch (err) {
    console.error('Get target coverage error:', err);
    return res.status(500).json({ error: 'Failed to fetch requirement coverage' });
  }
});

// GET /api/candidate-portal/targets/:targetId/interview
// Candidate interview workspace view (omits recruiter private notes & internal scoring)
router.get('/targets/:targetId/interview', authenticate, requireCandidate, async (req, res) => {
  try {
    const { targetId } = req.params;
    const candRes = await pool.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.status(404).json({ error: 'Candidate profile not found' });

    const targetRes = await pool.query(
      `SELECT t.id, t.status, cr.title AS vacancy_title, c.name AS company_name
       FROM targets t
       JOIN company_roles cr ON cr.id = t.vacancy_id
       JOIN companies c ON c.id = t.company_id
       WHERE t.id = $1 AND t.candidate_id = $2`,
      [targetId, candRes.rows[0].id]
    );
    if (targetRes.rowCount === 0) return res.status(404).json({ error: 'Target not found' });

    let interviews = [];
    try {
      const intRes = await pool.query(
        `SELECT i.id, i.scheduled_at, i.duration_mins AS duration_minutes, i.interview_type, i.status,
                i.video_link AS meeting_link, i.location, i.notes AS instructions, i.created_at
         FROM interviews i
         JOIN applications a ON a.id = i.application_id
         JOIN targets t ON t.candidate_id = a.candidate_id AND t.vacancy_id = a.role_id
         WHERE t.id = $1 AND a.candidate_id = $2
         ORDER BY i.scheduled_at ASC`,
        [targetId, candRes.rows[0].id]
      );
      interviews = intRes.rows;
    } catch (_) { }

    return res.json({
      target: targetRes.rows[0],
      interviews,
      hasScheduledInterview: interviews.length > 0,
      accommodationNotice: 'If you require accessibility accommodations or time adjustments for an upcoming interview, please submit an accommodation request.',
    });
  } catch (err) {
    console.error('Candidate interview error:', err);
    return res.status(500).json({ error: 'Failed to fetch interview details' });
  }
});

// GET /api/candidate-portal/targets/:targetId/assessment
// Candidate assessment workspace view
router.get('/targets/:targetId/assessment', authenticate, requireCandidate, async (req, res) => {
  try {
    const { targetId } = req.params;
    const candRes = await pool.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.status(404).json({ error: 'Candidate profile not found' });

    const targetRes = await pool.query(
      `SELECT t.id, t.status, t.vacancy_id, cr.title AS vacancy_title, c.name AS company_name
       FROM targets t
       JOIN company_roles cr ON cr.id = t.vacancy_id
       JOIN companies c ON c.id = t.company_id
       WHERE t.id = $1 AND t.candidate_id = $2`,
      [targetId, candRes.rows[0].id]
    );
    if (targetRes.rowCount === 0) return res.status(404).json({ error: 'Target not found' });

    const target = targetRes.rows[0];

    // Check if company configured assessment
    let assessments = [];
    try {
      const assRes = await pool.query(
        `SELECT id, title, description, duration_minutes, passing_score, total_points, status
         FROM assessments
         WHERE role_id = $1 AND status = 'ACTIVE'`,
        [target.vacancy_id]
      );
      assessments = assRes.rows;
    } catch (_) { }

    return res.json({
      target,
      isConfigured: assessments.length > 0,
      assessments,
      integrityNotice: 'Assessments are evaluated with human oversight. Integrity signals require human review and never trigger automatic rejection.',
      accessibilityNotice: 'Time extensions and screen reader support are available on request via the Accommodations channel.',
    });
  } catch (err) {
    console.error('Candidate assessment error:', err);
    return res.status(500).json({ error: 'Failed to fetch assessment details' });
  }
});

// ============================================================
// CANDIDATE ACTIVITY, NOTIFICATIONS & ACCOMMODATIONS
// ============================================================

// GET /api/candidate-portal/activity
// Paginated candidate-visible activity trail
router.get('/activity', authenticate, requireCandidate, async (req, res) => {
  try {
    const candRes = await pool.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.json({ activity: [] });
    const candidateId = candRes.rows[0].id;

    const activityRes = await pool.query(
      `SELECT a.id, a.action, a.entity_type, a.entity_id, a.new_status, a.reason, a.created_at,
              c.name AS company_name
       FROM audit_logs a
       LEFT JOIN companies c ON c.id = a.company_id
       WHERE (a.actor_user_id = $1 OR a.entity_id IN (
         SELECT id::text FROM targets WHERE candidate_id = $2
         UNION
         SELECT id::text FROM evidence WHERE candidate_id = $2
       ))
       AND a.action IN (
         'TARGET_CREATED', 'TARGET_WITHDRAWN', 'EVIDENCE_SUBMITTED', 'EVIDENCE_DRAFT_SAVED',
         'EVIDENCE_WITHDRAWN', 'EVIDENCE_ACCEPTED', 'EVIDENCE_LIMITED', 'EVIDENCE_MORE_INFORMATION_REQUESTED',
         'EVIDENCE_REJECTED', 'PROFILE_UPDATED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_RESCHEDULED', 'ACCOMMODATION_REQUESTED'
       )
       ORDER BY a.created_at DESC
       LIMIT 50`,
      [req.user.id, candidateId]
    );

    return res.json({ activity: activityRes.rows });
  } catch (err) {
    console.error('Candidate activity error:', err);
    return res.status(500).json({ error: 'Failed to fetch activity log' });
  }
});

// GET /api/candidate-portal/notifications
// Candidate in-app notifications
router.get('/notifications', authenticate, requireCandidate, async (req, res) => {
  try {
    const candRes = await pool.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.json({ notifications: [] });
    const candidateId = candRes.rows[0].id;

    const notifRes = await pool.query(
      `SELECT id, title, message, type, link, is_read, created_at
       FROM candidate_notifications
       WHERE candidate_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [candidateId]
    );

    return res.json({ notifications: notifRes.rows });
  } catch (err) {
    console.error('Candidate notifications error:', err);
    return res.status(500).json({ error: 'Failed to fetch notifications' });
  }
});

// PATCH /api/candidate-portal/notifications/:id/read
router.patch('/notifications/:id/read', authenticate, requireCandidate, async (req, res) => {
  try {
    const { id } = req.params;
    const candRes = await pool.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.status(404).json({ error: 'Candidate profile not found' });

    await pool.query(
      'UPDATE candidate_notifications SET is_read = TRUE WHERE id = $1 AND candidate_id = $2',
      [id, candRes.rows[0].id]
    );
    return res.json({ message: 'Notification marked as read' });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update notification' });
  }
});

// POST /api/candidate-portal/notifications/mark-all-read
router.post('/notifications/mark-all-read', authenticate, requireCandidate, async (req, res) => {
  try {
    const candRes = await pool.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.status(404).json({ error: 'Candidate profile not found' });

    await pool.query(
      'UPDATE candidate_notifications SET is_read = TRUE WHERE candidate_id = $1',
      [candRes.rows[0].id]
    );
    return res.json({ message: 'All notifications marked as read' });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update notifications' });
  }
});

// GET /api/candidate-portal/accommodations
router.get('/accommodations', authenticate, requireCandidate, async (req, res) => {
  try {
    const candRes = await pool.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.json({ accommodations: [] });
    const candidateId = candRes.rows[0].id;

    const accommRes = await pool.query(
      `SELECT a.id, a.target_id, a.request_type, a.description, a.status, a.created_at,
              cr.title AS vacancy_title, c.name AS company_name
       FROM accommodation_requests a
       LEFT JOIN targets t ON t.id = a.target_id
       LEFT JOIN company_roles cr ON cr.id = t.vacancy_id
       LEFT JOIN companies c ON c.id = t.company_id
       WHERE a.candidate_id = $1
       ORDER BY a.created_at DESC`,
      [candidateId]
    );

    return res.json({ accommodations: accommRes.rows });
  } catch (err) {
    console.error('Get accommodations error:', err);
    return res.status(500).json({ error: 'Failed to fetch accommodation requests' });
  }
});

// POST /api/candidate-portal/accommodations
router.post('/accommodations', authenticate, requireCandidate, async (req, res) => {
  const { targetId, requestType = 'GENERAL', description } = req.body;
  if (!description || !description.trim()) {
    return res.status(400).json({ error: 'Description of accommodation request is required' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const candRes = await client.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Candidate profile not found' });
    }
    const candidateId = candRes.rows[0].id;

    let validTargetId = null;
    let companyId = null;
    if (targetId) {
      const targetRes = await client.query(
        'SELECT id, company_id FROM targets WHERE id = $1 AND candidate_id = $2',
        [targetId, candidateId]
      );
      if (targetRes.rowCount > 0) {
        validTargetId = targetRes.rows[0].id;
        companyId = targetRes.rows[0].company_id;
      }
    }

    const insRes = await client.query(
      `INSERT INTO accommodation_requests (candidate_id, target_id, request_type, description, status, created_at)
       VALUES ($1, $2, $3, $4, 'SUBMITTED', NOW())
       RETURNING *`,
      [candidateId, validTargetId, requestType, description.trim()]
    );
    const requestItem = insRes.rows[0];

    // Audit log
    await client.query(
      `INSERT INTO audit_logs (company_id, actor_user_id, actor_role, action, entity_type, entity_id, new_status, reason, metadata)
       VALUES ($1, $2, 'CANDIDATE', 'ACCOMMODATION_REQUESTED', 'AccommodationRequest', $3, 'SUBMITTED', 'Candidate submitted accommodation request', $4)`,
      [
        companyId,
        req.user.id,
        requestItem.id,
        JSON.stringify({ requestType, targetId: validTargetId }),
      ]
    );

    // Notification
    await client.query(
      `INSERT INTO candidate_notifications (candidate_id, title, message, type, link)
       VALUES ($1, 'Accommodation Request Received', 'Your accessibility / accommodation request has been recorded. Our coordination team will review it confidentially.', 'INFO', '/candidate/accessibility')`,
      [candidateId]
    );

    await client.query('COMMIT');

    return res.status(201).json({
      message: 'Accommodation request submitted successfully',
      accommodation: requestItem,
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { }
    console.error('Accommodation request error:', err);
    return res.status(500).json({ error: 'Failed to submit accommodation request' });
  } finally {
    client.release();
  }
});

// POST /api/candidate-portal/submit-onboarding
// Mark candidate onboarding as completed in DB (source of truth for gating)
router.post('/submit-onboarding', authenticate, requireCandidate, async (req, res) => {
  try {
    // Ensure candidate row exists
    await pool.query(
      `INSERT INTO candidates (first_name, last_name, email, phone, location)
       VALUES ($1, $2, $3, '—', 'Global')
       ON CONFLICT (email) DO NOTHING`,
      [req.user.first_name, req.user.last_name, req.user.email]
    );
    await pool.query(
      `UPDATE candidates SET onboarding_submitted = TRUE, updated_at = NOW() WHERE LOWER(email) = LOWER($1)`,
      [req.user.email]
    );
    return res.json({ success: true, onboardingSubmitted: true });
  } catch (err) {
    console.error('Candidate submit-onboarding error:', err);
    return res.status(500).json({ error: 'Failed to submit onboarding' });
  }
});

// ============================================================
// GET /api/candidate-portal/targets/:id/requirement-status
// Per-requirement learn/practice/assessment/evidence/coverage status
// Used by the Candidate Target Dashboard checklist
// ============================================================
router.get('/targets/:id/requirement-status', authenticate, requireCandidate, async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
      return res.status(404).json({ error: 'Target not found.' });
    }

    const candRes = await pool.query('SELECT id FROM candidates WHERE email = $1', [req.user.email]);
    if (candRes.rowCount === 0) return res.status(404).json({ error: 'Candidate not found' });
    const candidateId = candRes.rows[0].id;

    // Verify target ownership
    const tRes = await pool.query(
      'SELECT t.id, t.status, t.vacancy_id, t.vacancy_version_id FROM targets t WHERE t.id=$1 AND t.candidate_id=$2',
      [id, candidateId]
    );
    if (tRes.rowCount === 0) return res.status(403).json({ error: 'Access denied.' });
    const target = tRes.rows[0];

    // All requirements for this role
    const reqRes = await pool.query(
      `SELECT id, name, description, importance, eval_method, evaluation_methods, weight, display_order
       FROM requirements WHERE role_id = $1 ORDER BY COALESCE(display_order, 999), created_at ASC`,
      [target.vacancy_id]
    );
    const reqs = reqRes.rows;
    if (reqs.length === 0) return res.json({ requirements: [], coveragePct: 0 });

    const reqIds = reqs.map(r => r.id);
    const reqNames = reqs.map(r => r.name.toLowerCase().trim());

    // Learn status per requirement
    const learnRes = await pool.query(
      `SELECT lrrm.requirement_id,
              COUNT(DISTINCT lr.id) AS total,
              COUNT(DISTINCT CASE WHEN tlp.status='COMPLETED' THEN tlp.resource_id END) AS completed
       FROM learning_resources lr
       JOIN learning_resource_requirement_map lrrm ON lrrm.resource_id = lr.id AND lrrm.requirement_id = ANY($1)
       LEFT JOIN target_learning_progress tlp ON tlp.resource_id = lr.id AND tlp.target_id = $2 AND tlp.candidate_id = $3
       WHERE (lr.status IS NULL OR lr.status = 'PUBLISHED')
       GROUP BY lrrm.requirement_id`,
      [reqIds, id, candidateId]
    );
    const learnMap = {};
    for (const row of learnRes.rows) {
      learnMap[row.requirement_id] = { total: parseInt(row.total), completed: parseInt(row.completed) };
    }

    // Practice status per requirement (latest attempt per req)
    const practiceRes = await pool.query(
      `SELECT COALESCE(pa.requirement_id, r.id) AS req_id,
              COUNT(*) AS attempts,
              MAX(CASE WHEN pa.status='COMPLETED' THEN 1 ELSE 0 END) AS has_completed,
              MAX(pa.score) AS best_score,
              MAX(pa.submitted_at) AS last_submitted
       FROM practice_attempts pa
       LEFT JOIN requirements r ON LOWER(TRIM(r.name)) = LOWER(TRIM(pa.requirement_name)) AND r.id = ANY($3)
       WHERE pa.target_id=$1 AND pa.candidate_id=$2
         AND (pa.requirement_id = ANY($3) OR r.id IS NOT NULL)
       GROUP BY COALESCE(pa.requirement_id, r.id)`,
      [id, candidateId, reqIds]
    );
    const practiceMap = {};
    for (const row of practiceRes.rows) {
      if (row.req_id) {
        practiceMap[row.req_id] = {
          attempts: parseInt(row.attempts),
          hasCompleted: row.has_completed === 1,
          bestScore: row.best_score ? parseFloat(row.best_score) : null,
        };
      }
    }

    // Evidence per requirement
    const evidenceRes = await pool.query(
      `SELECT requirement_id,
              COUNT(*) AS total,
              COUNT(*) FILTER (WHERE review_status IN ('APPROVED','ACCEPTED')) AS approved,
              COUNT(*) FILTER (WHERE review_status IN ('SUBMITTED','PENDING_REVIEW','UNDER_REVIEW')) AS pending
       FROM evidence
       WHERE target_id=$1 AND candidate_id=$2 AND requirement_id = ANY($3)
       GROUP BY requirement_id`,
      [id, candidateId, reqIds]
    );
    const evidenceMap = {};
    for (const row of evidenceRes.rows) {
      evidenceMap[row.requirement_id] = {
        total: parseInt(row.total),
        approved: parseInt(row.approved),
        pending: parseInt(row.pending),
      };
    }

    // Assessment attempt (single attempt covers all reqs)
    const aRes = await pool.query(
      `SELECT status, grading_status, score FROM assessment_attempts
       WHERE target_id=$1 AND candidate_id=$2 ORDER BY created_at DESC LIMIT 1`,
      [id, candidateId]
    );
    const assessment = aRes.rows[0] || null;
    const assessmentStatus = assessment
      ? (assessment.grading_status === 'FULLY_GRADED' ? 'FULLY_GRADED'
        : assessment.status === 'SUBMITTED' ? 'SUBMITTED'
          : assessment.status === 'IN_PROGRESS' ? 'IN_PROGRESS'
            : 'AVAILABLE')
      : 'AVAILABLE';

    // Build per-requirement result
    const result = reqs.map(req => {
      const learn = learnMap[req.id] || { total: 0, completed: 0 };
      const practice = practiceMap[req.id] || { attempts: 0, hasCompleted: false, bestScore: null };
      const ev = evidenceMap[req.id] || { total: 0, approved: 0, pending: 0 };

      const learnStatus = learn.total === 0 ? 'N/A'
        : learn.completed === learn.total ? 'COMPLETED'
          : learn.completed > 0 ? 'IN_PROGRESS'
            : 'NOT_STARTED';

      const practiceStatus = practice.hasCompleted ? 'COMPLETED'
        : practice.attempts > 0 ? 'IN_PROGRESS'
          : 'NOT_STARTED';

      const evidenceStatus = ev.approved > 0 ? 'APPROVED'
        : ev.pending > 0 ? 'SUBMITTED'
          : ev.total > 0 ? 'SUBMITTED'
            : 'NOT_STARTED';

      // Overall req status: COMPLETED if evidence approved, IN_PROGRESS if any activity, else NOT_STARTED
      const reqStatus = ev.approved > 0 ? 'COMPLETED'
        : (practice.hasCompleted || ev.total > 0 || learn.completed > 0 || assessmentStatus === 'FULLY_GRADED') ? 'IN_PROGRESS'
          : 'NOT_STARTED';

      return {
        id: req.id,
        name: req.name,
        description: req.description,
        importance: req.importance || 'REQUIRED',
        weight: req.weight || 1,
        status: reqStatus,
        learn: {
          total: learn.total,
          completed: learn.completed,
          status: learnStatus,
        },
        practice: {
          attempts: practice.attempts,
          hasCompleted: practice.hasCompleted,
          bestScore: practice.bestScore,
          status: practiceStatus,
        },
        assessment: {
          status: assessmentStatus,
          score: assessment?.score || null,
        },
        evidence: {
          total: ev.total,
          approved: ev.approved,
          pending: ev.pending,
          status: evidenceStatus,
        },
      };
    });

    // Coverage % = requirements with approved evidence / total
    const completedCount = result.filter(r => r.status === 'COMPLETED').length;
    const inProgressCount = result.filter(r => r.status === 'IN_PROGRESS').length;
    const coveragePct = reqs.length > 0 ? Math.round((completedCount / reqs.length) * 100) : 0;

    // Next best action: first NOT_STARTED or IN_PROGRESS req
    const nextReq = result.find(r => r.status !== 'COMPLETED');
    let nextAction = null;
    if (nextReq) {
      if (nextReq.learn.status === 'NOT_STARTED' && nextReq.learn.total > 0) {
        nextAction = { label: `Start Learning: ${nextReq.name}`, link: `/candidate/targets/${id}/learn`, type: 'LEARN' };
      } else if (nextReq.practice.status === 'NOT_STARTED') {
        nextAction = { label: `Practice: ${nextReq.name}`, link: `/candidate/targets/${id}/practice`, type: 'PRACTICE' };
      } else if (nextReq.evidence.status === 'NOT_STARTED') {
        nextAction = { label: `Submit Evidence: ${nextReq.name}`, link: `/candidate/targets/${id}/evidence`, type: 'EVIDENCE' };
      } else if (assessmentStatus === 'AVAILABLE') {
        nextAction = { label: 'Take Official Assessment', link: `/candidate/targets/${id}/assessment`, type: 'ASSESSMENT' };
      }
    } else {
      nextAction = { label: 'View Coverage Matrix', link: `/candidate/targets/${id}/coverage`, type: 'COVERAGE' };
    }

    return res.json({
      requirements: result,
      summary: {
        total: reqs.length,
        completed: completedCount,
        inProgress: inProgressCount,
        notStarted: reqs.length - completedCount - inProgressCount,
        coveragePct,
      },
      nextAction,
      assessmentStatus,
    });
  } catch (err) {
    console.error('Requirement status error:', err);
    return res.status(500).json({ error: 'Failed to fetch requirement status' });
  }
});

// ============================================================
// Candidate Privacy Requests: Export, Deletion & Correction
// ============================================================
router.get('/privacy-requests', authenticate, requireCandidate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, request_type, status, details, resolution_note, resolved_at, created_at, updated_at
       FROM candidate_privacy_requests
       WHERE candidate_id = $1
       ORDER BY created_at DESC`,
      [req.candidateId]
    );
    return res.json({ success: true, requests: result.rows });
  } catch (err) {
    console.error('List privacy requests error:', err);
    return res.status(500).json({ error: 'Failed to load privacy requests' });
  }
});

router.post('/privacy-requests', authenticate, requireCandidate, async (req, res) => {
  try {
    const requestType = String(req.body?.requestType || '').trim().toLowerCase();
    if (!['export', 'deletion', 'correction'].includes(requestType)) {
      return res.status(422).json({ error: 'requestType must be export, deletion, or correction' });
    }
    const details = req.body?.details && typeof req.body.details === 'object'
      ? req.body.details
      : { message: String(req.body?.message || req.body?.reason || '').trim() };

    const ins = await pool.query(
      `INSERT INTO candidate_privacy_requests (candidate_id, user_id, request_type, status, details)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, request_type, status, details, created_at`,
      [req.candidateId, req.user.id, requestType, requestType === 'export' ? 'completed' : 'pending', JSON.stringify(details)]
    );

    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, new_status, metadata, ip_address)
       VALUES ($1, 'CANDIDATE', $2, 'CandidatePrivacyRequest', $3, $4, $5, $6)`,
      [
        req.user.id,
        `CANDIDATE_PRIVACY_${requestType.toUpperCase()}`,
        ins.rows[0].id,
        ins.rows[0].status.toUpperCase(),
        JSON.stringify({ candidateId: req.candidateId, requestType, details }),
        req.ip || null,
      ]
    ).catch(() => {});

    return res.status(201).json({
      success: true,
      request: ins.rows[0],
      message: `${requestType} request recorded`,
    });
  } catch (err) {
    console.error('Create privacy request error:', err);
    return res.status(500).json({ error: 'Failed to submit privacy request' });
  }
});

router.get('/privacy-export', authenticate, requireCandidate, async (req, res) => {
  try {
    const [candRes, targetsRes, claimsRes, evidenceRes, privacyRes] = await Promise.all([
      pool.query('SELECT id, first_name, last_name, email, phone, location, profile_data, created_at FROM candidates WHERE id = $1', [req.candidateId]),
      pool.query(
        `SELECT t.id, t.status, t.interview_stage, t.targeted_at, cr.title AS vacancy_title, c.name AS company_name
         FROM targets t
         JOIN company_roles cr ON cr.id = t.vacancy_id
         JOIN companies c ON c.id = t.company_id
         WHERE t.candidate_id = $1`,
        [req.candidateId]
      ),
      pool.query('SELECT * FROM skill_claims WHERE candidate_id = $1', [req.candidateId]),
      pool.query('SELECT id, target_id, requirement_id, evidence_type, title, review_status, file_hash, created_at FROM evidence WHERE candidate_id = $1', [req.candidateId]),
      pool.query('SELECT id, request_type, status, created_at FROM candidate_privacy_requests WHERE candidate_id = $1 ORDER BY created_at DESC', [req.candidateId]),
    ]);

    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, metadata, ip_address)
       VALUES ($1, 'CANDIDATE', 'CANDIDATE_DATA_EXPORTED', 'Candidate', $2, $3, $4)`,
      [req.user.id, req.candidateId, JSON.stringify({ targetsCount: targetsRes.rowCount, claimsCount: claimsRes.rowCount }), req.ip || null]
    ).catch(() => {});

    return res.json({
      success: true,
      exportedAt: new Date().toISOString(),
      data: {
        profile: candRes.rows[0] || null,
        targets: targetsRes.rows,
        skillClaims: claimsRes.rows,
        evidence: evidenceRes.rows,
        privacyRequests: privacyRes.rows,
      },
    });
  } catch (err) {
    console.error('Export candidate data error:', err);
    return res.status(500).json({ error: 'Failed to export candidate data' });
  }
});

const { newShareToken, hashShareToken, buildPublicPassport } = require('../config/passport');

// GET /api/candidate-portal/passport — is a share link active
router.get('/passport', authenticate, requireCandidate, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT created_at, rotated_at, revoked_at FROM candidate_passports WHERE candidate_id = $1`,
      [req.candidateId]
    );
    const row = r.rows[0];
    return res.json({ active: Boolean(row && !row.revoked_at), createdAt: row?.created_at || null });
  } catch (err) {
    console.error('Passport status error:', err);
    return res.status(500).json({ error: 'Could not load your skill passport' });
  }
});

// POST /api/candidate-portal/passport — create or replace the share link. The token is returned once.
router.post('/passport', authenticate, requireCandidate, async (req, res) => {
  try {
    const token = newShareToken();
    await pool.query(
      `INSERT INTO candidate_passports (candidate_id, token_hash)
       VALUES ($1, $2)
       ON CONFLICT (candidate_id)
       DO UPDATE SET token_hash = EXCLUDED.token_hash, revoked_at = NULL, rotated_at = NOW()`,
      [req.candidateId, hashShareToken(token)]
    );
    return res.status(201).json({ token, path: `/passport/${token}` });
  } catch (err) {
    console.error('Passport create error:', err);
    return res.status(500).json({ error: 'Could not create your skill passport link' });
  }
});

// DELETE /api/candidate-portal/passport — revoke the link immediately
router.delete('/passport', authenticate, requireCandidate, async (req, res) => {
  try {
    await pool.query(`UPDATE candidate_passports SET revoked_at = NOW() WHERE candidate_id = $1`, [req.candidateId]);
    return res.json({ active: false });
  } catch (err) {
    console.error('Passport revoke error:', err);
    return res.status(500).json({ error: 'Could not revoke the link' });
  }
});

// GET /api/candidate-portal/public-passport/:token — no login; proven skills only, no contact details
router.get('/public-passport/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '');
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return res.status(404).json({ error: 'Passport not found' });
    const r = await pool.query(
      `SELECT cp.candidate_id, c.first_name, c.last_name
         FROM candidate_passports cp JOIN candidates c ON c.id = cp.candidate_id
        WHERE cp.token_hash = $1 AND cp.revoked_at IS NULL`,
      [hashShareToken(token)]
    );
    if (r.rowCount === 0) return res.status(404).json({ error: 'Passport not found or the link was revoked' });
    const row = r.rows[0];
    const ledgerRows = await pool.query(
      `SELECT skill_name, verification_status, confirmed_by_candidate FROM skill_claims
        WHERE candidate_id = $1 AND withdrawn_at IS NULL`,
      [row.candidate_id]
    );
    const ledger = buildLedger(ledgerRows.rows.map(x => ({ ...x, key: lookupSkillKey(x.skill_name) || null })));
    res.set('Cache-Control', 'no-store');
    return res.json(buildPublicPassport({ firstName: row.first_name, lastName: row.last_name, ledger }));
  } catch (err) {
    console.error('Public passport error:', err);
    return res.status(500).json({ error: 'Could not load this passport' });
  }
});

const { candidateFacingReasons } = require('../config/rejectionReasons');

// GET /api/candidate-portal/rejections — roles that were rejected, with the evidence reasons only
router.get('/rejections', authenticate, requireCandidate, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT t.id, t.rejected_at, t.rejection_reasons, cr.title AS role_title
         FROM targets t JOIN company_roles cr ON cr.id = t.vacancy_id
        WHERE t.candidate_id = $1 AND t.recruiter_decision = 'REJECTED' AND t.rejection_reasons IS NOT NULL
        ORDER BY t.rejected_at DESC`,
      [req.candidateId]
    );
    return res.json({
      rejections: r.rows.map(row => ({
        targetId: row.id,
        roleTitle: row.role_title,
        rejectedAt: row.rejected_at,
        reasons: candidateFacingReasons(row.rejection_reasons),
      })),
    });
  } catch (err) {
    console.error('Rejections error:', err);
    return res.status(500).json({ error: 'Could not load rejection feedback' });
  }
});

const { canRequestReconsideration } = require('../config/retakeRules');

// POST /api/candidate-portal/rejections/:targetId/reconsider — ask the company to review again
router.post('/rejections/:targetId/reconsider', authenticate, requireCandidate, async (req, res) => {
  try {
    const { targetId } = req.params;
    if (!/^[0-9a-f-]{36}$/i.test(targetId)) return res.status(404).json({ error: 'Role not found' });
    const t = await pool.query(
      `SELECT id, recruiter_decision, rejected_at, retake_count
         FROM targets WHERE id = $1 AND candidate_id = $2`,
      [targetId, req.candidateId]
    );
    if (t.rowCount === 0) return res.status(404).json({ error: 'Role not found' });
    const row = t.rows[0];
    if (row.recruiter_decision !== 'REJECTED') return res.status(400).json({ error: 'This role is not rejected.' });

    const ev = await pool.query(
      `SELECT COUNT(*)::int AS n FROM evidence WHERE target_id = $1 AND candidate_id = $2 AND created_at > $3`,
      [targetId, req.candidateId, row.rejected_at]
    );
    const check = canRequestReconsideration({
      rejectedAt: row.rejected_at,
      newEvidenceCount: ev.rows[0].n,
      retakeCount: row.retake_count,
    });
    if (!check.ok) return res.status(400).json({ error: check.error });

    await pool.query(
      `UPDATE targets SET recruiter_decision = NULL, retake_requested_at = NOW(), retake_count = retake_count + 1
        WHERE id = $1 AND candidate_id = $2`,
      [targetId, req.candidateId]
    );
    return res.json({ requested: true, message: 'Reconsideration requested. The company will review your new evidence.' });
  } catch (err) {
    console.error('Reconsider error:', err);
    return res.status(500).json({ error: 'Could not request reconsideration' });
  }
});

module.exports = router;

