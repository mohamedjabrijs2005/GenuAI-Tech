const jwt = require('jsonwebtoken');
const pool = require('../database/pool');
const { getSessionTokenFromRequest } = require('../utils/authCookies');

/**
 * Canonical platform and company roles:
 * - SUPER_ADMIN
 * - VERIFICATION_ADMIN
 * - SUPPORT_ADMIN
 * - COMPANY_OWNER
 * - COMPANY_RECRUITER
 */

/**
 * Middleware: Verify JWT (from Authorization header or HttpOnly session cookie)
 * and attach user + company to request.
 * Never trusts company_id or role from request body/query.
 */
async function authenticate(req, res, next) {
  try {
    const { token, source } = getSessionTokenFromRequest(req);
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized: No token provided' });
    }

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
    }
    req.authSource = source;

    let user = null;
    let companyMembership = null;

    try {
      const userResult = await pool.query(
        'SELECT id, email, first_name, last_name, role, is_active, email_verified, token_version, created_at FROM users WHERE id = $1',
        [payload.userId]
      );
      if (userResult.rowCount > 0) {
        user = userResult.rows[0];
        const memberResult = await pool.query(
          `SELECT cm.company_id, cm.member_role, COALESCE(cm.is_active, TRUE) AS is_active, c.name AS company_name, c.verification_status, c.suspended_at
           FROM company_members cm
           JOIN companies c ON c.id = cm.company_id
           WHERE cm.user_id = $1
           LIMIT 1`,
          [user.id]
        );
        companyMembership = memberResult.rowCount > 0 ? memberResult.rows[0] : null;
      }
    } catch (dbErr) {
      console.error('Auth DB lookup failed:', dbErr.message);
      return res.status(503).json({ error: 'Authentication service unavailable. Try again shortly.' });
    }

    if (!user) {
      return res.status(401).json({ error: 'Unauthorized: User not found' });
    }

    // Enforce account active status
    if (user.is_active === false) {
      return res.status(403).json({ error: 'Account has been disabled. Please contact support.' });
    }

    // Enforce session invalidation: require valid integer tokenVersion matching user.token_version
    if (!Number.isInteger(payload.tokenVersion) || payload.tokenVersion !== user.token_version) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    req.user = user;
    req.companyMembership = companyMembership;

    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

/**
 * Middleware: Ensure the user belongs to a company.
 * Must be used after authenticate().
 */
function requireCompany(req, res, next) {
  if (!req.companyMembership) {
    return res.status(403).json({ error: 'Forbidden: No company membership found' });
  }
  if (req.companyMembership.is_active === false) {
    return res.status(403).json({
      error: 'Forbidden: Your company team membership has been deactivated.',
      code: 'MEMBER_DEACTIVATED',
    });
  }
  if (req.companyMembership.verification_status === 'SUSPENDED') {
    return res.status(403).json({
      error: 'Forbidden: Company account is suspended. Contact platform administration.',
      code: 'COMPANY_SUSPENDED',
    });
  }
  next();
}

/**
 * Middleware: Ensure the company is APPROVED before allowing certain actions.
 */
function requireApprovedCompany(req, res, next) {
  if (!req.companyMembership) {
    return res.status(403).json({ error: 'Forbidden: No company membership found' });
  }
  const status = req.companyMembership.verification_status;
  if (status !== 'APPROVED') {
    return res.status(403).json({
      error: `Forbidden: Company verification status is ${status}. Only APPROVED companies can perform this action.`,
      verificationStatus: status,
    });
  }
  next();
}

/**
 * Middleware: Role-based access control (RBAC).
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const userRole = (req.user.role || '').toUpperCase();
    const memberRole = (req.companyMembership?.member_role || '').toUpperCase();

    // Map legacy role aliases
    const normalizedAllowed = allowedRoles.map(r => r.toUpperCase());
    if (normalizedAllowed.includes('GENUAI_ADMIN') || normalizedAllowed.includes('SUPER_ADMIN')) {
      normalizedAllowed.push('SUPER_ADMIN', 'VERIFICATION_ADMIN', 'SUPPORT_ADMIN', 'GENUAI_ADMIN');
    }
    if (normalizedAllowed.includes('COMPANY_ADMIN') || normalizedAllowed.includes('COMPANY_OWNER')) {
      normalizedAllowed.push('COMPANY_OWNER', 'COMPANY_ADMIN', 'ADMIN');
    }
    if (normalizedAllowed.includes('COMPANY_RECRUITER')) {
      normalizedAllowed.push('COMPANY_RECRUITER', 'RECRUITER', 'COMPANY_OWNER', 'COMPANY_ADMIN', 'ADMIN');
    }

    const effectiveRoles = [userRole, memberRole].filter(Boolean);
    const isAllowed = effectiveRoles.some((r) => normalizedAllowed.includes(r));
    if (!isAllowed) {
      return res.status(403).json({ error: `Forbidden: Requires one of [${allowedRoles.join(', ')}]` });
    }
    next();
  };
}

/**
 * Middleware: Platform governance admin check.
 * Allows SUPER_ADMIN, VERIFICATION_ADMIN, SUPPORT_ADMIN, genuai_admin.
 */
function requireGenuAIAdmin(req, res, next) {
  const role = (req.user?.role || '').toUpperCase();
  const allowedAdminRoles = ['SUPER_ADMIN', 'VERIFICATION_ADMIN', 'SUPPORT_ADMIN', 'GENUAI_ADMIN'];
  if (!allowedAdminRoles.includes(role)) {
    return res.status(403).json({ error: 'Forbidden: Requires GenuAI Platform Admin privilege' });
  }
  next();
}

/**
 * Middleware: Ensure the authenticated user is a candidate and resolve req.candidateId.
 * Must be used after authenticate().
 */
async function requireCandidate(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const role = (req.user.role || '').toUpperCase();
  if (role !== 'CANDIDATE' && role !== 'APPLICANT' && role !== 'USER') {
    return res.status(403).json({ error: 'Forbidden: Requires Candidate account.' });
  }
  try {
    const existing = await pool.query(
      'SELECT id FROM candidates WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [req.user.email]
    );
    if (existing.rowCount > 0) {
      req.candidateId = existing.rows[0].id;
      req.user.candidate_id = existing.rows[0].id;
    } else {
      const created = await pool.query(
        `INSERT INTO candidates (first_name, last_name, email, phone, location)
         VALUES ($1, $2, $3, '—', 'Global')
         ON CONFLICT (email) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [req.user.first_name || 'Candidate', req.user.last_name || 'User', req.user.email]
      );
      req.candidateId = created.rows[0].id;
      req.user.candidate_id = created.rows[0].id;
    }
    return next();
  } catch (err) {
    console.error('Candidate lookup failed:', err.message);
    return res.status(503).json({ error: 'Candidate profile service unavailable.' });
  }
}

module.exports = {
  authenticate,
  requireCompany,
  requireApprovedCompany,
  requireCandidate,
  requireRole,
  requireGenuAIAdmin,
};
