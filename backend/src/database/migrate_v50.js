require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V50 — Candidate control over job-alert emails. Off by default; strictly additive.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V50 (job alert email preference)...');
    await client.query('BEGIN');
    await client.query(`ALTER TABLE candidates ADD COLUMN IF NOT EXISTS job_alert_email BOOLEAN NOT NULL DEFAULT FALSE`);
    await client.query('COMMIT');
    console.log('Migration V50 completed.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V50 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
