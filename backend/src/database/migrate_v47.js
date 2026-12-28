require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V47 — Withdrawn vacancies must not stay active as career targets.
 * Backfills targets whose vacancy interest was already withdrawn. Idempotent.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V47 (sync withdrawn vacancies to targets)...');
    await client.query('BEGIN');
    const res = await client.query(`
      UPDATE targets t SET status = 'WITHDRAWN', updated_at = NOW()
        FROM candidate_interest ci
       WHERE ci.candidate_id = t.candidate_id
         AND ci.vacancy_id = t.vacancy_id
         AND ci.interest_status = 'WITHDRAWN'
         AND t.status NOT IN ('WITHDRAWN', 'CLOSED')
    `);
    await client.query('COMMIT');
    console.log(`Migration V47 completed (${res.rowCount} target(s) withdrawn).`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V47 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
