require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V55 — Immutable application snapshots anchored on targets.
 * Creates application_snapshots table and adds nullable targets.snapshot_id.
 * Fully idempotent.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V55 (application_snapshots + targets.snapshot_id)...');
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS application_snapshots (
        id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        target_id   UUID NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
        payload     JSONB NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_application_snapshots_target_id
        ON application_snapshots(target_id);
    `);

    await client.query(`
      ALTER TABLE targets
        ADD COLUMN IF NOT EXISTS snapshot_id UUID REFERENCES application_snapshots(id);
    `);

    await client.query('COMMIT');
    console.log('Migration V55 completed.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V55 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
