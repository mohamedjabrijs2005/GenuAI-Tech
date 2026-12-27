require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V45 — Candidate plan tier (prototype).
 * Strictly additive: adds candidates.plan_tier used by the career-target quota.
 * Existing candidates default to 'free'.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V45 (candidate plan tier)...');
    await client.query('BEGIN');
    await client.query(`
      ALTER TABLE candidates ADD COLUMN IF NOT EXISTS plan_tier VARCHAR(20) NOT NULL DEFAULT 'free';
    `);
    await client.query('COMMIT');
    console.log('Migration V45 completed.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V45 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
