require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V51 — Structured interview scorecards, one per interviewer per interview.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V51 (interview scorecards)...');
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS interview_scorecards (
        id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        interview_id   UUID NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
        interviewer_id UUID NOT NULL,
        scores         JSONB NOT NULL,
        overall        INTEGER NOT NULL,
        recommendation VARCHAR(20) NOT NULL,
        notes          TEXT,
        submitted_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (interview_id, interviewer_id)
      )
    `);
    await client.query('COMMIT');
    console.log('Migration V51 completed.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V51 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
