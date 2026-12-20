require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V41 — Add canonical skill_key column to public.requirements,
 * index it, and backfill only clean, unambiguous requirement names.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V41 (requirements.skill_key + clean backfill)...');
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE public.requirements ADD COLUMN IF NOT EXISTS skill_key TEXT;
      CREATE INDEX IF NOT EXISTS requirements_skill_key_idx ON public.requirements (skill_key);
    `);

    await client.query(`
      UPDATE public.requirements
      SET skill_key = CASE TRIM(name)
        WHEN 'Node.js' THEN 'nodejs'
        WHEN 'Node.js APIs' THEN 'nodejs'
        WHEN 'Node.js & Express' THEN 'nodejs'
        WHEN 'Node.js & Express Ecosystem' THEN 'nodejs'
        WHEN 'React' THEN 'react'
        WHEN 'TypeScript' THEN 'typescript'
        WHEN 'Java' THEN 'java'
        WHEN 'C Program' THEN 'c'
        WHEN 'PostgreSQL' THEN 'postgresql'
        WHEN 'Docker Containers' THEN 'docker'
        ELSE skill_key
      END
      WHERE skill_key IS NULL;
    `);

    await client.query('COMMIT');
    console.log('Migration V41 completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V41 failed:', err);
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
