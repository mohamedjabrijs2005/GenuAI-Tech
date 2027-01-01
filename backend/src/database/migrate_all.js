require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const pool = require('./pool');

const MIGRATIONS = [
  { version: 'v1', file: 'migrate.js' },
  { version: 'v2', file: 'migrate_v2.js' },
  { version: 'v3', file: 'migrate_v3.js' },
  { version: 'v4', file: 'migrate_v4.js' },
  { version: 'v5', file: 'migrate_v5.js' },
  { version: 'v6', file: 'migrate_v6.js' },
  { version: 'v7', file: 'migrate_v7.js' },
  { version: 'v8', file: 'migrate_v8.js' },
  { version: 'v9', file: 'migrate_v9.js' },
  { version: 'v10', file: 'migrate_v10.js' },
  { version: 'v11', file: 'migrate_v11.js' },
  { version: 'v12', file: 'migrate_v12.js' },
  { version: 'v13', file: 'migrate_v13.js' },
  { version: 'v14', file: 'migrate_v14.js' },
  { version: 'v15', file: 'migrate_v15.js' },
  { version: 'v16', file: 'migrate_v16.js' },
  { version: 'v17', file: 'migrate_v17.js' },
  { version: 'v18', file: 'migrate_v18.js' },
  { version: 'v19', file: 'migrate_v19.js' },
  { version: 'v20', file: 'migrate_v20.js' },
  { version: 'v21', file: 'migrate_v21.js' },
  { version: 'v22', file: 'migrate_v22.js' },
  { version: 'v23', file: 'migrate_v23.js' },
  { version: 'v24', file: 'migrate_v24.js' },
  { version: 'v25', file: 'migrate_v25.js' },
  { version: 'v26', file: 'migrate_v26.js' },
  { version: 'v27', file: 'migrate_v27.js' },
  { version: 'v28', file: 'migrate_v28.js' },
  { version: 'v29', file: 'migrate_v29.js' },
  { version: 'v30', file: 'migrate_v30.js' },
  { version: 'v31', file: 'migrate_v31.js' },
  { version: 'v32', file: 'migrate_v32.js' },
  { version: 'v33', file: 'migrate_v33.js' },
  { version: 'v34', file: 'migrate_v34.js' },
  { version: 'v35', file: 'migrate_v35.js' },
  { version: 'v36', file: 'migrate_v36.js' },
  { version: 'v37', file: 'migrate_v37.js' },
  { version: 'v38', file: 'migrate_v38.js' },
  { version: 'v39', file: 'migrate_v39.js' },
  { version: 'v40', file: 'migrate_v40.js' },
  { version: 'v41', file: 'migrate_v41.js' },
  { version: 'v42', file: 'migrate_v42.js' },
  { version: 'v43', file: 'migrate_v43.js' },
  { version: 'v44', file: 'migrate_v44.js' },
  { version: 'v45', file: 'migrate_v45.js' },
  { version: 'v46', file: 'migrate_v46.js' },
  { version: 'v47', file: 'migrate_v47.js' },
  { version: 'v48', file: 'migrate_v48.js' },
  { version: 'v49', file: 'migrate_v49.js' },
  { version: 'v50', file: 'migrate_v50.js' },
  { version: 'v51', file: 'migrate_v51.js' },
  { version: 'v52', file: 'migrate_v52.js' },
  { version: 'v53', file: 'migrate_v53.js' },
  { version: 'v54', file: 'migrate_v54.js' },
  { version: 'v55', file: 'migrate_v55.js' },
  { version: 'v56', file: 'migrate_v56.js' }
];

// Advisory lock key to serialize concurrent deployment migration runs
const ADVISORY_LOCK_ID = 88442211;

async function runAll() {
  console.log('============================================================');
  console.log('🚀 GenuAI Migration Ledger Runner');
  console.log('============================================================');

  // Step 1: Pre-flight validation - Ensure NO required migration file is missing
  for (const m of MIGRATIONS) {
    const fullPath = path.join(__dirname, m.file);
    if (!fs.existsSync(fullPath)) {
      console.error(`❌ CRITICAL: Required migration file "${m.file}" (${m.version}) is missing on disk!`);
      console.error('Migration process aborted. Deploy cannot proceed with missing migration files.');
      process.exit(1);
    }
  }

  if (!(process.env.DATABASE_URL || '').trim() && process.env.NODE_ENV !== 'production') {
    console.warn('ℹ️  DATABASE_URL is not configured — skipping migrations in non-production mode.');
    return { skippedUnconfigured: true };
  }

  let client;
  let lockAcquired = false;

  try {
    client = await pool.connect();
  } catch (err) {
    // If the database host cannot be resolved during the build phase (e.g., Render internal dpg-* URL)
    if ((err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') && (err.hostname?.includes('dpg-') || process.env.RENDER)) {
      console.warn(`\n⚠️  NOTICE: Database host "${err.hostname || 'internal'}" is not accessible in this build container.`);
      console.warn('ℹ️  On Render, internal database URLs (dpg-*) only resolve inside the private network at runtime.');
      console.warn('ℹ️  Migrations will automatically execute when the server starts via startCommand.\n');
      return { skippedBuildTime: true };
    }
    throw err;
  }

  try {
    // Step 2: Acquire database advisory lock for deployment concurrency protection
    console.log('Acquiring database migration advisory lock...');
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_ID]);
    lockAcquired = true;
    console.log('🔒 Advisory lock acquired.');

    // Step 3: Create schema_migrations table if not exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version     TEXT PRIMARY KEY,
        filename    TEXT NOT NULL,
        applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Step 4: Fetch already applied migration versions
    const ledgerRes = await client.query('SELECT version FROM schema_migrations');
    const appliedVersions = new Set(ledgerRes.rows.map(r => r.version));
    console.log(`Found ${appliedVersions.size} existing recorded migration(s) in schema_migrations ledger.`);

    // Step 5: Execute only unapplied migrations
    for (const m of MIGRATIONS) {
      const fullPath = path.join(__dirname, m.file);

      if (appliedVersions.has(m.version)) {
        console.log(`⏭️  ${m.file} (${m.version}) already applied. Skipping.`);
        continue;
      }

      console.log(`\n▶️  Applying unapplied migration: ${m.file} (${m.version})...`);
      try {
        execFileSync(process.execPath, [fullPath], {
          stdio: 'inherit',
          env: process.env
        });

        // Record successful application in the ledger
        await client.query(
          `INSERT INTO schema_migrations (version, filename, applied_at)
           VALUES ($1, $2, NOW())
           ON CONFLICT (version) DO UPDATE SET filename = EXCLUDED.filename, applied_at = NOW()`,
          [m.version, m.file]
        );
        console.log(`✅ ${m.file} (${m.version}) recorded in schema_migrations ledger.`);
      } catch (err) {
        console.error(`\n❌ Migration ${m.file} (${m.version}) execution failed!`);
        console.error('Stopping migration runner immediately. Database remains at last stable migration.');
        process.exit(1);
      }
    }

    console.log('\n============================================================');
    console.log('✅ ALL DATABASE MIGRATIONS UP TO DATE & RECORDED IN LEDGER');
    console.log('============================================================\n');
  } finally {
    if (lockAcquired && client) {
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_ID]);
        console.log('🔓 Advisory lock released.');
      } catch (e) {
        console.warn('Warning: Could not release advisory lock cleanly:', e.message);
      }
    }
    if (client) {
      client.release();
    }
    if (require.main === module) {
      await pool.end();
    }
  }
}

if (require.main === module) {
  runAll().then((res) => {
    if (res?.skippedBuildTime) {
      console.log('✅ Build phase completed. Database migrations deferred to runtime start.\n');
    }
    process.exit(0);
  }).catch(err => {
    console.error('Fatal migration ledger error:', err);
    process.exit(1);
  });
}

module.exports = { runAll, MIGRATIONS, ADVISORY_LOCK_ID };
