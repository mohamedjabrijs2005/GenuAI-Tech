require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V52 — Candidate skill passport. Stores only a SHA-256 hash of the share token,
 * so a leaked database cannot be used to open a passport.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V52 (skill passport)...');
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS candidate_passports (
        candidate_id UUID PRIMARY KEY REFERENCES candidates(id) ON DELETE CASCADE,
        token_hash   TEXT NOT NULL UNIQUE,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        rotated_at   TIMESTAMPTZ,
        revoked_at   TIMESTAMPTZ
      )
    `);
    await client.query('COMMIT');
    console.log('Migration V52 completed.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V52 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
