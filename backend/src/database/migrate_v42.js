require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');
const { SKILLS, SKILL_ALIASES } = require('../config/skillSeedData');

/**
 * Migration V42 — Create public.skills and public.skill_aliases tables
 * and populate the canonical skill library (one specific skill_key per skill).
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V42 (skills + skill_aliases tables)...');
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS public.skills (
        skill_key     TEXT PRIMARY KEY,
        display_name  TEXT NOT NULL,
        category      TEXT,
        is_active     BOOLEAN NOT NULL DEFAULT TRUE,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.skill_aliases (
        alias         TEXT PRIMARY KEY,
        skill_key     TEXT NOT NULL REFERENCES public.skills(skill_key) ON DELETE CASCADE,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS skill_aliases_skill_key_idx
        ON public.skill_aliases (skill_key);
    `);

    for (const s of SKILLS) {
      await client.query(
        `INSERT INTO public.skills (skill_key, display_name, category)
         VALUES ($1, $2, $3)
         ON CONFLICT (skill_key) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           category = COALESCE(EXCLUDED.category, public.skills.category),
           updated_at = NOW()`,
        [s.skill_key, s.display_name, s.category || null]
      );
    }

    for (const a of SKILL_ALIASES) {
      await client.query(
        `INSERT INTO public.skill_aliases (alias, skill_key)
         VALUES ($1, $2)
         ON CONFLICT (alias) DO UPDATE SET
           skill_key = EXCLUDED.skill_key`,
        [String(a.alias).trim().toLowerCase().replace(/\s+/g, ' '), a.skill_key]
      );
    }

    await client.query('COMMIT');
    console.log(`Migration V42 completed (${SKILLS.length} skills, ${SKILL_ALIASES.length} aliases).`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V42 failed:', err);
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
