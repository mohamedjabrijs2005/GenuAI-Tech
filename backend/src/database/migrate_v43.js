require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V43 — Three-state requirement mapping & checklist lock guard metadata.
 *
 * Adds:
 * - requirements.mapping_status ('mapped' | 'non_skill' | 'needs_mapping')
 * - requirements.non_skill_reason (TEXT, required when mapping_status = 'non_skill')
 * - vacancy_skill_checklists.lock_guard_version (NULL for legacy locks; >= 2 for guarded locks)
 *
 * Reuses existing vacancy_versions / vacancy_skill_checklists versioning model.
 * Only backfills approved Backend, Frontend, Data Analyst preset / demo seed mappings
 * through public.skill_aliases. Other requirements stay 'needs_mapping'.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V43 (three-state mapping + lock_guard_version)...');
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE public.requirements
        ADD COLUMN IF NOT EXISTS mapping_status TEXT NOT NULL DEFAULT 'needs_mapping';

      ALTER TABLE public.requirements
        ADD COLUMN IF NOT EXISTS non_skill_reason TEXT;

      ALTER TABLE public.vacancy_skill_checklists
        ADD COLUMN IF NOT EXISTS lock_guard_version INTEGER;
    `);

    await client.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'requirements_mapping_status_chk'
        ) THEN
          ALTER TABLE public.requirements
            ADD CONSTRAINT requirements_mapping_status_chk
            CHECK (mapping_status IN ('mapped', 'non_skill', 'needs_mapping'));
        END IF;
      END $$;
    `);

    // Backfill skill_key ONLY from public.skill_aliases (approved skill library entries)
    await client.query(`
      UPDATE public.requirements r
         SET skill_key = sa.skill_key
        FROM public.skill_aliases sa
       WHERE r.skill_key IS NULL
         AND r.mapping_status <> 'non_skill'
         AND LOWER(TRIM(REGEXP_REPLACE(r.name, '\\s+', ' ', 'g'))) = sa.alias;
    `);

    // Mark demo seed non-skill experience item
    await client.query(`
      UPDATE public.requirements
         SET mapping_status = 'non_skill',
             non_skill_reason = COALESCE(NULLIF(TRIM(non_skill_reason), ''), 'Prior production experience requirement, not an atomic skill.')
       WHERE skill_key IS NULL
         AND LOWER(TRIM(name)) IN (
           'backend project experience',
           'business acumen & stakeholder reporting',
           'data governance, privacy & integrity'
         );
    `);

    // Sync mapping_status = 'mapped' only when skill_key exists in public.skills
    await client.query(`
      UPDATE public.requirements r
         SET mapping_status = 'mapped'
       WHERE r.skill_key IS NOT NULL
         AND EXISTS (SELECT 1 FROM public.skills s WHERE s.skill_key = r.skill_key);
    `);

    // Clear invalid/stale non-library skill_key values back to needs_mapping (never leave vague keys)
    await client.query(`
      UPDATE public.requirements r
         SET skill_key = NULL,
             mapping_status = 'needs_mapping'
       WHERE r.skill_key IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.skills s WHERE s.skill_key = r.skill_key);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS requirements_mapping_status_idx
        ON public.requirements (mapping_status);
    `);

    await client.query('COMMIT');
    console.log('Migration V43 completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V43 failed:', err);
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
