require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V34 — Performance indexes for shortlist proof batch queries & target candidate lookup.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V34 (shortlist & target performance indexes)...');
    await client.query('BEGIN');

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_targets_company_vacancy ON targets(company_id, vacancy_id);
      CREATE INDEX IF NOT EXISTS idx_evidence_target_active ON evidence(target_id) WHERE review_status != 'WITHDRAWN';
      CREATE INDEX IF NOT EXISTS idx_skill_claims_cand_confirmed ON skill_claims(candidate_id) WHERE confirmed_by_candidate = TRUE AND withdrawn_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_assessment_attempts_target ON assessment_attempts(target_id);
    `);

    await client.query('COMMIT');
    console.log('Migration V34 completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V34 failed:', err);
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
