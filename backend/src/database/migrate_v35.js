require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V35 — Store original uploaded resume binary in resumes.file_data
 * so serverless deployments do not rely on ephemeral local disk.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V35 (resumes.file_data BYTEA)...');
    await client.query('BEGIN');
    await client.query(`
      ALTER TABLE resumes ADD COLUMN IF NOT EXISTS file_data BYTEA;
    `);
    await client.query('COMMIT');
    console.log('Migration V35 completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V35 failed:', err);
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
