const crypto = require('crypto');

const SESSION_COOKIE = 'genuai_session';
const CSRF_COOKIE = 'genuai_csrf';
const DEFAULT_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days

function parseExpiresToSeconds(expr) {
  const raw = String(expr || '').trim();
  const match = raw.match(/^(\d+)([smhd])$/i);
  if (!match) return DEFAULT_MAX_AGE_SECONDS;
  const n = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === 's') return n;
  if (unit === 'm') return n * 60;
  if (unit === 'h') return n * 60 * 60;
  if (unit === 'd') return n * 24 * 60 * 60;
  return DEFAULT_MAX_AGE_SECONDS;
}

function parseCookies(cookieHeader) {
  const cookies = Object.create(null);
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function isSecureRequest(req) {
  if (process.env.NODE_ENV === 'production') return true;
  if (req?.secure === true) return true;
  const xfProto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
  return xfProto.split(',')[0].trim() === 'https';
}

function formatSetCookie(name, value, { httpOnly = false, maxAgeSeconds = DEFAULT_MAX_AGE_SECONDS, secure = false, persistent = true } = {}) {
  const parts = [
    `${name}=${encodeURIComponent(String(value || ''))}`,
    'Path=/',
  ];
  if (persistent || maxAgeSeconds === 0) {
    parts.push(`Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`);
  }
  if (httpOnly) parts.push('HttpOnly');
  if (secure) {
    parts.push('Secure');
    parts.push('SameSite=None');
    parts.push('Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function appendSetCookie(res, cookieValue) {
  if (typeof res.append === 'function') {
    res.append('Set-Cookie', cookieValue);
    return;
  }
  const existing = res.getHeader ? res.getHeader('Set-Cookie') : undefined;
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieValue]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieValue]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieValue]);
  }
}

function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

function isValidHexToken(val) {
  return typeof val === 'string' && /^[0-9a-f]{64}$/i.test(val);
}

function getRequestCookies(req) {
  return parseCookies(req?.headers?.cookie);
}

function getSessionTokenFromRequest(req) {
  const authHeader = req?.headers?.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookies = getRequestCookies(req);
  const cookieToken = cookies[SESSION_COOKIE];
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: null, source: null };
}

function issueAuthCookies(res, req, sessionToken, existingCsrf = null, { rememberMe = false } = {}) {
  const secure = isSecureRequest(req);
  const persistent = rememberMe === true;
  const maxAge = persistent
    ? parseExpiresToSeconds(process.env.JWT_EXPIRES_IN)
    : parseExpiresToSeconds(process.env.SESSION_JWT_EXPIRES_IN || '12h');
  const cookies = getRequestCookies(req);
  const candidateCsrf = existingCsrf || cookies[CSRF_COOKIE];
  const csrfToken = isValidHexToken(candidateCsrf) ? candidateCsrf : generateCsrfToken();

  appendSetCookie(
    res,
    formatSetCookie(SESSION_COOKIE, sessionToken, { httpOnly: true, maxAgeSeconds: maxAge, secure, persistent })
  );
  appendSetCookie(
    res,
    formatSetCookie(CSRF_COOKIE, csrfToken, { httpOnly: false, maxAgeSeconds: maxAge, secure, persistent })
  );
  return { csrfToken, maxAgeSeconds: maxAge, persistent };
}

function ensureCsrfCookie(res, req) {
  const cookies = getRequestCookies(req);
  if (isValidHexToken(cookies[CSRF_COOKIE])) {
    return cookies[CSRF_COOKIE];
  }
  const secure = isSecureRequest(req);
  const maxAge = parseExpiresToSeconds(process.env.JWT_EXPIRES_IN);
  const csrfToken = generateCsrfToken();
  appendSetCookie(
    res,
    formatSetCookie(CSRF_COOKIE, csrfToken, { httpOnly: false, maxAgeSeconds: maxAge, secure })
  );
  return csrfToken;
}

function clearAuthCookies(res, req) {
  const secure = isSecureRequest(req);
  appendSetCookie(
    res,
    formatSetCookie(SESSION_COOKIE, '', { httpOnly: true, maxAgeSeconds: 0, secure })
  );
  appendSetCookie(
    res,
    formatSetCookie(CSRF_COOKIE, '', { httpOnly: false, maxAgeSeconds: 0, secure })
  );
}

function shouldOmitBodyToken(req) {
  return String(req?.headers?.['x-auth-transport'] || '').toLowerCase() === 'cookie';
}

function isHostMatchOrigin(origin, req) {
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req?.headers?.['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
    const directHost = String(req?.headers?.host || '').trim().toLowerCase();
    return Boolean((forwardedHost && originHost === forwardedHost) || (directHost && originHost === directHost));
  } catch {
    return false;
  }
}

function timingSafeMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Express middleware: enforces Origin + double-submit CSRF token validation
 * on state-changing requests authenticated via HttpOnly session cookie.
 * Requests authenticating with Authorization: Bearer are inherently immune to CSRF.
 */
// Pre-login endpoints do not act on an existing session, so a stale cookie left in the browser
// must not block them. Each of these creates or checks credentials itself.
const PRE_AUTH_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/google',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/verify-email',
]);

function createCsrfMiddleware(isOriginAllowedFn) {
  return (req, res, next) => {
    if (SAFE_METHODS.has(String(req.method || '').toUpperCase())) {
      return next();
    }
    if (PRE_AUTH_PATHS.has(String(req.path || '').replace(/\/+$/, ''))) {
      return next();
    }

    const authHeader = req.headers?.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return next();
    }

    const cookies = getRequestCookies(req);
    const hasSessionCookie = Boolean(cookies[SESSION_COOKIE]);

    // Check Origin on cookie-authenticated mutations (and on login/register/google auth when Origin is present)
    const origin = req.headers?.origin;
    if (origin && hasSessionCookie) {
      const allowed = (typeof isOriginAllowedFn === 'function' && isOriginAllowedFn(origin))
        || isHostMatchOrigin(origin, req);
      if (!allowed) {
        return res.status(403).json({ error: 'Forbidden: Cross-site request blocked.', code: 'CSRF_ORIGIN_REJECTED' });
      }
    }

    if (!hasSessionCookie) {
      return next();
    }

    const cookieCsrf = cookies[CSRF_COOKIE] || '';
    const headerCsrf = String(req.headers?.['x-csrf-token'] || '');
    if (!cookieCsrf || !headerCsrf || !timingSafeMatch(cookieCsrf, headerCsrf)) {
      return res.status(403).json({
        error: 'Forbidden: Invalid or missing CSRF token.',
        code: 'CSRF_TOKEN_INVALID',
      });
    }

    return next();
  };
}

function sanitizeRedirectPath(rawPath, fallback = '/candidate') {
  if (typeof rawPath !== 'string') return fallback;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  return trimmed;
}

module.exports = {
  SESSION_COOKIE,
  CSRF_COOKIE,
  parseCookies,
  isSecureRequest,
  formatSetCookie,
  getSessionTokenFromRequest,
  issueAuthCookies,
  ensureCsrfCookie,
  clearAuthCookies,
  shouldOmitBodyToken,
  createCsrfMiddleware,
  sanitizeRedirectPath,
};
