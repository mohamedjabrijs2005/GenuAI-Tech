require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V36 — Add composite indexes on hot pilot-flow queries
 * (practice_attempts, assessment_sessions, evidence, candidates, company_roles, official_assessment_questions).
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V36 (Performance & hot-path indexes)...');
    await client.query('BEGIN');
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_practice_attempts_target_cand ON practice_attempts(target_id, candidate_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_assessment_sessions_target_cand ON assessment_sessions(target_id, candidate_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_evidence_target_cand_req ON evidence(target_id, candidate_id, requirement_id);
      CREATE INDEX IF NOT EXISTS idx_candidates_lower_email ON candidates(LOWER(email));
      CREATE INDEX IF NOT EXISTS idx_company_roles_company_status ON company_roles(company_id, status);
      CREATE INDEX IF NOT EXISTS idx_official_questions_role_order ON official_assessment_questions(role_id, display_order);
    `);
    await client.query('COMMIT');
    console.log('Migration V36 completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V36 failed:', err);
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
