require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V49 — Merge duplicate skill claims per candidate.
 * Keeps the strongest claim for each (candidate, skill name) and withdraws the rest.
 * Strength order: confirmed, then verified > assessed > claimed, then oldest.
 * Only exact name matches (case and spacing ignored) are merged. Idempotent.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V49 (merge duplicate skill claims)...');
    await client.query('BEGIN');
    const res = await client.query(`
      WITH ranked AS (
        SELECT id,
               ROW_NUMBER() OVER (
                 PARTITION BY candidate_id, LOWER(TRIM(skill_name))
                 ORDER BY (confirmed_by_candidate::int) DESC,
                          CASE UPPER(verification_status)
                            WHEN 'VERIFIED' THEN 3 WHEN 'ASSESSED' THEN 2 ELSE 1 END DESC,
                          created_at ASC
               ) AS rn
          FROM skill_claims
         WHERE withdrawn_at IS NULL
      )
      UPDATE skill_claims sc SET withdrawn_at = NOW()
        FROM ranked r
       WHERE sc.id = r.id AND r.rn > 1
    `);
    await client.query('COMMIT');
    console.log(`Migration V49 completed (${res.rowCount} duplicate claim(s) withdrawn).`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V49 failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run().then(() => pool.end()).catch(() => process.exit(1));
}

module.exports = { run };
