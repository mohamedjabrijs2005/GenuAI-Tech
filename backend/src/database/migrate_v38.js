require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V38 — Enforce case-insensitive uniqueness on public.users(LOWER(email)).
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V38 (users_email_lower_uniq)...');
    await client.query('BEGIN');
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uniq ON public.users (LOWER(email));
    `);
    await client.query('COMMIT');
    console.log('Migration V38 completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V38 failed:', err);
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
