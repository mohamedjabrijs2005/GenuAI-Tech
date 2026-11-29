require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V33 — Canonicalize evidence review_status to 'ACCEPTED'.
 * Migrates any legacy review_status = 'APPROVED' rows safely to 'ACCEPTED'.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V33 (canonicalize evidence review_status APPROVED -> ACCEPTED)...');
    await client.query('BEGIN');

    const upd = await client.query(`
      UPDATE evidence
      SET review_status = 'ACCEPTED',
          updated_at = NOW()
      WHERE UPPER(COALESCE(review_status, '')) = 'APPROVED'
    `);
    console.log(`Updated ${upd.rowCount} legacy APPROVED evidence row(s) to ACCEPTED.`);

    await client.query('COMMIT');
    console.log('Migration V33 completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V33 failed:', err);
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
