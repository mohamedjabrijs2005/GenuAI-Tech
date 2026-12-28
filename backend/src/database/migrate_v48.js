require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V48 — Job alert history. One row per candidate and vacancy, so each
 * alert is sent once even if the vacancy is republished. Strictly additive.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V48 (job alert history)...');
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS job_alerts (
        id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        candidate_id UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        vacancy_id   UUID NOT NULL REFERENCES company_roles(id) ON DELETE CASCADE,
        score        INTEGER NOT NULL,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        read_at      TIMESTAMPTZ,
        UNIQUE (candidate_id, vacancy_id)
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_job_alerts_candidate ON job_alerts(candidate_id, created_at DESC)`);
    await client.query('COMMIT');
    console.log('Migration V48 completed.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V48 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
