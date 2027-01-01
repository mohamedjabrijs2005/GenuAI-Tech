require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V56 — Store decision_snapshot_id alongside HR decisions.
 * Adds nullable decision_snapshot_id referencing application_snapshots(id)
 * to both targets (used by readiness.js & shortlistService.js) and
 * hiring_outcomes (inserted by shortlistService.recordHiringOutcome).
 * Fully idempotent. Does not modify migrate_v55.js.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V56 (decision_snapshot_id on targets + hiring_outcomes)...');
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE targets
        ADD COLUMN IF NOT EXISTS decision_snapshot_id UUID REFERENCES application_snapshots(id);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_targets_decision_snapshot_id
        ON targets(decision_snapshot_id);
    `);

    await client.query(`
      ALTER TABLE hiring_outcomes
        ADD COLUMN IF NOT EXISTS decision_snapshot_id UUID REFERENCES application_snapshots(id);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_hiring_outcomes_decision_snapshot_id
        ON hiring_outcomes(decision_snapshot_id);
    `);

    await client.query('COMMIT');
    console.log('Migration V56 completed.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V56 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
