require('dotenv').config();

const { validateBackendEnv } = require('./config/env');
validateBackendEnv();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const authRoutes = require('./routes/auth');
const companyRoutes = require('./routes/company');
const departmentRoutes = require('./routes/departments');
const roleRoutes = require('./routes/roles');
const vacancyRoutes = require('./routes/vacancies');
const candidateRoutes = require('./routes/candidates');
const assessmentRoutes = require('./routes/assessments');
const integrityRoutes = require('./routes/integrity');
const interviewRoutes = require('./routes/interviews');
const reportRoutes = require('./routes/reports');
const adminRoutes = require('./routes/admin');
const { router: evidenceRoutes } = require('./routes/evidence');

const candidatePortalRoutes = require('./routes/candidatePortal');
const candidateInterestRoutes = require('./routes/candidateInterest');
const readinessRoutes = require('./routes/readiness');
const { router: roleBlueprintRoutes } = require('./routes/roleBlueprints');
const { router: shortlistRoutes } = require('./routes/shortlist');
const { router: skillClaimRoutes, companyRouter: companySkillClaimRoutes } = require('./routes/skillClaims');
const { router: resumeRoutes } = require('./routes/resumes');
const { router: candidateVacancyRoutes } = require('./routes/candidateVacancies');
const { router: publicVacancyRoutes } = require('./routes/publicVacancies');
const eventsRoutes = require('./routes/events');
const realtime = require('./services/realtimeService');

const crypto = require('crypto');
const { requestLogger } = require('./middleware/requestLogger');
const { sendSuccess, sendError } = require('./utils/apiResponse');
const { createCsrfMiddleware } = require('./utils/authCookies');
const { DEFERRED_ROUTE_PREFIXES, deferredRouteGuard } = require('./config/featureFlags');

const app = express();

// Trust reverse proxy (e.g. Render, Cloudflare, load balancer) for accurate client IP resolution in rate limiting
app.set('trust proxy', 1);

// ============================================================
// Security & Parsing
// ============================================================
app.use(helmet({ crossOriginResourcePolicy: false }));

// CORS configuration allowing only FRONTEND_URL and localhost:3000
const configuredOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

function isOriginAllowed(origin) {
  if (!origin) return true; // allow same-origin, curl, server-to-server
  const cleanOrigin = origin.trim().replace(/\/+$/, '');

  // Exact match from FRONTEND_URL or localhost:3000
  if (configuredOrigins.includes(cleanOrigin)) return true;
  if (cleanOrigin === 'http://localhost:3000' || cleanOrigin === 'http://127.0.0.1:3000') return true;

  return false;
}

const corsOptions = {
  origin(origin, callback) {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    // Return false instead of Error so Express doesn't crash on preflight and responds cleanly
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-CSRF-Token', 'X-Auth-Transport', 'Accept', 'Origin', 'Cache-Control', 'Last-Event-ID'],
  exposedHeaders: ['Content-Range', 'X-Content-Range'],
  maxAge: 86400, // 24 hours preflight cache
};

app.use(cors(corsOptions));
// In Express 5, handle all OPTIONS preflight requests using a RegExp path or router-level cors
app.options(/(.*)/, cors(corsOptions));

app.use(express.json({ limit: '10mb' }));
app.use(createCsrfMiddleware(isOriginAllowed));
app.use(requestLogger);

// ============================================================
// Feature flag gate: hide deferred v1 routes when FEATURE_V1_ONLY=true
// ============================================================
for (const prefix of DEFERRED_ROUTE_PREFIXES) {
  app.use(prefix, deferredRouteGuard);
}

// ============================================================
// Routes
// ============================================================
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/company', companyRoutes);
app.use('/api/company/role-blueprints', roleBlueprintRoutes);
app.use('/api/company', roleBlueprintRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/vacancies', vacancyRoutes);
app.use('/api/candidates', candidateRoutes);
app.use('/api/assessments', assessmentRoutes);
app.use('/api/integrity', integrityRoutes);
app.use('/api/interviews', interviewRoutes);
app.use('/api/evidence', evidenceRoutes);

app.use('/api/candidate-portal', candidatePortalRoutes);
app.use('/api/candidate-portal', candidateInterestRoutes);
app.use('/api/candidate', candidateInterestRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/company/vacancies', readinessRoutes);
// New GenuAI proof-level core: explainable shortlist + hiring outcomes + skill claims
app.use('/api/company/vacancies', shortlistRoutes);
app.use('/api/company/skill-claims', companySkillClaimRoutes);
app.use('/api/candidate/skill-claims', skillClaimRoutes);
app.use('/api/candidate/resumes', resumeRoutes);
app.use('/api/candidate/vacancies', candidateVacancyRoutes);
app.use('/api/public/vacancies', publicVacancyRoutes);
app.use('/api/events', eventsRoutes);

// Health check
app.get('/', (req, res) => {
  res.json({ status: 'ok', service: 'GenuAI API', version: '2.0', message: 'Backend is running' });
});

app.get('/api/health', async (req, res) => {
  let db = 'down';
  let migrationVersion = null;
  let migrationCount = null;
  let timeoutId;
  try {
    const pool = require('./database/pool');
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error('DB health check timeout')), 3000);
    });
    await Promise.race([
      pool.query({ text: 'SELECT 1', query_timeout: 3000 }),
      timeoutPromise,
    ]);
    db = 'ok';
    try {
      const migRes = await pool.query(
        'SELECT version FROM schema_migrations ORDER BY applied_at DESC'
      );
      migrationCount = migRes.rowCount || 0;
      if (migrationCount > 0) {
        const nums = migRes.rows
          .map((r) => parseInt(String(r.version || '').replace(/\D/g, ''), 10))
          .filter((n) => Number.isFinite(n));
        migrationVersion = nums.length > 0 ? Math.max(...nums) : null;
      }
    } catch (_) {
      // schema_migrations may not exist yet before first migrate
    }
  } catch (_) {
    db = 'down';
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
  const detailToken = (process.env.HEALTH_DETAIL_TOKEN || '').trim();
  const suppliedToken = String(req.headers['x-health-token'] || '').trim();
  let showDetails = false;
  if (detailToken && suppliedToken) {
    const a = Buffer.from(detailToken, 'utf8');
    const b = Buffer.from(suppliedToken, 'utf8');
    showDetails = a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  if (!showDetails) {
    return res.status(200).json({ status: 'ok', db });
  }

  return res.status(200).json({
    status: 'ok',
    db,
    database: db === 'ok' ? 'connected' : 'disconnected',
    migrationVersion,
    migrationCount,
    timestamp: new Date().toISOString(),
    realtimeConnections: realtime.getStats().totalConnections,
    // Which email path the server will use. Shows only yes/no, never the values.
    emailTransport: require('./services/gmailApi').isConfigured() ? 'gmail_api' : 'smtp',
    gmailVariables: {
      GMAIL_API_CLIENT_ID: Boolean(process.env.GMAIL_API_CLIENT_ID),
      GMAIL_API_CLIENT_SECRET: Boolean(process.env.GMAIL_API_CLIENT_SECRET),
      GMAIL_API_REFRESH_TOKEN: Boolean(process.env.GMAIL_API_REFRESH_TOKEN),
      EMAIL_FROM: Boolean(process.env.EMAIL_FROM),
    },
    jobAlertEmails: process.env.JOB_ALERT_EMAILS === 'true',
    commit: process.env.RENDER_GIT_COMMIT || 'dev',
  });
});

// 404 handler
app.use((req, res) => {
  return sendError(res, { statusCode: 404, error: `Route ${req.method} ${req.path} not found`, code: 'NOT_FOUND' });
});

// Global error handler
app.use((err, req, res, next) => {
  const requestId = req.id || `req_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const isDbOffline = err.code === 'ECONNREFUSED' ||
    err.code === 'ENOTFOUND' ||
    err.code === 'EAI_AGAIN' ||
    (Array.isArray(err.errors) && err.errors.some(e => e.code === 'ECONNREFUSED' || e.code === 'ENOTFOUND'));

  if (isDbOffline) {
    if (req.method === 'GET') {
      // Return sensible empty payloads per route prefix
      const path = req.path;
      if (path.startsWith('/api/vacancies')) return res.json({ vacancies: [] });
      if (path.startsWith('/api/candidates')) return res.json({ candidates: [] });
      if (path.startsWith('/api/interviews')) return res.json({ interviews: [] });
      if (path.startsWith('/api/integrity')) return res.json({ signals: [], stats: {} });
      if (path.startsWith('/api/departments')) return res.json({ departments: [] });
      if (path.startsWith('/api/roles')) return res.json({ roles: [] });
      if (path.startsWith('/api/assessments')) return res.json({ assessments: [] });
      if (path.startsWith('/api/reports')) return res.json({ vacancies: [], candidates: [], pipeline: [] });
      if (path.startsWith('/api/company')) return res.json({ company: null });
      return res.json({});
    }
    return sendError(res, {
      statusCode: 503,
      error: 'Database temporarily unavailable. Please try again later.',
      code: 'DB_UNAVAILABLE',
      requestId,
      guidance: 'Your data was not lost. Retry the request in a few moments.',
    });
  }

  console.error(`[requestId=${requestId}] Unhandled error:`, err);
  return sendError(res, {
    statusCode: 500,
    error: 'Internal server error',
    code: 'INTERNAL_ERROR',
    requestId,
    guidance: 'Please retry. If the problem persists, contact support with this request ID.',
  });
});

// ============================================================
// Start Server with Schema Verification (No Auto-Seeding)
// ============================================================
const { runAll } = require('./database/migrate_all');
const { verifySchema } = require('./database/verify_schema');

const PORT = process.env.PORT || 4000;
let serverInstance = null;
if (require.main === module || !module.parent) {
  serverInstance = app.listen(PORT, '0.0.0.0', async () => {
    console.log(`🚀 GenuAI API v2.0 running on http://127.0.0.1:${PORT} and http://localhost:${PORT}`);
    console.log(`   Environment: ${process.env.NODE_ENV || 'development'}`);

    // Start the background email worker, so queued emails (shortlists, decisions, alerts) are sent.
    require('./services/emailWorker').startEmailWorker();

    if (!(process.env.DATABASE_URL || '').trim() && process.env.NODE_ENV !== 'production') {
      console.warn('ℹ️  DATABASE_URL is not configured — skipping startup migrations & schema validation.');
      console.warn('ℹ️  Set DATABASE_URL in your environment secrets (or backend/.env) and restart to connect PostgreSQL.');
      return;
    }

    try {
      const migResult = await runAll();
      if (migResult?.skippedBuildTime || migResult?.skippedUnconfigured) {
        console.warn('ℹ️  Server will continue running in safe mode. Schema verification deferred until database is reachable.');
      } else {
        await verifySchema();
        console.log('✅ Deployment schema validated successfully.');
      }
    } catch (err) {
      // If the error is network/DNS resolution (e.g. Render internal hostname ENOTFOUND during initial boot or unreached DB)
      const isDnsOrNetwork = err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN' || err.code === 'ECONNREFUSED';
      if (isDnsOrNetwork) {
        console.warn('⚠️  Database is not reachable yet at startup (' + err.message + ').');
        console.warn('ℹ️  Server keeping port open for health checks. Database requests will retry gracefully.');
      } else if (process.env.NODE_ENV === 'production') {
        console.error('❌ Schema validation error on startup:', err.message);
        console.error('FATAL: Production server refusing to operate with unverified schema. Run npm run migrate:all first.');
        process.exit(1);
      } else {
        console.warn('⚠️ Non-production environment: schema warning on startup:', err.message);
      }
    }
  });
}

app.isOriginAllowed = isOriginAllowed;

module.exports = app;
