require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V54 — Reconsideration after rejection: when it was requested and how many times.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V54 (rejection reconsideration)...');
    await client.query('BEGIN');
    await client.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS retake_requested_at TIMESTAMPTZ`);
    await client.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS retake_count INTEGER NOT NULL DEFAULT 0`);
    await client.query('COMMIT');
    console.log('Migration V54 completed.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V54 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
