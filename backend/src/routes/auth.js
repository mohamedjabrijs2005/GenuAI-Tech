const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { body, validationResult } = require('express-validator');
const pool = require('../database/pool');
const { authenticate } = require('../middleware/auth');
const { loginLimiter, registerLimiter, forgotPasswordLimiter, resetPasswordLimiter } = require('../middleware/rateLimiter');
const {
  sendEmail,
  sendEmailVerification,
  sendPasswordResetEmail,
  sendPasswordResetConfirmationEmail,
  emailVerificationTemplate,
  passwordResetTemplate,
} = require('../services/email');
const { OAuth2Client } = require('google-auth-library');
const {
  issueAuthCookies,
  ensureCsrfCookie,
  clearAuthCookies,
  shouldOmitBodyToken,
  sanitizeRedirectPath,
  getSessionTokenFromRequest,
} = require('../utils/authCookies');

const router = express.Router();
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

function getJwtSecret() {
  const secret = (process.env.JWT_SECRET || '').trim();
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is required.');
  }
  if (process.env.NODE_ENV === 'production' && secret.length < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 characters in production.');
  }
  return secret;
}

if (process.env.NODE_ENV === 'production') {
  getJwtSecret();
}

function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function generateToken(userId, user = {}, options = {}) {
  return signToken({ id: userId, token_version: user.token_version || user.tokenVersion || 1 }, options);
}

function signToken(user, { rememberMe = false } = {}) {
  const userId = typeof user === 'object' && user ? user.id : user;
  const tokenVersion = typeof user === 'object' && user ? (user.token_version || 1) : 1;
  const expiresIn = rememberMe === true
    ? (process.env.JWT_EXPIRES_IN || '7d')
    : (process.env.SESSION_JWT_EXPIRES_IN || '12h');
  return jwt.sign({ userId, tokenVersion }, getJwtSecret(), { expiresIn });
}

function sendAuthPayload(res, req, statusCode, { token, rememberMe = false, ...rest }) {
  const { csrfToken } = issueAuthCookies(res, req, token, null, { rememberMe: rememberMe === true });
  const body = { ...rest, csrfToken };
  if (!shouldOmitBodyToken(req)) {
    body.token = token;
  }
  return res.status(statusCode).json(body);
}

// ============================================================
// GET /api/auth/csrf
// Issue or return the double-submit CSRF token cookie
// ============================================================
router.get('/csrf', (req, res) => {
  const csrfToken = ensureCsrfCookie(res, req);
  return res.json({ csrfToken });
});

// ============================================================
// POST /api/auth/logout
// Revoke active server-side tokens (token_version++) and clear auth cookies
// ============================================================
router.post('/logout', async (req, res) => {
  try {
    const { token } = getSessionTokenFromRequest(req);
    if (token) {
      const decoded = jwt.verify(token, getJwtSecret());
      if (decoded?.userId && Number.isInteger(decoded.tokenVersion)) {
        await pool.query(
          'UPDATE users SET token_version = token_version + 1 WHERE id = $1 AND token_version = $2',
          [decoded.userId, decoded.tokenVersion]
        );
      }
    }
  } catch (_) {
    // Always clear cookies cleanly even if the token is missing, expired, or invalid.
  } finally {
    clearAuthCookies(res, req);
  }
  return res.json({ success: true, message: 'Signed out successfully' });
});


// ============================================================
// POST /api/auth/register
// Register a new user and create their company with PENDING_VERIFICATION
// ============================================================
router.post(
  '/register',
  registerLimiter,
  [
    body('firstName').trim().notEmpty().withMessage('First name is required'),
    body('lastName').trim().notEmpty().withMessage('Last name is required'),
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
    body('companyName').trim().notEmpty().withMessage('Company name is required'),
    body('website').optional().trim(),
    body('industry').optional().trim(),
    body('description').optional().trim(),
    body('location').optional().trim(),
    body('phone').optional().trim(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const {
      firstName,
      lastName,
      email,
      password,
      companyName,
      website,
      industry,
      description,
      location,
      phone,
      role: requestedRole,
      termsAccepted,
    } = req.body;

    if (termsAccepted !== true) {
      return res.status(400).json({ error: 'You must accept the Terms of Service and Privacy Policy to create an account.' });
    }

    let client;
    try {
      client = await pool.connect();
    } catch (connErr) {
      console.error('DB connection failed in register:', connErr.message);
      return res.status(503).json({ error: 'Database unavailable. Check your connection and try again.' });
    }

    try {
      await client.query('BEGIN');

      const normalizedEmail = String(email || '').trim().toLowerCase();

      // 1. Free up expired, never-verified sign-ups (same email, any case)
      await client.query(
        `DELETE FROM users
         WHERE LOWER(email) = $1
           AND email_verified = FALSE
           AND email_verification_expires < NOW()
           AND NOT EXISTS (SELECT 1 FROM role_blueprint_approval rba WHERE rba.approved_by = users.id)`,
        [normalizedEmail]
      );

      // 2. Block only if a verified account exists
      const existing = await client.query(
        'SELECT id FROM users WHERE LOWER(email) = $1 AND email_verified = TRUE LIMIT 1',
        [normalizedEmail]
      );
      if (existing.rowCount > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: 'This email is already registered. Log in or contact support.',
        });
      }

      // Hash password
      const passwordHash = await bcrypt.hash(password, 12);

      // Public registration allows only CANDIDATE and COMPANY_OWNER (never admin roles)
      const normalizedReqRole = String(requestedRole || '').trim().toUpperCase();
      const isCandidate = normalizedReqRole === 'CANDIDATE' || companyName === 'Candidate Workspace' || !companyName;
      const userRole = isCandidate ? 'CANDIDATE' : 'COMPANY_OWNER';

      // Generate email verification token (store hash in DB, send raw token in email)
      const rawVerificationToken = crypto.randomBytes(32).toString('hex');
      const hashedVerificationToken = hashToken(rawVerificationToken);
      const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h

      // Create user
      const userResult = await client.query(
        `INSERT INTO users (email, password_hash, first_name, last_name, role, email_verified, email_verification_token, email_verification_expires)
         VALUES ($1, $2, $3, $4, $5, FALSE, $6, $7)
         RETURNING id, email, first_name, last_name, role, token_version`,
        [normalizedEmail, passwordHash, firstName, lastName, userRole, hashedVerificationToken, verificationExpires]
      );
      const user = userResult.rows[0];

      // Record the Terms and Privacy Policy agreement (DPDP evidence of consent)
      await client.query(
        `INSERT INTO consent_records (user_id, consent_type, granted, policy_version, ip_address, user_agent)
         VALUES ($1, 'terms_privacy', TRUE, '1.0', $2, $3)`,
        [user.id, req.ip || null, (req.headers['user-agent'] || '').slice(0, 500) || null]
      );

      let companyData = null;

      if (isCandidate) {
        // Create candidate profile record if candidates table exists
        try {
          await client.query(
            `INSERT INTO candidates (first_name, last_name, email, phone, location)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (email) DO NOTHING`,
            [firstName, lastName, email, phone || '—', location || 'Global']
          );
        } catch (candErr) {
          console.warn('Candidate profile creation note:', candErr.message);
        }
      } else {
        // Create company with canonical PENDING_VERIFICATION status
        const companyResult = await client.query(
          `INSERT INTO companies (name, official_email, website, industry, description, location, hiring_contact_name, hiring_contact_email, hiring_contact_phone, verification_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING_VERIFICATION')
           RETURNING id, name, verification_status, created_at`,
          [
            companyName,
            email,
            website || null,
            industry || 'Technology',
            description || null,
            location || 'Global',
            `${firstName} ${lastName}`,
            email,
            phone || null,
          ]
        );
        const company = companyResult.rows[0];

        // Create membership linking owner to company
        await client.query(
          `INSERT INTO company_members (company_id, user_id, member_role)
           VALUES ($1, $2, 'COMPANY_OWNER')`,
          [company.id, user.id]
        );

        // Record registration in audit_logs
        try {
          await client.query(
            `INSERT INTO audit_logs (company_id, actor_user_id, actor_role, action, entity_type, entity_id, new_status, reason, metadata, ip_address)
             VALUES ($1, $2, 'COMPANY_OWNER', 'COMPANY_REGISTERED', 'Company', $3, 'PENDING_VERIFICATION', 'Initial registration submitted', $4, $5)`,
            [
              company.id,
              user.id,
              company.id,
              JSON.stringify({ companyName, email, contact: `${firstName} ${lastName}` }),
              req.ip || null,
            ]
          );
        } catch (_) {}

        companyData = {
          id: company.id,
          name: company.name,
          verificationStatus: company.verification_status,
          createdAt: company.created_at,
        };
      }

      await client.query('COMMIT');

      // Send verification email (async, don't block response)
      const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
      const verifyUrl = `${frontendUrl}/verify-email?token=${rawVerificationToken}`;
      sendEmail({
        to: email,
        toName: `${firstName} ${lastName}`,
        subject: 'Verify your GenuAI Technologies account',
        html: emailVerificationTemplate(`${firstName}`, verifyUrl),
        templateName: 'email_verification',
      }).catch(err => console.warn('Verification email send note:', err.message));

      // Issue JWT in HttpOnly cookie (and JSON body only for non-cookie API clients)
      const token = signToken(user);

      return sendAuthPayload(res, req, 201, {
        token,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
          role: user.role,
        },
        company: companyData,
      });
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      if (err.code === '23505') {
        return res.status(409).json({
          error: 'This email is already registered. Log in or contact support.',
        });
      }
      console.error('Register error:', err);
      return res.status(500).json({ error: 'Registration failed' });
    } finally {
      try { client.release(); } catch (_) {}
    }
  }
);

// ============================================================
// POST /api/auth/login
// Verify credentials and return active user & company membership
// ============================================================
router.post(
  '/login',
  loginLimiter,
  [
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
    body('password').notEmpty().withMessage('Password is required'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { email, password } = req.body;

    try {
      const userResult = await pool.query(
        'SELECT id, email, password_hash, first_name, last_name, role, is_active, email_verified, token_version FROM users WHERE email = $1',
        [email]
      );

      if (userResult.rowCount === 0) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const user = userResult.rows[0];

      // Enforce account active status
      if (user.is_active === false) {
        return res.status(403).json({ error: 'Account has been disabled. Please contact support.' });
      }

      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      // Get company membership
    // Tab check: the sign-in tab must match the account type (server-enforced).
    const tabPersona = String(req.body?.persona || '').toLowerCase();
    if (tabPersona) {
      const r = String(user.role || '').toUpperCase();
      const isCand = ['CANDIDATE', 'APPLICANT', 'USER'].includes(r);
      const isAdmin = ['SUPER_ADMIN', 'VERIFICATION_ADMIN', 'SUPPORT_ADMIN', 'GENUAI_ADMIN'].includes(r);
      const wrong =
        (tabPersona === 'candidate' && !isCand && 'This is not a candidate account. Use the Company or Admin tab.') ||
        (tabPersona === 'company' && isCand && 'This is a candidate account. Switch to the Candidate tab to sign in.') ||
        (tabPersona === 'company' && isAdmin && 'This is an admin account. Switch to the Admin tab to sign in.') ||
        (tabPersona === 'admin' && !isAdmin && 'This is not an admin account. Use the Candidate or Company tab.');
      if (wrong) return res.status(403).json({ error: wrong, code: 'WRONG_TAB' });
    }

      const memberResult = await pool.query(
        `SELECT cm.company_id, cm.member_role, c.name as company_name, c.verification_status, c.suspended_at, c.onboarding_submitted
         FROM company_members cm
         JOIN companies c ON c.id = cm.company_id
         WHERE cm.user_id = $1
         LIMIT 1`,
        [user.id]
      );

      const rememberMe = req.body?.rememberMe === true;
      const token = signToken(user, { rememberMe });

      const companyData = memberResult.rowCount > 0 ? {
        id: memberResult.rows[0].company_id,
        name: memberResult.rows[0].company_name,
        verificationStatus: memberResult.rows[0].verification_status,
        isSuspended: memberResult.rows[0].verification_status === 'SUSPENDED' || !!memberResult.rows[0].suspended_at,
        onboardingSubmitted: memberResult.rows[0].onboarding_submitted === true,
      } : null;

      // Log login event in audit_logs
      try {
        await pool.query(
          `INSERT INTO audit_logs (company_id, actor_user_id, actor_role, action, entity_type, entity_id, metadata, ip_address)
           VALUES ($1, $2, $3, 'USER_LOGIN', 'User', $4, $5, $6)`,
          [
            companyData?.id || null,
            user.id,
            user.role,
            user.id,
            JSON.stringify({ email: user.email, role: user.role }),
            req.ip || null,
          ]
        );
      } catch (logErr) {
        console.warn('Audit log write error on login:', logErr.message);
      }

      // Get candidate onboarding status if this is a candidate
      let candidateOnboardingSubmitted = false;
      const roleUpper = (user.role || '').toUpperCase();
      if (roleUpper === 'CANDIDATE' || roleUpper === 'APPLICANT' || roleUpper === 'USER') {
        try {
          const candRes = await pool.query(
            'SELECT onboarding_submitted FROM candidates WHERE LOWER(email) = LOWER($1)',
            [user.email]
          );
          if (candRes.rowCount > 0) {
            candidateOnboardingSubmitted = candRes.rows[0].onboarding_submitted === true;
          } else {
            await pool.query(
              `INSERT INTO candidates (first_name, last_name, email, phone, location)
               VALUES ($1, $2, $3, '—', 'Global')
               ON CONFLICT (email) DO NOTHING`,
              [user.first_name || 'Candidate', user.last_name || 'User', user.email]
            );
            candidateOnboardingSubmitted = false;
          }
        } catch (_) {}
      }

      return sendAuthPayload(res, req, 200, {
        token,
        rememberMe,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
          role: user.role,
          emailVerified: user.email_verified,
        },
        company: companyData,
        candidateOnboardingSubmitted,
      });
    } catch (err) {
      console.error('Login error:', err);
      return res.status(500).json({ error: 'Login failed. Please try again.' });
    }
  }
);

// ============================================================
// GET /api/auth/me
// Get current authenticated user + company state
// ============================================================
router.get('/me', authenticate, async (req, res) => {
  try {
    let memberResult;
    try {
      memberResult = await pool.query(
        `SELECT cm.company_id, cm.member_role, c.name as company_name, c.verification_status, c.suspended_at, c.onboarding_submitted
         FROM company_members cm
         JOIN companies c ON c.id = cm.company_id
         WHERE cm.user_id = $1
         LIMIT 1`,
        [req.user.id]
      );
    } catch (dbErr) {
      console.error('Company lookup failed in /me:', dbErr.message);
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    // Get candidate onboarding status
    let candidateOnboardingSubmitted = false;
    const roleUpper = (req.user?.role || '').toUpperCase();
    if (roleUpper === 'CANDIDATE' || roleUpper === 'APPLICANT' || roleUpper === 'USER') {
      try {
        const candRes = await pool.query(
          'SELECT onboarding_submitted FROM candidates WHERE LOWER(email) = LOWER($1)',
          [req.user.email]
        );
        if (candRes.rowCount > 0) {
          candidateOnboardingSubmitted = candRes.rows[0].onboarding_submitted === true;
        } else {
          await pool.query(
            `INSERT INTO candidates (first_name, last_name, email, phone, location)
             VALUES ($1, $2, $3, '—', 'Global')
             ON CONFLICT (email) DO NOTHING`,
            [req.user.first_name || 'Candidate', req.user.last_name || 'User', req.user.email]
          );
          candidateOnboardingSubmitted = false;
        }
      } catch (_) {}
    }

    const csrfToken = ensureCsrfCookie(res, req);
    return res.json({
      csrfToken,
      user: {
        id: req.user.id,
        email: req.user.email,
        firstName: req.user.first_name,
        lastName: req.user.last_name,
        role: req.user.role,
        emailVerified: req.user.email_verified,
      },
      company: memberResult.rowCount > 0 ? {
        id: memberResult.rows[0].company_id,
        name: memberResult.rows[0].company_name,
        verificationStatus: memberResult.rows[0].verification_status,
        isSuspended: memberResult.rows[0].verification_status === 'SUSPENDED' || !!memberResult.rows[0].suspended_at,
        onboardingSubmitted: memberResult.rows[0].onboarding_submitted === true,
      } : null,
      candidateOnboardingSubmitted,
    });
  } catch (err) {
    console.error('Me error:', err);
    return res.status(500).json({ error: 'Failed to fetch user' });
  }
});

// ============================================================
// ============================================================
// POST /api/auth/verify-email
// Verify user email via token (compares against sha256 hash or legacy raw)
// ============================================================
router.post('/verify-email', async (req, res) => {
  const { token } = req.body;
  if (!token) {
    return res.status(400).json({ error: 'Verification token is required' });
  }

  try {
    const hashedToken = hashToken(token);
    const result = await pool.query(
      `UPDATE users
       SET email_verified = TRUE, email_verification_token = NULL, email_verification_expires = NULL
       WHERE email_verification_token = $1 AND email_verification_expires > NOW() AND email_verified = FALSE
       RETURNING id, email, first_name`,
      [hashedToken]
    );

    if (result.rowCount === 0) {
      return res.status(400).json({ error: 'Invalid or expired verification token' });
    }

    return res.json({ success: true, message: 'Email verified successfully' });
  } catch (err) {
    console.error('Email verification error:', err);
    return res.status(500).json({ error: 'Verification failed' });
  }
});

// ============================================================
// POST /api/auth/resend-verification
// Resend email verification token
// ============================================================
router.post('/resend-verification', authenticate, async (req, res) => {
  try {
    if (req.user.email_verified) {
      return res.json({ message: 'Email is already verified' });
    }

    const rawVerificationToken = crypto.randomBytes(32).toString('hex');
    const hashedVerificationToken = hashToken(rawVerificationToken);
    const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await pool.query(
      `UPDATE users SET email_verification_token = $1, email_verification_expires = $2 WHERE id = $3`,
      [hashedVerificationToken, verificationExpires, req.user.id]
    );

    const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const verifyUrl = `${frontendUrl}/verify-email?token=${rawVerificationToken}`;

    await sendEmail({
      to: req.user.email,
      toName: `${req.user.first_name} ${req.user.last_name}`,
      subject: 'Verify your GenuAI Technologies account',
      html: emailVerificationTemplate(req.user.first_name, verifyUrl),
      templateName: 'email_verification',
    });

    return res.json({ success: true, message: 'Verification email sent' });
  } catch (err) {
    console.error('Resend verification error:', err);
    return res.status(500).json({ error: 'Failed to resend verification email' });
  }
});

// ============================================================
// POST /api/auth/forgot-password
// Generate password reset token (stored as SHA-256 hash) and send email
// ============================================================
router.post(
  '/forgot-password',
  forgotPasswordLimiter,
  [
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { email } = req.body;

    try {
      // Always return success to prevent email enumeration
      const userResult = await pool.query(
        'SELECT id, email, first_name, last_name, is_active FROM users WHERE email = $1',
        [email]
      );

      if (userResult.rowCount > 0 && userResult.rows[0].is_active !== false) {
        const user = userResult.rows[0];
        const rawResetToken = crypto.randomBytes(32).toString('hex');
        const hashedResetToken = hashToken(rawResetToken);
        const resetExpires = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

        await pool.query(
          `UPDATE users SET password_reset_token = $1, password_reset_expires = $2 WHERE id = $3`,
          [hashedResetToken, resetExpires, user.id]
        );

        const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
        const resetUrl = `${frontendUrl}/reset-password?token=${rawResetToken}`;

        sendPasswordResetEmail({
          to: user.email,
          name: `${user.first_name} ${user.last_name}`.trim() || user.first_name,
          resetUrl,
        }).catch(err => console.warn('Password reset email note:', err.message));
      }

      // Always return generic success (prevents email enumeration)
      return res.json({ success: true, message: 'If an account with that email exists, a password reset link has been sent.' });
    } catch (err) {
      console.error('Forgot password error:', err);
      return res.status(500).json({ error: 'Failed to process password reset request' });
    }
  }
);

// ============================================================
// POST /api/auth/reset-password
// Validate reset token, update password, and invalidate existing sessions
// ============================================================
router.post(
  '/reset-password',
  resetPasswordLimiter,
  [
    body('token').notEmpty().withMessage('Reset token is required'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { token, password } = req.body;

    try {
      const passwordHash = await bcrypt.hash(password, 12);
      const hashedToken = hashToken(token);

      // Invalidate existing sessions by incrementing token_version
      const result = await pool.query(
        `UPDATE users
         SET password_hash = $1, password_reset_token = NULL, password_reset_expires = NULL, token_version = token_version + 1
         WHERE password_reset_token = $2 AND password_reset_expires > NOW() AND is_active = TRUE
         RETURNING id, email, first_name, last_name`,
        [passwordHash, hashedToken]
      );

      if (result.rowCount === 0) {
        return res.status(400).json({ error: 'Invalid or expired reset token' });
      }

      const updatedUser = result.rows[0];

      // Send password reset confirmation email
      sendPasswordResetConfirmationEmail({
        to: updatedUser.email,
        name: `${updatedUser.first_name || ''} ${updatedUser.last_name || ''}`.trim() || updatedUser.first_name || 'Member',
      }).catch(err => console.warn('Password reset confirmation email note:', err.message));

      return res.json({ success: true, message: 'Password has been reset successfully. Please log in with your new password.' });
    } catch (err) {
      console.error('Reset password error:', err);
      return res.status(500).json({ error: 'Password reset failed' });
    }
  }
);

// ============================================================
// POST /api/auth/change-password
// Authenticated user changes their own password and invalidates other sessions
// ============================================================
router.post(
  '/change-password',
  resetPasswordLimiter,
  authenticate,
  [
    body('currentPassword').notEmpty().withMessage('Current password is required'),
    body('newPassword').isLength({ min: 8 }).withMessage('New password must be at least 8 characters'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { currentPassword, newPassword } = req.body;

    try {
      const userResult = await pool.query(
        'SELECT id, password_hash FROM users WHERE id = $1',
        [req.user.id]
      );

      if (userResult.rowCount === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      const valid = await bcrypt.compare(currentPassword, userResult.rows[0].password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Current password is incorrect' });
      }

      const newHash = await bcrypt.hash(newPassword, 12);
      const updateResult = await pool.query(
        'UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2 RETURNING token_version',
        [newHash, req.user.id]
      );
      const updatedVersion = updateResult.rows[0].token_version;
      const newToken = signToken({ id: req.user.id, token_version: updatedVersion });

      return sendAuthPayload(res, req, 200, {
        success: true,
        message: 'Password changed successfully. All other sessions have been logged out.',
        token: newToken,
      });
    } catch (err) {
      console.error('Change password error:', err);
      return res.status(500).json({ error: 'Password change failed' });
    }
  }
);

// ============================================================
// Google OAuth 2.0 Web Client Setup
// ============================================================
function getGoogleOAuth2WebClient(req) {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const requestOrigin = req ? `${req.protocol}://${req.get('host')}` : '';
  const redirectUri = (
    process.env.GOOGLE_CALLBACK_URL ||
    `${requestOrigin || process.env.APP_URL || 'http://localhost:4000'}/api/auth/google/callback`
  ).trim();

  if (!clientId || !clientSecret) {
    return null;
  }

  return new OAuth2Client(clientId, clientSecret, redirectUri);
}

// In-memory fallback state map for environments where oauth_states table is transient
const memoryOAuthStates = new Map();

async function storeOAuthState(state, metadata = {}) {
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  memoryOAuthStates.set(state, { ...metadata, expiresAt });
  try {
    await pool.query(
      `INSERT INTO oauth_states (state, return_to, role, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (state) DO UPDATE SET return_to = EXCLUDED.return_to, role = EXCLUDED.role, expires_at = EXCLUDED.expires_at`,
      [state, metadata.returnTo || null, metadata.role || null, expiresAt]
    );
  } catch (_) {}
}

async function verifyAndConsumeOAuthState(state) {
  if (!state) return null;

  // 1. Try DB first
  try {
    const res = await pool.query(
      `DELETE FROM oauth_states WHERE state = $1 AND expires_at > NOW() RETURNING return_to, role`,
      [state]
    );
    if (res.rowCount > 0) {
      const mem = memoryOAuthStates.get(state);
      memoryOAuthStates.delete(state);
      return { ...res.rows[0], termsAccepted: mem?.termsAccepted === true };
    }
  } catch (_) {}

  // 2. Try in-memory fallback
  if (memoryOAuthStates.has(state)) {
    const item = memoryOAuthStates.get(state);
    memoryOAuthStates.delete(state);
    if (item.expiresAt > new Date()) {
      return item;
    }
  }

  return null;
}

// ============================================================
// GET /api/auth/google
// Initiate Google OAuth 2.0 redirect flow
// Query params: role (CANDIDATE | COMPANY | COLLEGE), returnTo
// ============================================================
router.get('/google', loginLimiter, async (req, res) => {
  const client = getGoogleOAuth2WebClient(req);
  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');

  if (!client) {
    return res.redirect(`${frontendUrl}/login?error=${encodeURIComponent('Google OAuth 2.0 is not configured on this server.')}`);
  }

  try {
    const rawRole = (req.query.role || '').toString().toUpperCase();
    const validRoles = ['CANDIDATE', 'COMPANY', 'COMPANY_OWNER', 'COLLEGE'];
    const selectedRole = validRoles.includes(rawRole) ? rawRole : null;
    const returnTo = sanitizeRedirectPath(
      req.query.returnTo ? String(req.query.returnTo) : (req.query.role ? `/login?role=${encodeURIComponent(String(req.query.role))}` : '/login'),
      '/login'
    );

    const state = crypto.randomBytes(32).toString('hex');
    const termsAccepted = String(req.query.termsAccepted || '').toLowerCase() === 'true';
    await storeOAuthState(state, { role: selectedRole, returnTo, termsAccepted });

    const authorizeUrl = client.generateAuthUrl({
      access_type: 'offline',
      scope: [
        'https://www.googleapis.com/auth/userinfo.profile',
        'https://www.googleapis.com/auth/userinfo.email',
      ],
      state,
      prompt: 'select_account',
    });

    return res.redirect(authorizeUrl);
  } catch (err) {
    console.error('Google OAuth init error:', err);
    return res.redirect(`${frontendUrl}/login?error=${encodeURIComponent('Failed to initiate Google authentication.')}`);
  }
});

// ============================================================
// Helper: Resolve or Create GenuAI user from verified Google profile
// Used by both authorization-code callback and one-tap POST /api/auth/google
// ============================================================
async function resolveOrCreateGoogleUser({ googleId, email, firstName, lastName, profilePicture, requestedRole, organizationName, ipAddress = null, userAgent = null, allowNewUser = false }) {
  const normalizedEmail = email.trim().toLowerCase();

  // 1. First: Check if linked by provider_id
  let userResult = await pool.query(
    `SELECT id, email, first_name, last_name, role, is_active, email_verified, auth_provider, provider_id, token_version
     FROM users
     WHERE auth_provider = 'google' AND provider_id = $1`,
    [googleId]
  );

  let user = null;
  let companyData = null;
  let collegeData = null;
  let isNewUser = false;

  if (userResult.rowCount > 0) {
    user = userResult.rows[0];

    if (user.is_active === false) {
      throw new Error('ACCOUNT_DISABLED');
    }

    const roleUpper = (user.role || '').toUpperCase();
    const isAdminRole = ['SUPER_ADMIN', 'VERIFICATION_ADMIN', 'SUPPORT_ADMIN', 'GENUAI_ADMIN'].includes(roleUpper);
    if (isAdminRole) {
      throw new Error('ADMIN_OAUTH_PROHIBITED');
    }
  } else {
    // 2. Second: Check if user exists by email
    const emailResult = await pool.query(
      `SELECT id, email, first_name, last_name, role, is_active, email_verified, auth_provider, provider_id, token_version
       FROM users
       WHERE LOWER(email) = $1`,
      [normalizedEmail]
    );

    if (emailResult.rowCount > 0) {
      user = emailResult.rows[0];

      if (user.is_active === false) {
        throw new Error('ACCOUNT_DISABLED');
      }

      const roleUpper = (user.role || '').toUpperCase();
      const isAdminRole = ['SUPER_ADMIN', 'VERIFICATION_ADMIN', 'SUPPORT_ADMIN', 'GENUAI_ADMIN'].includes(roleUpper);
      if (isAdminRole) {
        throw new Error('ADMIN_OAUTH_PROHIBITED');
      }

      // If already linked to a different google sub, reject
      if (user.auth_provider === 'google' && user.provider_id && user.provider_id !== googleId) {
        throw new Error('GOOGLE_IDENTITY_MISMATCH');
      }

      // Explicit link
      await pool.query(
        `UPDATE users SET auth_provider = 'google', provider_id = $1, email_verified = TRUE WHERE id = $2`,
        [googleId, user.id]
      );
      user.auth_provider = 'google';
      user.provider_id = googleId;
      user.email_verified = true;
    } else {
      // 3. New user creation (must be explicitly allowed via verified consent flow)
      isNewUser = true;
      if (!allowNewUser) {
        throw new Error('TERMS_ACCEPTANCE_REQUIRED');
      }
      const normalizedRole = (requestedRole || 'CANDIDATE').toUpperCase();
      let targetRole = 'CANDIDATE';
      if (normalizedRole === 'COMPANY' || normalizedRole === 'COMPANY_OWNER') targetRole = 'COMPANY_OWNER';
      else if (normalizedRole === 'COLLEGE') targetRole = 'COLLEGE';

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const insertUser = await client.query(
          `INSERT INTO users (email, password_hash, first_name, last_name, role, email_verified, auth_provider, provider_id)
           VALUES ($1, 'OAUTH_GOOGLE_USER', $2, $3, $4, TRUE, 'google', $5)
           RETURNING id, email, first_name, last_name, role, token_version`,
          [normalizedEmail, firstName || 'Google', lastName || 'User', targetRole, googleId]
        );
        user = insertUser.rows[0];
        await client.query(
          `INSERT INTO consent_records (user_id, consent_type, granted, policy_version, ip_address, user_agent)
           VALUES ($1, 'terms_privacy', TRUE, '1.0', $2, $3)`,
          [user.id, ipAddress || null, String(userAgent || '').slice(0, 500) || null]
        );

        // Seed default notification preferences
        try {
          await client.query(
            `INSERT INTO user_notification_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
            [user.id]
          );
        } catch (_) {}

        if (targetRole === 'COMPANY_OWNER') {
          const compResult = await client.query(
            `INSERT INTO companies (name, official_email, verification_status)
             VALUES ($1, $2, 'PENDING_VERIFICATION')
             RETURNING id, name, verification_status, created_at`,
            [organizationName || `${firstName || 'Company'}'s Organization`, normalizedEmail]
          );
          const comp = compResult.rows[0];
          await client.query(
            `INSERT INTO company_members (company_id, user_id, member_role)
             VALUES ($1, $2, 'COMPANY_OWNER')`,
            [comp.id, user.id]
          );
          companyData = {
            id: comp.id,
            name: comp.name,
            verificationStatus: comp.verification_status,
            createdAt: comp.created_at,
          };
        } else if (targetRole === 'COLLEGE') {
          const colResult = await client.query(
            `INSERT INTO colleges (name, official_email, verification_status)
             VALUES ($1, $2, 'PENDING_VERIFICATION')
             RETURNING id, name, verification_status, created_at`,
            [organizationName || `${firstName || 'College'}'s Institution`, normalizedEmail]
          );
          const col = colResult.rows[0];
          await client.query(
            `INSERT INTO college_members (college_id, user_id, member_role)
             VALUES ($1, $2, 'COLLEGE_ADMIN')`,
            [col.id, user.id]
          );
          collegeData = {
            id: col.id,
            name: col.name,
            verificationStatus: col.verification_status,
          };
        } else {
          await client.query(
            `INSERT INTO candidates (first_name, last_name, email, phone, location)
             VALUES ($1, $2, $3, '—', 'Global')
             ON CONFLICT (email) DO NOTHING`,
            [firstName || 'Google', lastName || 'User', normalizedEmail]
          );
        }

        await client.query('COMMIT');
      } catch (insertErr) {
        await client.query('ROLLBACK');
        throw insertErr;
      } finally {
        client.release();
      }
    }
  }

  // Load company membership if available
  if (!companyData) {
    try {
      const memberResult = await pool.query(
        `SELECT cm.company_id, cm.member_role, c.name as company_name, c.verification_status, c.suspended_at, c.onboarding_submitted
         FROM company_members cm
         JOIN companies c ON c.id = cm.company_id
         WHERE cm.user_id = $1
         LIMIT 1`,
        [user.id]
      );
      if (memberResult.rowCount > 0) {
        companyData = {
          id: memberResult.rows[0].company_id,
          name: memberResult.rows[0].company_name,
          verificationStatus: memberResult.rows[0].verification_status,
          isSuspended: memberResult.rows[0].verification_status === 'SUSPENDED' || !!memberResult.rows[0].suspended_at,
          onboardingSubmitted: memberResult.rows[0].onboarding_submitted === true,
        };
      }
    } catch (_) {}
  }

  // Load college membership if available
  if (!collegeData && user.role === 'COLLEGE') {
    try {
      const colRes = await pool.query(
        `SELECT c.id, c.name, c.verification_status
         FROM college_members cm
         JOIN colleges c ON c.id = cm.college_id
         WHERE cm.user_id = $1
         LIMIT 1`,
        [user.id]
      );
      if (colRes.rowCount > 0) {
        collegeData = {
          id: colRes.rows[0].id,
          name: colRes.rows[0].name,
          verificationStatus: colRes.rows[0].verification_status,
        };
      }
    } catch (_) {}
  }

  return { user, companyData, collegeData, isNewUser };
}

// ============================================================
// GET /api/auth/google/callback
// Handles Google OAuth 2.0 authorization code redirect
// ============================================================
router.get('/google/callback', loginLimiter, async (req, res) => {
  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const { code, state, error: googleError } = req.query;

  // 1. Handle blocked or denied Google consent
  if (googleError || !code) {
    const errorMsg = googleError === 'access_denied'
      ? 'Google Sign-In was cancelled or access was denied.'
      : (googleError ? `Google authentication failed: ${googleError}` : 'Missing authorization code from Google.');
    return res.redirect(`${frontendUrl}/login?error=${encodeURIComponent(errorMsg)}`);
  }

  // 2. Validate OAuth state parameter against stored state (CSRF protection)
  const storedState = await verifyAndConsumeOAuthState(state);
  if (!storedState) {
    return res.redirect(`${frontendUrl}/login?error=${encodeURIComponent('Invalid or expired OAuth state parameter. Please try signing in again.')}`);
  }

  const client = getGoogleOAuth2WebClient(req);
  if (!client) {
    return res.redirect(`${frontendUrl}/login?error=${encodeURIComponent('Google OAuth is not configured on this server.')}`);
  }

  try {
    // 3. Exchange authorization code for tokens
    const { tokens } = await client.getToken(code.toString());
    client.setCredentials(tokens);

    // 4. Fetch Google profile using access token
    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();

    if (!payload || !payload.email) {
      return res.redirect(`${frontendUrl}/login?error=${encodeURIComponent('Google account has no associated email address.')}`);
    }

    // 5. Enforce verified email account
    if (payload.email_verified !== true) {
      return res.redirect(`${frontendUrl}/login?error=${encodeURIComponent('Your Google account email has not been verified by Google.')}`);
    }

    const { email, sub: googleId, given_name: firstName, family_name: lastName, picture } = payload;

    // 6. Resolve or create user with role (Google OAuth redirect requires consent acceptance for new accounts)
    const requestedRole = storedState.role || 'CANDIDATE';
    const { user, companyData, collegeData, isNewUser } = await resolveOrCreateGoogleUser({
      googleId,
      email,
      firstName,
      lastName,
      profilePicture: picture,
      requestedRole,
      ipAddress: req.ip || null,
      userAgent: req.headers['user-agent'] || null,
      allowNewUser: storedState.termsAccepted === true,
    });

    // 7. Create GenuAI JWT session (session-only cookie unless explicitly opted into rememberMe)
    const token = signToken(user, { rememberMe: false });
    issueAuthCookies(res, req, token, null, { rememberMe: false });

    // 8. Redirect user to frontend without tokens or PII in URL query parameters
    let targetPath = '/candidate';
    const roleUpper = (user.role || '').toUpperCase();
    if (roleUpper === 'COMPANY_OWNER' || roleUpper === 'COMPANY') {
      targetPath = companyData?.onboardingSubmitted ? '/company' : '/company/onboarding';
    } else if (roleUpper === 'COLLEGE') {
      targetPath = '/company';
    } else if (isNewUser && !storedState.role) {
      targetPath = '/login?googleSelectRole=true';
    }

    const safeTarget = sanitizeRedirectPath(targetPath, '/candidate');
    return res.redirect(`${frontendUrl}/login?oauth=success&target=${encodeURIComponent(safeTarget)}`);
  } catch (err) {
    console.error('Google OAuth callback error:', err);
    let errMsg = 'Google authentication failed. Please try again.';
    if (err.message === 'ACCOUNT_DISABLED') errMsg = 'This account has been disabled. Please contact support.';
    if (err.message === 'ADMIN_OAUTH_PROHIBITED') errMsg = 'Platform administrative accounts must authenticate via dedicated governance credentials.';
    if (err.message === 'GOOGLE_IDENTITY_MISMATCH') errMsg = 'This email is already associated with a different Google account.';
    if (err.message === 'TERMS_ACCEPTANCE_REQUIRED') errMsg = 'Please switch to Create Account, agree to the Terms of Service & Privacy Policy, and then continue with Google.';

    return res.redirect(`${frontendUrl}/login?error=${encodeURIComponent(errMsg)}`);
  }
});
// ============================================================
// POST /api/auth/google
// Verify Google ID token, find-or-create user, link account, issue JWT
// ============================================================
router.post('/google', loginLimiter, async (req, res) => {
  const { idToken, requestedRole, companyName } = req.body;
  if (!idToken) {
    return res.status(400).json({ error: 'Google ID token is required' });
  }
  if (!process.env.GOOGLE_CLIENT_ID) {
    return res.status(503).json({ error: 'Google Sign-In is not configured on this server.' });
  }

  try {
    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch (verifyErr) {
      console.warn('Google ID token verification failed:', verifyErr.message);
      return res.status(401).json({ error: 'Invalid Google identity token' });
    }

    if (!payload || !payload.email) {
      return res.status(400).json({ error: 'Google token does not contain an email address' });
    }

    // 1. Enforce issuer validation
    const validIssuers = ['accounts.google.com', 'https://accounts.google.com'];
    if (!validIssuers.includes(payload.iss)) {
      return res.status(401).json({ error: 'Untrusted Google identity token issuer.' });
    }

    // 2. Enforce verified email claim
    if (payload.email_verified !== true) {
      return res.status(403).json({ error: 'Google account email has not been verified by Google.' });
    }

    const { email, sub: googleId, given_name: firstName = 'Google', family_name: lastName = 'User' } = payload;
    const normalizedEmail = email.trim().toLowerCase();

    // 1. First: Resolve identity by provider + Google sub
    let userResult = await pool.query(
      `SELECT id, email, first_name, last_name, role, is_active, email_verified, auth_provider, provider_id, token_version
       FROM users
       WHERE auth_provider = 'google' AND provider_id = $1`,
      [googleId]
    );

    let user;
    let companyData = null;

    if (userResult.rowCount > 0) {
      user = userResult.rows[0];

      if (user.is_active === false) {
        return res.status(403).json({ error: 'Account has been disabled. Please contact support.' });
      }

      // Verify that stored Google sub matches incoming sub
      if (user.provider_id !== googleId) {
        return res.status(403).json({ error: 'Google identity mismatch. Authentication rejected.' });
      }

      // Admin privilege protection
      const roleUpper = (user.role || '').toUpperCase();
      const isAdminRole = ['SUPER_ADMIN', 'VERIFICATION_ADMIN', 'SUPPORT_ADMIN', 'GENUAI_ADMIN'].includes(roleUpper);
      if (isAdminRole) {
        return res.status(403).json({ error: 'Platform administrative accounts must authenticate via dedicated governance credentials.' });
      }
    } else {
      // 2. Second: Not linked by provider_id; check if an account exists with the verified Google email
      const emailUserResult = await pool.query(
        `SELECT id, email, first_name, last_name, role, is_active, email_verified, auth_provider, provider_id, token_version
         FROM users
         WHERE LOWER(email) = $1`,
        [normalizedEmail]
      );

      if (emailUserResult.rowCount > 0) {
        user = emailUserResult.rows[0];

        if (user.is_active === false) {
          return res.status(403).json({ error: 'Account has been disabled. Please contact support.' });
        }

        // Prevent administrative account takeover via public Google OAuth
        const roleUpper = (user.role || '').toUpperCase();
        const isAdminRole = ['SUPER_ADMIN', 'VERIFICATION_ADMIN', 'SUPPORT_ADMIN', 'GENUAI_ADMIN'].includes(roleUpper);
        if (isAdminRole) {
          return res.status(403).json({ error: 'Platform administrative accounts must authenticate via dedicated governance credentials.' });
        }

        // If the account was already linked to a DIFFERENT Google sub, reject (identity mismatch protection)
        if (user.auth_provider === 'google' && user.provider_id && user.provider_id !== googleId) {
          return res.status(409).json({ error: 'This email is already associated with a different Google account. Authentication rejected.' });
        }

        // Secure explicit linking: account was password-based; link Google credentials
        await pool.query(
          `UPDATE users SET auth_provider = 'google', provider_id = $1, email_verified = TRUE WHERE id = $2`,
          [googleId, user.id]
        );
        user.auth_provider = 'google';
        user.provider_id = googleId;
        user.email_verified = true;
      } else {
      // New user creation
      if (req.body?.termsAccepted !== true) {
        return res.status(400).json({ error: 'Please tick the Terms of Service and Privacy Policy box to create your account with Google.' });
      }
      const isCandidate = requestedRole === 'CANDIDATE' || !companyName || companyName === 'Candidate Workspace';
      const userRole = isCandidate ? 'CANDIDATE' : 'COMPANY_OWNER';
      const safeRole = ['CANDIDATE', 'COMPANY_OWNER'].includes(userRole) ? userRole : 'CANDIDATE';

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const insertUser = await client.query(
          `INSERT INTO users (email, password_hash, first_name, last_name, role, email_verified, auth_provider, provider_id)
           VALUES ($1, 'OAUTH_GOOGLE_USER', $2, $3, $4, TRUE, 'google', $5)
           RETURNING id, email, first_name, last_name, role, token_version`,
          [normalizedEmail, firstName, lastName, safeRole, googleId]
        );
        user = insertUser.rows[0];
        await client.query(
          `INSERT INTO consent_records (user_id, consent_type, granted, policy_version, ip_address, user_agent)
           VALUES ($1, 'terms_privacy', TRUE, '1.0', $2, $3)`,
          [user.id, req.ip || null, (req.headers['user-agent'] || '').slice(0, 500) || null]
        );

        if (safeRole === 'COMPANY_OWNER') {
          const compResult = await client.query(
            `INSERT INTO companies (name, official_email, verification_status)
             VALUES ($1, $2, 'PENDING_VERIFICATION')
             RETURNING id, name, verification_status, created_at`,
            [companyName || `${firstName}'s Organization`, normalizedEmail]
          );
          const comp = compResult.rows[0];
          await client.query(
            `INSERT INTO company_members (company_id, user_id, member_role)
             VALUES ($1, $2, 'COMPANY_OWNER')`,
            [comp.id, user.id]
          );
          companyData = {
            id: comp.id,
            name: comp.name,
            verificationStatus: comp.verification_status,
            createdAt: comp.created_at,
          };
        } else {
          await client.query(
            `INSERT INTO candidates (first_name, last_name, email, phone, location)
             VALUES ($1, $2, $3, '—', 'Global')
             ON CONFLICT (email) DO NOTHING`,
            [firstName, lastName, normalizedEmail]
          );
        }

        await client.query('COMMIT');
      } catch (insertErr) {
        await client.query('ROLLBACK');
        throw insertErr;
      } finally {
        client.release();
      }
    }
  }

    if (!companyData) {
      const memberResult = await pool.query(
        `SELECT cm.company_id, cm.member_role, c.name as company_name, c.verification_status, c.suspended_at, c.onboarding_submitted
         FROM company_members cm
         JOIN companies c ON c.id = cm.company_id
         WHERE cm.user_id = $1
         LIMIT 1`,
        [user.id]
      );
      if (memberResult.rowCount > 0) {
        companyData = {
          id: memberResult.rows[0].company_id,
          name: memberResult.rows[0].company_name,
          verificationStatus: memberResult.rows[0].verification_status,
          isSuspended: memberResult.rows[0].verification_status === 'SUSPENDED' || !!memberResult.rows[0].suspended_at,
          onboardingSubmitted: memberResult.rows[0].onboarding_submitted === true,
        };
      }
    }

    const token = signToken(user);

    return sendAuthPayload(res, req, 200, {
      token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: user.role,
        emailVerified: true,
      },
      company: companyData,
    });
  } catch (err) {
    console.error('Google auth error:', err);
    return res.status(500).json({ error: 'Google authentication failed' });
  }
});

// ============================================================
// Notification Preferences Endpoints
// GET /api/auth/notification-preferences
// PUT /api/auth/notification-preferences
// Critical emails (password reset and security emails) must always be sent.
// Non-critical preferences can be toggled by the user:
// - assessment_invitation
// - shortlist_update
// - interview_schedule
// - new_candidate_interest
// - vacancy_updates
// - product_updates
// ============================================================
router.get('/notification-preferences', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT assessment_invitation, shortlist_update, interview_schedule,
              new_candidate_interest, vacancy_updates, product_updates, updated_at
       FROM user_notification_preferences
       WHERE user_id = $1`,
      [req.user.id]
    );

    if (result.rowCount === 0) {
      // Create defaults
      const defaults = await pool.query(
        `INSERT INTO user_notification_preferences (user_id)
         VALUES ($1)
         ON CONFLICT (user_id) DO UPDATE SET updated_at = NOW()
         RETURNING assessment_invitation, shortlist_update, interview_schedule,
                   new_candidate_interest, vacancy_updates, product_updates, updated_at`,
        [req.user.id]
      );
      return res.json({ preferences: defaults.rows[0] });
    }

    return res.json({ preferences: result.rows[0] });
  } catch (err) {
    console.error('Fetch notification preferences error:', err);
    return res.status(500).json({ error: 'Failed to fetch notification preferences' });
  }
});

router.put(
  '/notification-preferences',
  authenticate,
  [
    body('assessment_invitation').optional().isBoolean(),
    body('shortlist_update').optional().isBoolean(),
    body('interview_schedule').optional().isBoolean(),
    body('new_candidate_interest').optional().isBoolean(),
    body('vacancy_updates').optional().isBoolean(),
    body('product_updates').optional().isBoolean(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const {
      assessment_invitation,
      shortlist_update,
      interview_schedule,
      new_candidate_interest,
      vacancy_updates,
      product_updates,
    } = req.body;

    try {
      // Upsert preferences
      const result = await pool.query(
        `INSERT INTO user_notification_preferences (
           user_id, assessment_invitation, shortlist_update, interview_schedule,
           new_candidate_interest, vacancy_updates, product_updates, updated_at
         )
         VALUES (
           $1,
           COALESCE($2, TRUE),
           COALESCE($3, TRUE),
           COALESCE($4, TRUE),
           COALESCE($5, TRUE),
           COALESCE($6, TRUE),
           COALESCE($7, TRUE),
           NOW()
         )
         ON CONFLICT (user_id) DO UPDATE SET
           assessment_invitation = COALESCE($2, user_notification_preferences.assessment_invitation),
           shortlist_update = COALESCE($3, user_notification_preferences.shortlist_update),
           interview_schedule = COALESCE($4, user_notification_preferences.interview_schedule),
           new_candidate_interest = COALESCE($5, user_notification_preferences.new_candidate_interest),
           vacancy_updates = COALESCE($6, user_notification_preferences.vacancy_updates),
           product_updates = COALESCE($7, user_notification_preferences.product_updates),
           updated_at = NOW()
         RETURNING assessment_invitation, shortlist_update, interview_schedule,
                   new_candidate_interest, vacancy_updates, product_updates, updated_at`,
        [
          req.user.id,
          assessment_invitation !== undefined ? assessment_invitation : null,
          shortlist_update !== undefined ? shortlist_update : null,
          interview_schedule !== undefined ? interview_schedule : null,
          new_candidate_interest !== undefined ? new_candidate_interest : null,
          vacancy_updates !== undefined ? vacancy_updates : null,
          product_updates !== undefined ? product_updates : null,
        ]
      );

      return res.json({
        success: true,
        message: 'Notification preferences updated successfully',
        preferences: result.rows[0],
      });
    } catch (err) {
      console.error('Update notification preferences error:', err);
      return res.status(500).json({ error: 'Failed to update notification preferences' });
    }
  }
);

// Optional mock helper endpoint in non-production for automated E2E testing of the Google callback
if (process.env.NODE_ENV !== 'production') {
  router.post('/google/test-login', loginLimiter, async (req, res) => {
    const { email, firstName, lastName, role, organizationName, googleId } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required' });

    try {
      const { user, companyData, collegeData, isNewUser } = await resolveOrCreateGoogleUser({
        googleId: googleId || `google-sub-${crypto.randomBytes(8).toString('hex')}`,
        email,
        firstName: firstName || 'Test',
        lastName: lastName || 'User',
        requestedRole: role || 'CANDIDATE',
        organizationName,
        ipAddress: req.ip || null,
        userAgent: req.headers['user-agent'] || null,
        allowNewUser: req.body?.termsAccepted === true,
      });

      const token = signToken(user, { rememberMe: false });
      return sendAuthPayload(res, req, 200, {
        token,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
          role: user.role,
          emailVerified: true,
        },
        company: companyData,
        college: collegeData,
        isNewUser,
      });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });
}

module.exports = router;

