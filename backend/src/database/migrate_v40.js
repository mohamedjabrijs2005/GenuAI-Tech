require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V40 — Add confirmed_skills JSONB column to public.parsed_resumes.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V40 (parsed_resumes.confirmed_skills JSONB)...');
    await client.query('BEGIN');
    await client.query(`
      ALTER TABLE public.parsed_resumes ADD COLUMN IF NOT EXISTS confirmed_skills JSONB;
    `);
    await client.query('COMMIT');
    console.log('Migration V40 completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V40 failed:', err);
    throw err;
  } finally {
    client.release();
    if (require.main === module) {
      await pool.end();
    }
  }
}

if (require.main === module) {
  run().then(() => process.exit(0)).catch(() => process.exit(1));
}

module.exports = run;
