'use strict';

/**
 * Single source of truth for feature flags.
 * When FEATURE_V1_ONLY=true, deferred routes return 404 without deleting route files.
 */
function isV1Only() {
  return String(process.env.FEATURE_V1_ONLY || '').trim().toLowerCase() === 'true';
}

const DEFERRED_ROUTE_PREFIXES = Object.freeze([
  '/api/interviews',
  '/api/reports',
  '/api/company/role-blueprints',
  '/api/candidate-portal/job-alerts',
  '/api/candidate-portal/alert-preferences',
  '/api/candidate-portal/passport',
  '/api/candidate-portal/public-passport',
]);

// Routes that stay available in v1 even though their parent prefix is deferred.
// The audit trail is part of the compliance promise, so it is kept on.
const V1_ALLOWED_PATHS = Object.freeze(['/api/reports/audit', '/api/reports/notifications', '/api/candidate-portal/alert-preferences']);

function deferredRouteGuard(req, res, next) {
  if (!isV1Only()) return next();
  const fullPath = String(req.originalUrl || req.url || '').split('?')[0].replace(/\/+$/, '');
  if (V1_ALLOWED_PATHS.some((a) => fullPath === a || fullPath.startsWith(a + '/'))) return next();
  return res.status(404).json({
    error: 'This feature is not enabled in v1.',
    code: 'FEATURE_DEFERRED',
  });
}

module.exports = {
  isV1Only,
  V1_ALLOWED_PATHS,
  DEFERRED_ROUTE_PREFIXES,
  deferredRouteGuard,
};
