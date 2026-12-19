require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V39 — Add file_sha256 and enforce one primary resume per candidate.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V39 (resumes.file_sha256 & unique primary)...');
    await client.query('BEGIN');
    await client.query(`
      ALTER TABLE public.resumes ADD COLUMN IF NOT EXISTS file_sha256 TEXT;
      CREATE INDEX IF NOT EXISTS resumes_file_sha256_idx ON public.resumes (file_sha256);
      CREATE UNIQUE INDEX IF NOT EXISTS resumes_one_primary_per_candidate
        ON public.resumes (candidate_id) WHERE is_primary = true;
    `);
    await client.query('COMMIT');
    console.log('Migration V39 completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V39 failed:', err);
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
