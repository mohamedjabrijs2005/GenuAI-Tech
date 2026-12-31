const express = require('express');
const router = express.Router();
const pool = require('../database/pool');
const { authenticate, requireGenuAIAdmin } = require('../middleware/auth');
const adminController = require('../controllers/adminController');
const {
  adminCompanyStatusValidator,
  adminVacancyStatusValidator,
} = require('../validators/adminValidator');
const { getPilotFunnelSummary } = require('../services/analyticsService');

// Protect all admin endpoints
router.use(authenticate, requireGenuAIAdmin);

// ============================================================
// 1. GET /api/admin/overview
// Real PostgreSQL platform statistics & activity queue
// ============================================================
router.get('/overview', async (req, res) => {
  try {
    const [
      companyCountsRes,
      vacancyCountsRes,
      userCountRes,
      pendingCompaniesRes,
      pendingVacanciesRes,
      recentAuditRes,
      openAppealsRes,
    ] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total_companies,
          COUNT(*) FILTER (WHERE verification_status IN ('PENDING_VERIFICATION', 'UNDER_REVIEW'))::int AS pending_verifications,
          COUNT(*) FILTER (WHERE verification_status = 'APPROVED')::int AS approved_companies,
          COUNT(*) FILTER (WHERE verification_status = 'REJECTED')::int AS rejected_companies,
          COUNT(*) FILTER (WHERE verification_status = 'SUSPENDED')::int AS suspended_companies
        FROM companies
        WHERE (official_email IS NULL OR (official_email NOT LIKE '%@genuai.test' AND official_email NOT LIKE '%@test.com'))
          AND name NOT ILIKE '%Test Corp%'
          AND name NOT ILIKE '%Beta Corp%'
          AND name NOT ILIKE '%Alpha Corp%'
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total_vacancies,
          COUNT(*) FILTER (WHERE status = 'PENDING_ADMIN_REVIEW')::int AS pending_reviews,
          COUNT(*) FILTER (WHERE status = 'APPROVED')::int AS approved_vacancies,
          COUNT(*) FILTER (WHERE status = 'PUBLISHED')::int AS published_vacancies,
          COUNT(*) FILTER (WHERE status = 'CHANGES_REQUESTED')::int AS changes_requested_vacancies,
          COUNT(*) FILTER (WHERE status = 'REJECTED')::int AS rejected_vacancies
        FROM company_roles cr
        JOIN companies c ON c.id = cr.company_id
        WHERE (c.official_email IS NULL OR (c.official_email NOT LIKE '%@genuai.test' AND c.official_email NOT LIKE '%@test.com'))
      `),
      pool.query(`
        SELECT COUNT(*)::int AS total_users FROM users
        WHERE email NOT LIKE '%@genuai.test' AND email NOT LIKE '%@test.com'
      `),
      pool.query(`
        SELECT id, name, official_email, website, industry, location, verification_status, created_at
        FROM companies
        WHERE verification_status IN ('PENDING_VERIFICATION', 'UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED')
          AND (official_email IS NULL OR (official_email NOT LIKE '%@genuai.test' AND official_email NOT LIKE '%@test.com'))
          AND name NOT ILIKE '%Test Corp%'
          AND name NOT ILIKE '%Beta Corp%'
          AND name NOT ILIKE '%Alpha Corp%'
        ORDER BY created_at ASC
        LIMIT 10
      `),
      pool.query(`
        SELECT cr.id, cr.title, cr.status, cr.created_at, cr.submitted_at,
               c.id AS company_id, c.name AS company_name,
               d.name AS department_name,
               COUNT(DISTINCT r.id) AS requirement_count
        FROM company_roles cr
        JOIN companies c ON c.id = cr.company_id
        LEFT JOIN departments d ON d.id = cr.department_id
        LEFT JOIN requirements r ON r.role_id = cr.id
        WHERE cr.status = 'PENDING_ADMIN_REVIEW'
        GROUP BY cr.id, c.id, d.id
        ORDER BY COALESCE(cr.submitted_at, cr.created_at) ASC
        LIMIT 10
      `),
      pool.query(`
        SELECT al.id, al.action, al.entity_type, al.entity_id, al.old_status, al.new_status,
               al.reason, al.metadata, al.created_at, al.actor_role,
               u.email AS actor_email,
               COALESCE(al.actor_name, CONCAT(u.first_name, ' ', u.last_name), 'System') AS actor_name,
               c.name AS company_name
        FROM audit_logs al
        LEFT JOIN users u ON u.id = al.actor_user_id OR u.id = al.user_id
        LEFT JOIN companies c ON c.id = al.company_id
        ORDER BY al.created_at DESC
        LIMIT 15
      `),
      pool.query(`SELECT COUNT(*)::int AS count FROM skill_verification_appeals WHERE status IN ('OPEN', 'UNDER_REVIEW')`).catch(() => ({ rows: [{ count: 0 }] })),
    ]);

    const compStats = companyCountsRes.rows[0] || {};
    const vacStats = vacancyCountsRes.rows[0] || {};
    const totalUsers = userCountRes.rows[0]?.total_users || 0;
    const openAppeals = openAppealsRes.rows[0]?.count || 0;

    return res.json({
      metrics: {
        totalCompanies: compStats.total_companies || 0,
        pendingCompanyVerifications: compStats.pending_verifications || 0,
        approvedCompanies: compStats.approved_companies || 0,
        rejectedCompanies: compStats.rejected_companies || 0,
        suspendedCompanies: compStats.suspended_companies || 0,
        activeVacancies: vacStats.published_vacancies || 0,
        vacanciesPendingReview: vacStats.pending_reviews || 0,
        approvedVacancies: vacStats.approved_vacancies || 0,
        publishedVacancies: vacStats.published_vacancies || 0,
        vacanciesChangesRequested: vacStats.changes_requested_vacancies || 0,
        rejectedVacancies: vacStats.rejected_vacancies || 0,
        platformUsers: totalUsers,
        openAppeals,
      },
      actionQueue: {
        pendingCompanies: pendingCompaniesRes.rows.map((c) => ({
          id: c.id,
          name: c.name,
          workEmail: c.official_email,
          website: c.website,
          industry: c.industry,
          country: c.location,
          verificationStatus: c.verification_status,
          submittedDate: c.created_at ? c.created_at.toISOString().split('T')[0] : '',
        })),
        pendingVacancies: pendingVacanciesRes.rows.map((v) => ({
          id: v.id,
          companyId: v.company_id,
          companyName: v.company_name,
          roleTitle: v.title,
          department: v.department_name,
          requirementCount: Number(v.requirement_count) || 0,
          status: v.status,
          submittedDate: (v.submitted_at || v.created_at)?.toISOString().split('T')[0] || '',
        })),
      },
      recentActivity: recentAuditRes.rows.map((a) => ({
        id: a.id,
        actor: a.actor_name,
        role: a.actor_role || 'Admin',
        action: a.action,
        entity: a.entity_type,
        entityId: a.entity_id,
        companyName: a.company_name,
        timestamp: a.created_at ? a.created_at.toISOString().replace('T', ' ').substring(0, 19) : '',
        previousState: a.old_status,
        newState: a.new_status,
        reason: a.reason,
        metadata: a.metadata,
      })),
    });
  } catch (err) {
    console.error('Admin overview error:', err);
    return res.status(500).json({ error: 'Failed to load admin overview metrics' });
  }
});

// ============================================================
// 2. GET /api/admin/companies
// List all companies from PostgreSQL with stats & filters
// ============================================================
router.get('/companies', async (req, res) => {
  try {
    const { status, search } = req.query;
    let query = `
      SELECT c.*,
             COUNT(DISTINCT cr.id) AS active_vacancies_count,
             COUNT(DISTINCT cm.user_id) AS member_count,
             u.email AS reviewer_email,
             CONCAT(u.first_name, ' ', u.last_name) AS reviewer_name
      FROM companies c
      LEFT JOIN company_roles cr ON cr.company_id = c.id AND cr.status = 'PUBLISHED'
      LEFT JOIN company_members cm ON cm.company_id = c.id
      LEFT JOIN users u ON u.id = c.verification_reviewed_by
      WHERE c.name IS NOT NULL AND c.name != 'N/A' AND TRIM(c.name) != ''
        AND (c.official_email IS NULL OR (c.official_email NOT LIKE '%@genuai.test' AND c.official_email NOT LIKE '%@test.com'))
        AND c.name NOT ILIKE '%Test Corp%'
        AND c.name NOT ILIKE '%Beta Corp%'
        AND c.name NOT ILIKE '%Alpha Corp%'
    `;
    const params = [];

    if (status && status !== 'ALL') {
      params.push(status.toUpperCase());
      query += ` AND c.verification_status = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      query += ` AND (c.name ILIKE $${params.length} OR c.official_email ILIKE $${params.length} OR c.industry ILIKE $${params.length})`;
    }

    query += ` GROUP BY c.id, u.id ORDER BY c.created_at DESC`;

    const result = await pool.query(query, params);

    const companies = result.rows.map((r) => ({
      id: r.id,
      name: r.name,
      domain: r.website ? r.website.replace(/^https?:\/\//, '').replace(/\/.*$/, '') : (r.official_email && r.official_email.includes('@') ? r.official_email.split('@')[1] : '—'),
      workEmail: r.official_email || '—',
      industry: r.industry || '—',
      employeeCount: r.size || '—',
      registrationNumber: r.registration_number || '—',
      country: r.location || '—',
      website: r.website || '',
      description: r.description || '',
      verificationStatus: r.verification_status,
      submittedDate: r.created_at ? r.created_at.toISOString().split('T')[0] : '',
      reviewState: r.verification_status === 'APPROVED' ? 'Completed' : r.verification_status === 'UNDER_REVIEW' ? 'Under Review' : 'In Queue',
      assignedAdmin: r.reviewer_name || 'Unassigned',
      reviewNote: r.verification_review_note || '',
      activeVacanciesCount: Number(r.active_vacancies_count) || 0,
      totalAssessmentsCount: 0,
      documents: r.verification_document_url ? [{ name: 'Corporate Verification File', type: 'PDF', url: r.verification_document_url, verified: r.verification_status === 'APPROVED' }] : [],
      history: [],
    }));

    return res.json({ companies });
  } catch (err) {
    console.error('Admin list companies error:', err);
    return res.status(500).json({ error: 'Failed to fetch companies' });
  }
});

// ============================================================
// 3. GET /api/admin/companies/:id
// Get single company full details, members, departments, vacancies, audit history
// ============================================================
router.get('/companies/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const compRes = await pool.query('SELECT * FROM companies WHERE id = $1', [id]);
    if (compRes.rowCount === 0) {
      return res.status(404).json({ error: 'Company not found' });
    }
    const company = compRes.rows[0];

    const [membersRes, deptsRes, vacsRes, auditRes] = await Promise.all([
      pool.query(`
        SELECT u.id, u.email, u.first_name, u.last_name, u.role, cm.member_role, cm.created_at
        FROM company_members cm
        JOIN users u ON u.id = cm.user_id
        WHERE cm.company_id = $1
      `, [id]),
      pool.query('SELECT * FROM departments WHERE company_id = $1 ORDER BY name ASC', [id]),
      pool.query('SELECT * FROM company_roles WHERE company_id = $1 ORDER BY created_at DESC', [id]),
      pool.query(`
        SELECT al.*, u.email AS actor_email, CONCAT(u.first_name, ' ', u.last_name) AS actor_name
        FROM audit_logs al
        LEFT JOIN users u ON u.id = al.actor_user_id
        WHERE al.company_id = $1 OR (al.entity_type = 'Company' AND al.entity_id = $2)
        ORDER BY al.created_at DESC
        LIMIT 50
      `, [id, id]),
    ]);

    return res.json({
      company,
      members: membersRes.rows,
      departments: deptsRes.rows,
      vacancies: vacsRes.rows,
      auditHistory: auditRes.rows,
    });
  } catch (err) {
    console.error('Admin get company error:', err);
    return res.status(500).json({ error: 'Failed to fetch company details' });
  }
});

// ============================================================
// 4. PUT / PATCH /api/admin/companies/:id/status
// Transactional company verification decision with audit logging
// ============================================================
router.put('/companies/:id/status', adminCompanyStatusValidator, adminController.updateCompanyStatus);
router.patch('/companies/:id/status', adminCompanyStatusValidator, adminController.updateCompanyStatus);

// ============================================================
// 5. GET /api/admin/vacancies
// List vacancies for moderation queue from PostgreSQL
// ============================================================
router.get('/vacancies', async (req, res) => {
  try {
    const { status, search } = req.query;
    let query = `
      SELECT cr.*,
             c.name AS company_name, c.official_email AS company_email, c.verification_status AS company_verification_status,
             d.name AS department_name,
             COUNT(DISTINCT r.id) AS requirements_count,
             COUNT(DISTINCT a.id) AS applicant_count,
             u.email AS reviewer_email,
             CONCAT(u.first_name, ' ', u.last_name) AS reviewer_name
      FROM company_roles cr
      JOIN companies c ON c.id = cr.company_id
      LEFT JOIN departments d ON d.id = cr.department_id
      LEFT JOIN requirements r ON r.role_id = cr.id
      LEFT JOIN applications a ON a.role_id = cr.id
      LEFT JOIN users u ON u.id = cr.reviewed_by
      WHERE c.name IS NOT NULL AND c.name != 'N/A' AND TRIM(c.name) != '' AND c.onboarding_submitted = TRUE
    `;
    const params = [];

    if (status && status !== 'ALL') {
      let normalizedStatus = status.toUpperCase().replace(/\s+/g, '_');
      if (normalizedStatus === 'PENDING' || normalizedStatus === 'PENDING_REVIEW') normalizedStatus = 'PENDING_ADMIN_REVIEW';
      if (normalizedStatus === 'VERIFIED') normalizedStatus = 'APPROVED';
      if (normalizedStatus === 'ACTIVE') normalizedStatus = 'PUBLISHED';
      params.push(normalizedStatus);
      query += ` AND cr.status = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      query += ` AND (cr.title ILIKE $${params.length} OR c.name ILIKE $${params.length})`;
    }

    query += ` GROUP BY cr.id, c.id, d.id, u.id ORDER BY COALESCE(cr.submitted_at, cr.created_at) DESC`;

    const result = await pool.query(query, params);

    const vacancies = result.rows.map((v) => ({
      id: v.id,
      companyId: v.company_id,
      companyName: v.company_name,
      companyVerificationStatus: v.company_verification_status,
      roleTitle: v.title,
      version: `v${v.version || 1}.0`,
      department: v.department_name || 'General',
      experienceLevel: v.experience_level,
      employmentType: v.employment_type,
      location: v.location,
      workMode: v.work_mode,
      status: v.status,
      submittedDate: (v.submitted_at || v.created_at)?.toISOString().split('T')[0] || '',
      assignedAdmin: v.reviewer_name || 'Unassigned',
      reviewNote: v.review_note || '',
      requirementsCount: Number(v.requirements_count) || 0,
      applicantCount: Number(v.applicant_count) || 0,
      requirements: [],
      assessmentMapping: [],
      evaluationStructure: [],
    }));

    return res.json({ vacancies });
  } catch (err) {
    console.error('Admin list vacancies error:', err);
    return res.status(500).json({ error: 'Failed to fetch vacancies' });
  }
});

// ============================================================
// 6. GET /api/admin/vacancies/:id
// Get single vacancy with full requirements, company details, audit logs
// ============================================================
router.get('/vacancies/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const vacRes = await pool.query(`
      SELECT cr.*,
             c.name AS company_name, c.official_email AS company_email, c.verification_status AS company_verification_status, c.website AS company_website,
             d.name AS department_name,
             u.email AS reviewer_email, CONCAT(u.first_name, ' ', u.last_name) AS reviewer_name
      FROM company_roles cr
      JOIN companies c ON c.id = cr.company_id
      LEFT JOIN departments d ON d.id = cr.department_id
      LEFT JOIN users u ON u.id = cr.reviewed_by
      WHERE cr.id = $1
    `, [id]);

    if (vacRes.rowCount === 0) {
      return res.status(404).json({ error: 'Vacancy not found' });
    }

    const vacancy = vacRes.rows[0];

    const [reqsRes, versionsRes, auditRes] = await Promise.all([
      pool.query('SELECT * FROM requirements WHERE role_id = $1 ORDER BY created_at ASC', [id]),
      pool.query('SELECT * FROM vacancy_versions WHERE role_id = $1 ORDER BY version_number DESC', [id]),
      pool.query(`
        SELECT al.*, u.email AS actor_email, CONCAT(u.first_name, ' ', u.last_name) AS actor_name
        FROM audit_logs al
        LEFT JOIN users u ON u.id = al.actor_user_id
        WHERE al.entity_id = $1 AND al.entity_type IN ('Vacancy', 'vacancy')
        ORDER BY al.created_at DESC
      `, [id]),
    ]);

    return res.json({
      vacancy: {
        id: vacancy.id,
        companyId: vacancy.company_id,
        companyName: vacancy.company_name,
        companyEmail: vacancy.company_email,
        companyVerificationStatus: vacancy.company_verification_status,
        roleTitle: vacancy.title,
        jobDescription: vacancy.job_description,
        department: vacancy.department_name,
        experienceLevel: vacancy.experience_level,
        employmentType: vacancy.employment_type,
        location: vacancy.location,
        workMode: vacancy.work_mode,
        salaryRange: vacancy.salary_range,
        vacancyCount: vacancy.vacancy_count,
        status: vacancy.status,
        version: vacancy.version,
        submittedAt: vacancy.submitted_at,
        reviewedAt: vacancy.reviewed_at,
        reviewNote: vacancy.review_note,
        approvedAt: vacancy.approved_at,
        publishedAt: vacancy.published_at,
        assignedAdmin: vacancy.reviewer_name,
      },
      requirements: reqsRes.rows,
      versions: versionsRes.rows,
      auditHistory: auditRes.rows,
    });
  } catch (err) {
    console.error('Admin get vacancy details error:', err);
    return res.status(500).json({ error: 'Failed to fetch vacancy details' });
  }
});

// ============================================================
// 7. PUT / PATCH /api/admin/vacancies/:id/status
// Transactional vacancy moderation decision (Approve, Reject, Request Changes, Pause)
// ============================================================
router.put('/vacancies/:id/status', adminVacancyStatusValidator, adminController.updateVacancyStatus);
router.patch('/vacancies/:id/status', adminVacancyStatusValidator, adminController.updateVacancyStatus);

// ============================================================
// 8. GET /api/admin/audit
// Query real PostgreSQL audit logs with filtering & pagination
// ============================================================
router.get('/audit', async (req, res) => {
  try {
    const { companyId, entityType, limit = 100 } = req.query;
    let query = `
      SELECT al.*,
             u.email AS actor_email,
             COALESCE(al.actor_name, CONCAT(u.first_name, ' ', u.last_name), 'System') AS actor_name,
             c.name AS company_name
      FROM audit_logs al
      LEFT JOIN users u ON u.id = al.actor_user_id OR u.id = al.user_id
      LEFT JOIN companies c ON c.id = al.company_id
      WHERE 1=1
    `;
    const params = [];

    if (companyId) {
      params.push(companyId);
      query += ` AND al.company_id = $${params.length}`;
    }

    if (entityType) {
      params.push(entityType);
      query += ` AND al.entity_type ILIKE $${params.length}`;
    }

    params.push(Number(limit) || 100);
    query += ` ORDER BY al.created_at DESC LIMIT $${params.length}`;

    const result = await pool.query(query, params);

    const logs = result.rows.map((r) => ({
      id: r.id,
      actor: r.actor_name,
      actorEmail: r.actor_email,
      role: r.actor_role || 'Super Admin',
      action: r.action,
      entity: r.entity_type,
      entityId: r.entity_id,
      companyId: r.company_id,
      companyName: r.company_name,
      timestamp: r.created_at ? r.created_at.toISOString().replace('T', ' ').substring(0, 19) : '',
      previousState: r.old_status,
      newState: r.new_status,
      reason: r.reason,
      metadata: r.metadata,
      ipAddress: r.ip_address,
    }));

    return res.json({ logs });
  } catch (err) {
    console.error('Admin get audit logs error:', err);
    return res.status(500).json({ error: 'Failed to fetch audit logs' });
  }
});

// ============================================================
// 9. GET /api/admin/users
// Query real users & company memberships
// ============================================================
router.get('/users', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT u.id, u.email, u.first_name, u.last_name, u.role, u.created_at,
             cm.member_role,
             c.id AS company_id, c.name AS company_name, c.verification_status
      FROM users u
      LEFT JOIN company_members cm ON cm.user_id = u.id
      LEFT JOIN companies c ON c.id = cm.company_id
      ORDER BY u.created_at DESC
    `);

    const users = result.rows.map((u) => ({
      id: u.id,
      name: `${u.first_name} ${u.last_name}`.trim(),
      email: u.email,
      role: u.role,
      userType: u.role === 'genuai_admin' || u.role === 'SUPER_ADMIN' || u.role === 'VERIFICATION_ADMIN' ? 'GenuAI Admin' : 'Company User',
      organization: u.company_name || 'GenuAI Platform',
      companyId: u.company_id,
      companyStatus: u.verification_status,
      accountStatus: u.status || 'Active',
      createdDate: u.created_at ? u.created_at.toISOString().split('T')[0] : '',
      lastLogin: u.created_at ? u.created_at.toISOString().split('T')[0] : '',
    }));

    return res.json({ users });
  } catch (err) {
    console.error('Admin get users error:', err);
    return res.status(500).json({ error: 'Failed to fetch platform users' });
  }
});

// PATCH /api/admin/users/:id/status
router.patch('/users/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, reason } = req.body;
    const validStatuses = ['Active', 'Suspended', 'Deactivated'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status '${status}'. Must be one of: ${validStatuses.join(', ')}` });
    }

    const userRes = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
    if (userRes.rowCount === 0) return res.status(404).json({ error: 'User not found' });
    const prevStatus = userRes.rows[0].status || 'Active';

    const isActive = status === 'Active';
    await pool.query(
      `UPDATE users SET
         status = $1,
         is_active = $2,
         disabled_at = CASE WHEN $2::boolean THEN NULL ELSE NOW() END,
         updated_at = NOW()
       WHERE id = $3`,
      [status, isActive, id]
    );

    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, old_status, new_status, reason, metadata, old_value, new_value)
       VALUES ($1, $2, $3, 'User', $4, $5, $6, $7, $8, $9, $10)`,
      [
        req.user.id,
        req.user.role || 'SUPER_ADMIN',
        `USER_${status.toUpperCase()}`,
        id,
        prevStatus,
        status,
        reason || `User status changed to ${status}`,
        JSON.stringify({ targetEmail: userRes.rows[0].email }),
        JSON.stringify({ status: prevStatus, is_active: userRes.rows[0].is_active }),
        JSON.stringify({ status, is_active: isActive }),
      ]
    );

    return res.json({ success: true, message: `User status updated to ${status}` });
  } catch (err) {
    console.error('Admin user status update error:', err);
    return res.status(500).json({ error: err.message || 'Failed to update user status' });
  }
});

// PATCH /api/admin/users/:id/role
router.patch('/users/:id/role', async (req, res) => {
  try {
    if ((req.user?.role || '').toUpperCase() !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'Forbidden: Only SUPER_ADMIN can update user roles' });
    }

    const { id } = req.params;
    const { role, reason } = req.body;
    const normalizedRole = String(role || '').trim().toUpperCase();
    const ALLOWED_USER_ROLES = [
      'CANDIDATE',
      'COMPANY_OWNER',
      'COMPANY_RECRUITER',
      'COLLEGE',
      'SUPPORT_ADMIN',
      'VERIFICATION_ADMIN',
      'SUPER_ADMIN',
    ];
    if (!normalizedRole || !ALLOWED_USER_ROLES.includes(normalizedRole)) {
      return res.status(400).json({
        error: `Invalid role '${role}'. Allowed: ${ALLOWED_USER_ROLES.join(', ')}`,
      });
    }

    const userRes = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
    if (userRes.rowCount === 0) return res.status(404).json({ error: 'User not found' });
    const prevRole = userRes.rows[0].role;

    await pool.query(
      'UPDATE users SET role = $1, token_version = COALESCE(token_version, 1) + 1, updated_at = NOW() WHERE id = $2',
      [normalizedRole, id]
    );

    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, old_status, new_status, reason, metadata)
       VALUES ($1, $2, 'USER_ROLE_CHANGED', 'User', $3, $4, $5, $6, $7)`,
      [
        req.user.id,
        req.user.role || 'SUPER_ADMIN',
        id,
        prevRole,
        normalizedRole,
        reason || `User role updated from ${prevRole} to ${normalizedRole}`,
        JSON.stringify({ targetEmail: userRes.rows[0].email }),
      ]
    );

    return res.json({ success: true, message: `User role updated to ${normalizedRole}` });
  } catch (err) {
    console.error('Admin user role update error:', err);
    return res.status(500).json({ error: 'Failed to update user role' });
  }
});

// ============================================================
// 10. GET /api/admin/integrity
// Fetch real integrity signals across all companies
// ============================================================
router.get('/integrity', async (req, res) => {
  try {
    const { status, severity } = req.query;
    let query = `
      SELECT is2.*,
             c.name AS company_name,
             cr.title AS vacancy_title,
             cand.first_name AS candidate_first, cand.last_name AS candidate_last, cand.email AS candidate_email,
             u.email AS reviewer_email, CONCAT(u.first_name, ' ', u.last_name) AS reviewer_name
      FROM integrity_signals is2
      LEFT JOIN companies c ON c.id = is2.company_id
      LEFT JOIN applications a ON a.id = is2.application_id
      LEFT JOIN company_roles cr ON cr.id = a.role_id
      LEFT JOIN candidates cand ON cand.id = a.candidate_id
      LEFT JOIN users u ON u.id = is2.reviewed_by
      WHERE 1=1
    `;
    const params = [];
    if (status) {
      params.push(status);
      query += ` AND is2.status = $${params.length}`;
    }
    if (severity) {
      params.push(severity);
      query += ` AND is2.severity = $${params.length}`;
    }
    query += ' ORDER BY is2.signal_time DESC LIMIT 100';

    const result = await pool.query(query, params);
    const signals = result.rows.map((s) => ({
      id: s.id,
      applicationId: s.application_id,
      companyId: s.company_id,
      companyName: s.company_name || 'Platform Company',
      vacancyTitle: s.vacancy_title || 'Unassigned Vacancy',
      candidateName: `${s.candidate_first || ''} ${s.candidate_last || ''}`.trim() || 'Candidate',
      candidateEmail: s.candidate_email || '',
      signalType: s.signal_type,
      severity: s.severity,
      details: s.details,
      status: s.status,
      signalTime: s.signal_time ? s.signal_time.toISOString() : '',
      reviewedBy: s.reviewer_name || null,
      reviewedAt: s.reviewed_at ? s.reviewed_at.toISOString() : null,
      reviewNote: s.review_note || '',
    }));

    return res.json({ signals });
  } catch (err) {
    console.error('Admin get integrity signals error:', err);
    return res.status(500).json({ error: 'Failed to fetch integrity signals' });
  }
});

// PATCH /api/admin/integrity/:id
router.patch('/integrity/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, reviewNote } = req.body;
    const validStatuses = ['New', 'Under Review', 'Candidate explanation requested', 'Resolved', 'No action', 'Assessment attempt invalidated', 'Escalated', 'Acknowledged', 'Dismissed'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status '${status}'` });
    }

    const sigRes = await pool.query('SELECT * FROM integrity_signals WHERE id = $1', [id]);
    if (sigRes.rowCount === 0) return res.status(404).json({ error: 'Integrity signal not found' });
    const prevStatus = sigRes.rows[0].status;

    const result = await pool.query(
      `UPDATE integrity_signals
       SET status = $1, review_note = $2, reviewed_by = $3, reviewed_at = NOW()
       WHERE id = $4 RETURNING *`,
      [status, reviewNote || `Status updated to ${status}`, req.user.id, id]
    );

    await pool.query(
      `INSERT INTO audit_logs (company_id, actor_user_id, actor_role, action, entity_type, entity_id, old_status, new_status, reason)
       VALUES ($1, $2, $3, 'INTEGRITY_SIGNAL_REVIEWED', 'IntegritySignal', $4, $5, $6, $7)`,
      [
        sigRes.rows[0].company_id,
        req.user.id,
        req.user.role || 'SUPER_ADMIN',
        id,
        prevStatus,
        status,
        reviewNote || `Status updated to ${status}`,
      ]
    );

    return res.json({ success: true, signal: result.rows[0] });
  } catch (err) {
    console.error('Admin review integrity signal error:', err);
    return res.status(500).json({ error: 'Failed to update integrity signal' });
  }
});

// ============================================================
// 11. GET /api/admin/assessments
// Fetch assessment configurations from PostgreSQL
// ============================================================
router.get('/assessments', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT ag.*,
             c.name AS company_name,
             cr.title AS vacancy_title,
             COUNT(DISTINCT eg.id)::int AS evaluation_group_count,
             COUNT(DISTINCT q.id)::int AS question_count
      FROM assessment_groups ag
      JOIN companies c ON c.id = ag.company_id
      LEFT JOIN company_roles cr ON cr.id = ag.role_id
      LEFT JOIN evaluation_groups eg ON eg.assessment_group_id = ag.id
      LEFT JOIN questions q ON q.evaluation_group_id = eg.id
      GROUP BY ag.id, c.id, cr.id
      ORDER BY ag.created_at DESC
    `);

    const assessments = result.rows.map((a) => ({
      id: a.id,
      title: a.name,
      companyId: a.company_id,
      companyName: a.company_name,
      vacancyTitle: a.vacancy_title || 'General Vacancy',
      type: a.type,
      durationMinutes: a.duration,
      questionCount: a.question_count || 0,
      evaluationGroupCount: a.evaluation_group_count || 0,
      status: a.status || 'Active',
      integrityConfig: a.integrity_config || {},
      createdDate: a.created_at ? a.created_at.toISOString().split('T')[0] : '',
    }));

    return res.json({ assessments });
  } catch (err) {
    console.error('Admin get assessments error:', err);
    return res.status(500).json({ error: 'Failed to fetch assessment configurations' });
  }
});

// ============================================================
// 12. GET /api/admin/disputes — Live skill verification appeals queue
// ============================================================
router.get('/disputes', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT sva.id,
              sva.evidence_id,
              sva.status,
              sva.reason,
              sva.supporting_url,
              sva.resolution_note,
              sva.created_at,
              sva.resolved_at,
              c.first_name AS candidate_first,
              c.last_name AS candidate_last,
              c.email AS candidate_email,
              comp.name AS company_name,
              ev.title AS evidence_title,
              ev.review_status AS evidence_status
         FROM skill_verification_appeals sva
         JOIN candidates c ON c.id = sva.candidate_id
         LEFT JOIN companies comp ON comp.id = sva.company_id
         LEFT JOIN evidence ev ON ev.id = sva.evidence_id
        ORDER BY CASE WHEN sva.status IN ('OPEN', 'UNDER_REVIEW') THEN 0 ELSE 1 END,
                 sva.created_at DESC
        LIMIT 100`
    );

    const disputes = result.rows.map((r) => ({
      id: r.id,
      evidenceId: r.evidence_id,
      status: r.status,
      reason: r.reason,
      supportingUrl: r.supporting_url || null,
      resolutionNote: r.resolution_note || null,
      candidateName: `${r.candidate_first || ''} ${r.candidate_last || ''}`.trim() || r.candidate_email || 'Candidate',
      candidateEmail: r.candidate_email || '',
      companyName: r.company_name || 'Unassigned',
      evidenceTitle: r.evidence_title || 'Skill Evidence',
      evidenceStatus: r.evidence_status || 'PENDING',
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
      resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    }));

    return res.json({ disputes, moduleActive: true });
  } catch (err) {
    console.error('Admin disputes (appeals) error:', err);
    return res.status(500).json({ error: 'Failed to load verification appeals' });
  }
});

// ============================================================
// 13. CONTENT GOVERNANCE: Learning Resources & Practice Questions
// Only SUPER_ADMIN may publish, retire, or manage content
// ============================================================

// GET /api/admin/content/learning-resources
router.get('/content/learning-resources', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT lr.id, lr.requirement_name, lr.title, lr.source, lr.resource_type, lr.url,
              lr.status, lr.created_at,
              COUNT(DISTINCT lrrm.requirement_id) AS mapped_requirements
       FROM learning_resources lr
       LEFT JOIN learning_resource_requirement_map lrrm ON lrrm.resource_id = lr.id
       GROUP BY lr.id
       ORDER BY lr.created_at DESC`
    );
    return res.json({ resources: result.rows });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch learning resources' });
  }
});

// PATCH /api/admin/content/learning-resources/:id/status
router.patch('/content/learning-resources/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  const ALLOWED_STATUSES = ['DRAFT', 'UNDER_REVIEW', 'PUBLISHED', 'RETIRED'];
  if (!ALLOWED_STATUSES.includes(status)) {
    return res.status(400).json({ error: `Invalid status. Allowed: ${ALLOWED_STATUSES.join(', ')}` });
  }
  try {
    const result = await pool.query(
      `UPDATE learning_resources SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id, status`,
      [status, id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Resource not found' });
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, new_status, reason, metadata)
       VALUES ($1, 'SUPER_ADMIN', 'CONTENT_STATUS_CHANGED', 'learning_resources', $2, $3, 'Admin updated content status', $4)`,
      [req.user.id, id, status, JSON.stringify({ resourceId: id, newStatus: status })]
    );
    return res.json({ success: true, resource: result.rows[0] });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update resource status' });
  }
});

// GET /api/admin/content/practice-questions
router.get('/content/practice-questions', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT pq.id, pq.requirement_name, pq.title, pq.prompt, pq.options, pq.question_type,
              pq.topic_area, pq.difficulty, pq.status, pq.created_at,
              COUNT(DISTINCT pqrm.requirement_id) AS mapped_requirements
       FROM practice_questions pq
       LEFT JOIN practice_question_requirement_map pqrm ON pqrm.question_id = pq.id
       GROUP BY pq.id
       ORDER BY pq.created_at DESC`
    );
    // NOTE: correct_option and explanation are intentionally excluded from this listing endpoint
    return res.json({ questions: result.rows });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch practice questions' });
  }
});

// PATCH /api/admin/content/practice-questions/:id/status
router.patch('/content/practice-questions/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  const ALLOWED_STATUSES = ['DRAFT', 'UNDER_REVIEW', 'PUBLISHED', 'RETIRED'];
  if (!ALLOWED_STATUSES.includes(status)) {
    return res.status(400).json({ error: `Invalid status. Allowed: ${ALLOWED_STATUSES.join(', ')}` });
  }
  try {
    const result = await pool.query(
      `UPDATE practice_questions SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id, status`,
      [status, id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Question not found' });
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, new_status, reason, metadata)
       VALUES ($1, 'SUPER_ADMIN', 'CONTENT_STATUS_CHANGED', 'practice_questions', $2, $3, 'Admin updated question status', $4)`,
      [req.user.id, id, status, JSON.stringify({ questionId: id, newStatus: status })]
    );
    return res.json({ success: true, question: result.rows[0] });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update question status' });
  }
});

// ============================================================
// 14. AI ROLE BLUEPRINT GOVERNANCE & AUDIT CONSOLE
// Admins review platform-level AI suggestions and approval records
// ============================================================

// GET /api/admin/ai-suggestions
router.get('/ai-suggestions', async (req, res) => {
  try {
    const { status, companyId } = req.query;
    let query = `
      SELECT s.*, c.name AS company_name, c.verification_status AS company_status,
             u.first_name AS reviewer_first, u.last_name AS reviewer_last
      FROM ai_role_blueprint_suggestions s
      JOIN companies c ON c.id = s.company_id
      LEFT JOIN users u ON u.id = s.reviewed_by
      WHERE 1=1
    `;
    const params = [];

    if (status) {
      params.push(status.toUpperCase());
      query += ` AND s.status = $${params.length}`;
    }

    if (companyId) {
      params.push(companyId);
      query += ` AND s.company_id = $${params.length}`;
    }

    query += ' ORDER BY s.created_at DESC LIMIT 100';

    const result = await pool.query(query, params);
    return res.json({ suggestions: result.rows });
  } catch (err) {
    console.error('Admin list AI suggestions error:', err);
    return res.status(500).json({ error: 'Failed to fetch AI blueprint suggestions' });
  }
});

// POST /api/admin/ai-suggestions/:id/review
router.post('/ai-suggestions/:id/review', async (req, res) => {
  const { id } = req.params;
  const { status, reviewNotes } = req.body;
  const ALLOWED_STATUSES = ['APPROVED', 'REJECTED', 'DRAFT'];

  if (!status || !ALLOWED_STATUSES.includes(status.toUpperCase())) {
    return res.status(400).json({ error: `Invalid status. Allowed: ${ALLOWED_STATUSES.join(', ')}` });
  }

  try {
    const result = await pool.query(
      `UPDATE ai_role_blueprint_suggestions
       SET status = $1,
           review_notes = $2,
           reviewed_by = $3,
           reviewed_at = NOW(),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [status.toUpperCase(), reviewNotes || 'Platform governance review applied', req.user.id, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'AI blueprint suggestion not found' });
    }

    const updated = result.rows[0];

    // Audit log
    await pool.query(
      `INSERT INTO audit_logs (company_id, actor_user_id, actor_role, action, entity_type, entity_id, new_status, reason, metadata)
       VALUES ($1, $2, 'SUPER_ADMIN', 'ADMIN_AI_BLUEPRINT_REVIEWED', 'ai_role_blueprint_suggestions', $3, $4, $5, $6)`,
      [
        updated.company_id,
        req.user.id,
        id,
        status.toUpperCase(),
        reviewNotes || 'Platform governance review',
        JSON.stringify({ roleTitle: updated.role_title, newStatus: status }),
      ]
    );

    return res.json({ message: 'Blueprint suggestion reviewed by platform admin', suggestion: updated });
  } catch (err) {
    console.error('Admin review AI suggestion error:', err);
    return res.status(500).json({ error: 'Failed to record blueprint review' });
  }
});

// ============================================================
// GET /api/admin/analytics/pilot-funnel
// ============================================================
router.get('/analytics/pilot-funnel', async (req, res) => {
  try {
    const data = await getPilotFunnelSummary(req.query.companyId || null);
    return res.json({ success: true, funnel: data });
  } catch (err) {
    console.error('Pilot funnel analytics error:', err);
    return res.status(500).json({ error: 'Failed to load pilot funnel analytics' });
  }
});

// ============================================================
// Privacy & Correction Requests Queue (Candidate Data Governance)
// ============================================================
router.get('/privacy-requests', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT pr.*, c.first_name, c.last_name, c.email
       FROM candidate_privacy_requests pr
       JOIN candidates c ON c.id = pr.candidate_id
       ORDER BY pr.created_at DESC
       LIMIT 100`
    );
    return res.json({ success: true, requests: result.rows });
  } catch (err) {
    console.error('Admin list privacy requests error:', err);
    return res.status(500).json({ error: 'Failed to fetch privacy requests' });
  }
});

router.patch('/privacy-requests/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const status = String(req.body?.status || '').trim().toLowerCase();
    if (!['pending', 'in_review', 'completed', 'rejected'].includes(status)) {
      return res.status(422).json({ error: 'Invalid status' });
    }
    const upd = await pool.query(
      `UPDATE candidate_privacy_requests
       SET status = $1, resolution_note = COALESCE($2, resolution_note), resolved_by = $3,
           resolved_at = CASE WHEN $1 IN ('completed', 'rejected') THEN NOW() ELSE resolved_at END,
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [status, req.body?.resolutionNote || null, req.user.id, id]
    );
    if (upd.rowCount === 0) return res.status(404).json({ error: 'Privacy request not found' });
    try {
      const { createCandidateNotification } = require('../services/notificationService');
      await createCandidateNotification(pool, {
        candidateId: upd.rows[0].candidate_id,
        title: `Privacy Request ${status.replace(/_/g, ' ').toUpperCase()}`,
        message: upd.rows[0].resolution_note || `Your ${upd.rows[0].request_type} privacy request is now ${status}.`,
        type: 'PRIVACY_UPDATE',
        link: '/candidate/privacy',
      });
    } catch (_) {}
    return res.json({ success: true, request: upd.rows[0] });
  } catch (err) {
    console.error('Admin update privacy request error:', err);
    return res.status(500).json({ error: 'Failed to update privacy request' });
  }
});


// GET /api/admin/consent-summary — consent records by type, plus the latest 50 (no IP or agent shown)
router.get('/consent-summary', async (req, res) => {
  try {
    const counts = await pool.query(
      `SELECT consent_type, COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE granted AND revoked_at IS NULL)::int AS active
         FROM consent_records GROUP BY consent_type ORDER BY consent_type`
    );
    const recent = await pool.query(
      `SELECT cr.consent_type, cr.granted, cr.policy_version, cr.granted_at, cr.revoked_at, u.email
         FROM consent_records cr JOIN users u ON u.id = cr.user_id
        ORDER BY cr.granted_at DESC LIMIT 50`
    );
    return res.json({ counts: counts.rows, recent: recent.rows });
  } catch (err) {
    console.error('Consent summary error:', err);
    return res.status(500).json({ error: 'Could not load consent records' });
  }
});

const { findPossibleDuplicates } = require('../services/duplicateCandidates');
const { logAudit } = require('../services/auditService');
const { REVEAL_DECISIONS } = require('../config/blindScreening');
const { NEXT: DECISION_FLOW } = require('../config/decisionFlow');
const { REJECTION_REASONS } = require('../config/rejectionReasons');
const { WAIT_DAYS, MAX_RETAKES } = require('../config/retakeRules');
const { ALERT_THRESHOLD, DIGEST_FREQUENCIES } = require('../config/jobAlerts');
const { PLAN_LIMITS } = require('../services/targetQuotaPolicy');
const { CRITERIA: SCORECARD_CRITERIA } = require('../config/scorecard');
const { MAX_DAYS_AHEAD, MIN_DURATION, MAX_DURATION } = require('../config/rescheduleRules');

// GET /api/admin/duplicate-candidates — read-only review list. Nothing is merged automatically.
router.get('/duplicate-candidates', async (req, res) => {
  try {
    const r = await pool.query(`SELECT id, first_name, last_name, email, phone FROM candidates`);
    const groups = findPossibleDuplicates(r.rows);
    return res.json({ groups, total: groups.length });
  } catch (err) {
    console.error('Duplicate candidates error:', err);
    return res.status(500).json({ error: 'Could not load duplicate review' });
  }
});

// GET /api/admin/security/overview — live security posture + recent security audit entries
router.get('/security/overview', async (req, res) => {
  try {
    const [userCounts, migrationRes, eventsRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS total_users,
                COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active_users,
                COUNT(*) FILTER (WHERE is_active = FALSE)::int AS disabled_users,
                COUNT(*) FILTER (WHERE email_verified = TRUE)::int AS verified_users
           FROM users`
      ),
      pool.query(
        `SELECT COUNT(*)::int AS count, COALESCE(MAX(NULLIF(regexp_replace(version, '[^0-9]', '', 'g'), '')::int), 0) AS latest_version FROM schema_migrations`
      ).catch(() => ({ rows: [{ count: 0, latest_version: 0 }] })),
      pool.query(
        `SELECT id, actor_role, action, entity_type, entity_id, reason, created_at
           FROM audit_logs
          WHERE action IN ('USER_LOGIN', 'USER_SESSIONS_REVOKED', 'COMPANY_SUSPENDED', 'COMPANY_APPROVED', 'COMPANY_REJECTED', 'ADMIN_BROADCAST_SENT')
          ORDER BY created_at DESC
          LIMIT 40`
      ).catch(() => ({ rows: [] })),
    ]);

    return res.json({
      posture: {
        httpOnlyCookieAuth: true,
        csrfProtection: true,
        blindScreeningEnabled: true,
        jwtSecretConfigured: Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 32),
        nodeEnv: process.env.NODE_ENV || 'development',
        migrationCount: migrationRes.rows[0]?.count ?? 0,
        latestMigrationVersion: migrationRes.rows[0]?.latest_version ?? 0,
      },
      users: userCounts.rows[0],
      recentEvents: eventsRes.rows,
    });
  } catch (err) {
    console.error('Admin security overview error:', err);
    return res.status(500).json({ error: 'Could not load security overview' });
  }
});

// POST /api/admin/users/:userId/revoke-sessions — invalidate all active tokens for a user
router.post('/users/:userId/revoke-sessions', async (req, res) => {
  const { userId } = req.params;
  const reason = String(req.body?.reason || 'Administrative session revocation').trim().slice(0, 300);

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(userId || ''))) {
    return res.status(400).json({ error: 'A valid user UUID is required.' });
  }

  try {
    const upd = await pool.query(
      `UPDATE users SET token_version = token_version + 1 WHERE id = $1 RETURNING id, email, token_version`,
      [userId]
    );
    if (upd.rowCount === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    await logAudit(pool, {
      user: req.user,
      actorRole: req.user.role,
      action: 'USER_SESSIONS_REVOKED',
      entityType: 'User',
      entityId: userId,
      reason,
      details: { targetEmail: upd.rows[0].email, newTokenVersion: upd.rows[0].token_version },
      ipAddress: req.ip || null,
    });

    return res.json({
      success: true,
      message: `All active sessions revoked for ${upd.rows[0].email}.`,
      user: upd.rows[0],
    });
  } catch (err) {
    console.error('Admin revoke sessions error:', err);
    return res.status(500).json({ error: 'Could not revoke user sessions' });
  }
});

// GET /api/admin/settings/rules — authoritative live rules read directly from config modules (no secrets)
router.get('/settings/rules', async (req, res) => {
  return res.json({
    environment: {
      nodeEnv: process.env.NODE_ENV || 'development',
      databaseConfigured: Boolean(process.env.DATABASE_URL),
      jwtSecretStrong: Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 32),
      googleOAuthConfigured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
      frontendUrlConfigured: Boolean(process.env.FRONTEND_URL),
      smtpOrGmailConfigured: Boolean(process.env.SMTP_HOST || process.env.GMAIL_CLIENT_ID || process.env.RESEND_API_KEY),
    },
    rules: {
      blindScreening: { revealDecisions: REVEAL_DECISIONS },
      decisionFlow: DECISION_FLOW,
      reconsideration: { waitDays: WAIT_DAYS, maxRetakes: MAX_RETAKES },
      rejectionReasons: Object.entries(REJECTION_REASONS).map(([code, meta]) => ({ code, ...meta })),
      jobAlerts: { thresholdPct: Math.round(ALERT_THRESHOLD * 100), digestFrequencies: DIGEST_FREQUENCIES },
      targetQuotas: PLAN_LIMITS,
      scorecardCriteria: SCORECARD_CRITERIA,
      rescheduleGuardrails: { maxDaysAhead: MAX_DAYS_AHEAD, minDurationMins: MIN_DURATION, maxDurationMins: MAX_DURATION },
    },
  });
});

// GET /api/admin/notifications/summary — live queue & broadcast health summary
router.get('/notifications/summary', async (req, res) => {
  try {
    const [pendingCompanies, pendingPrivacy, openAppeals, recentNotifs, emailQueueStats] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS count FROM companies WHERE verification_status = 'PENDING_VERIFICATION'`).catch(() => ({ rows: [{ count: 0 }] })),
      pool.query(`SELECT COUNT(*)::int AS count FROM candidate_privacy_requests WHERE status IN ('pending', 'in_review')`).catch(() => ({ rows: [{ count: 0 }] })),
      pool.query(`SELECT COUNT(*)::int AS count FROM skill_verification_appeals WHERE status IN ('OPEN', 'UNDER_REVIEW')`).catch(() => ({ rows: [{ count: 0 }] })),
      pool.query(
        `SELECT id, type, title, message, created_at FROM notifications ORDER BY created_at DESC LIMIT 20`
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE LOWER(status) IN ('pending', 'queued'))::int AS pending,
                COUNT(*) FILTER (WHERE LOWER(status) = 'sent')::int AS sent,
                COUNT(*) FILTER (WHERE LOWER(status) = 'failed')::int AS failed
           FROM email_jobs`
      ).catch(() => ({ rows: [{ pending: 0, sent: 0, failed: 0 }] })),
    ]);

    return res.json({
      queues: {
        pendingCompanies: pendingCompanies.rows[0]?.count ?? 0,
        pendingPrivacyRequests: pendingPrivacy.rows[0]?.count ?? 0,
        openAppeals: openAppeals.rows[0]?.count ?? 0,
        emailQueue: emailQueueStats.rows[0] || { pending: 0, sent: 0, failed: 0 },
      },
      recentNotifications: recentNotifs.rows,
    });
  } catch (err) {
    console.error('Admin notifications summary error:', err);
    return res.status(500).json({ error: 'Could not load notifications summary' });
  }
});

// POST /api/admin/notifications/broadcast — send an in-app governance announcement
router.post('/notifications/broadcast', async (req, res) => {
  const audience = String(req.body?.audience || 'COMPANIES').toUpperCase();
  const title = String(req.body?.title || '').trim();
  const message = String(req.body?.message || '').trim();

  if (!['COMPANIES', 'CANDIDATES', 'ALL'].includes(audience)) {
    return res.status(400).json({ error: 'Audience must be COMPANIES, CANDIDATES, or ALL.' });
  }
  if (!title || title.length > 140) {
    return res.status(400).json({ error: 'Title is required (max 140 characters).' });
  }
  if (!message || message.length > 1000) {
    return res.status(400).json({ error: 'Message is required (max 1000 characters).' });
  }

  try {
    let companySent = 0;
    let candidateSent = 0;

    if (audience === 'COMPANIES' || audience === 'ALL') {
      const compRes = await pool.query(
        `INSERT INTO notifications (company_id, user_id, type, title, message, entity_type)
         SELECT cm.company_id, cm.user_id, 'ADMIN_ANNOUNCEMENT', $1, $2, 'platform'
           FROM company_members cm
           JOIN users u ON u.id = cm.user_id AND u.is_active = TRUE`,
        [title, message]
      );
      companySent = compRes.rowCount || 0;
    }

    if (audience === 'CANDIDATES' || audience === 'ALL') {
      const candRes = await pool.query(
        `INSERT INTO candidate_notifications (candidate_id, type, title, message, link)
         SELECT id, 'ADMIN_ANNOUNCEMENT', $1, $2, '/candidate/notifications'
           FROM candidates`,
        [title, message]
      ).catch(() => ({ rowCount: 0 }));
      candidateSent = candRes.rowCount || 0;
    }

    await logAudit(pool, {
      user: req.user,
      actorRole: req.user.role,
      action: 'ADMIN_BROADCAST_SENT',
      entityType: 'platform',
      reason: title,
      details: { audience, companySent, candidateSent },
      ipAddress: req.ip || null,
    });

    return res.status(201).json({
      success: true,
      audience,
      deliveredCount: companySent + candidateSent,
      companySent,
      candidateSent,
    });
  } catch (err) {
    console.error('Admin broadcast error:', err);
    return res.status(500).json({ error: 'Could not send announcement' });
  }
});

module.exports = router;

