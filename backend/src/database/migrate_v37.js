require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V37 — Add rubric JSONB column to official_assessment_questions
 * for deterministic short-answer keyword rubric grading.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V37 (official_assessment_questions.rubric JSONB)...');
    await client.query('BEGIN');
    await client.query(`
      ALTER TABLE official_assessment_questions ADD COLUMN IF NOT EXISTS rubric JSONB;
    `);
    await client.query('COMMIT');
    console.log('Migration V37 completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V37 failed:', err);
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
