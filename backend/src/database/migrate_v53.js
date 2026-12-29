require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V53 — Store the reasons for a rejection on the target, so the candidate can see them.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V53 (rejection reasons)...');
    await client.query('BEGIN');
    await client.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS rejection_reasons JSONB`);
    await client.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ`);
    await client.query('COMMIT');
    console.log('Migration V53 completed.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V53 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
