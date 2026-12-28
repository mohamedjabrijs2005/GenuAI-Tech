require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V46 — Missing columns used by the application (found by integration tests).
 * - vacancy_skill_checklists.locked_at: written when a checklist is locked.
 * - targets.recruiter_decision / recruiter_decided_at / recruiter_notes: written by shortlist decisions.
 * All additions are IF NOT EXISTS, so re-running is safe.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V46 (missing application columns)...');
    await client.query('BEGIN');
    await client.query(`ALTER TABLE vacancy_skill_checklists ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ`);
    await client.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS recruiter_decision VARCHAR(40)`);
    await client.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS recruiter_decided_at TIMESTAMPTZ`);
    await client.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS recruiter_notes TEXT`);
    await client.query('COMMIT');
    console.log('Migration V46 completed.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V46 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
