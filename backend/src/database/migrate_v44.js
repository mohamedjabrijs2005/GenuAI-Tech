require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Migration V44 — Candidate Skill Verification System extensions.
 * Strictly additive: reuses skill_claims, evidence, target_skill_proof, audit_logs, skills.
 *
 * 1. Extends target_skill_proof CHECK constraints to support 'rejected' status/proof_level
 *    and adds separate assessment_performance vs project_ownership columns.
 * 2. Extends skill_claims with canonical skill_key, skill_category, verification_status,
 *    assessment attempt link, reviewer verification metadata, and project ownership status.
 * 3. Extends evidence with skill_key, skill_claim_id, proof_dimension, visibility (PRIVATE|SHARED),
 *    verification_method, metadata, and integrity_signals (review signals only).
 * 4. Adds skill_verification_appeals table for explainable corrections and appeals.
 */
async function run() {
  const client = await pool.connect();
  try {
    console.log('Running Migration V44 (Candidate Skill Verification System)...');
    await client.query('BEGIN');

    // 1. target_skill_proof — allow 'rejected' + separate proof dimension fields
    await client.query(`
      ALTER TABLE target_skill_proof DROP CONSTRAINT IF EXISTS target_skill_proof_proof_level_check;
      ALTER TABLE target_skill_proof
        ADD CONSTRAINT target_skill_proof_proof_level_check
        CHECK (proof_level IN ('not_assessed', 'claimed', 'assessed', 'verified', 'rejected', 'not_a_skill', 'needs_mapping'));

      ALTER TABLE target_skill_proof DROP CONSTRAINT IF EXISTS target_skill_proof_status_check;
      ALTER TABLE target_skill_proof
        ADD CONSTRAINT target_skill_proof_status_check
        CHECK (status IN ('meets', 'partial', 'missing', 'trainable', 'rejected', 'not_a_skill', 'needs_mapping'));

      ALTER TABLE target_skill_proof ADD COLUMN IF NOT EXISTS assessment_attempt_id UUID;
      ALTER TABLE target_skill_proof ADD COLUMN IF NOT EXISTS assessment_status VARCHAR(30) DEFAULT 'not_assessed';
      ALTER TABLE target_skill_proof ADD COLUMN IF NOT EXISTS project_ownership_status VARCHAR(30) DEFAULT 'not_verified';
      ALTER TABLE target_skill_proof ADD COLUMN IF NOT EXISTS verification_method VARCHAR(60);
      ALTER TABLE target_skill_proof ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
      ALTER TABLE target_skill_proof ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES users(id) ON DELETE SET NULL;
      ALTER TABLE target_skill_proof ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
      ALTER TABLE target_skill_proof ADD COLUMN IF NOT EXISTS evidence_types JSONB DEFAULT '[]'::jsonb;
    `);
    console.log('target_skill_proof extended.');

    // 2. skill_claims — canonical key, category, explicit verification status & proof metadata
    await client.query(`
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS skill_key VARCHAR(120);
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS skill_category VARCHAR(120);
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS verification_status VARCHAR(30) NOT NULL DEFAULT 'CLAIMED';
      ALTER TABLE skill_claims DROP CONSTRAINT IF EXISTS skill_claims_verification_status_check;
      ALTER TABLE skill_claims
        ADD CONSTRAINT skill_claims_verification_status_check
        CHECK (verification_status IN ('NOT_ASSESSED', 'CLAIMED', 'ASSESSED', 'VERIFIED', 'REJECTED'));
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS assessment_attempt_id UUID;
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS assessment_score NUMERIC(5,2);
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS assessment_date TIMESTAMPTZ;
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS verified_evidence_id UUID;
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS verification_method VARCHAR(60);
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES users(id) ON DELETE SET NULL;
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
      ALTER TABLE skill_claims ADD COLUMN IF NOT EXISTS project_ownership_status VARCHAR(30) NOT NULL DEFAULT 'NOT_VERIFIED';

      CREATE INDEX IF NOT EXISTS idx_skill_claims_skill_key ON skill_claims(skill_key);
      CREATE INDEX IF NOT EXISTS idx_skill_claims_status ON skill_claims(verification_status);
    `);
    console.log('skill_claims extended.');

    // 3. evidence — proof dimension separation, privacy visibility, verification method, review signals
    await client.query(`
      ALTER TABLE evidence ADD COLUMN IF NOT EXISTS skill_key VARCHAR(120);
      ALTER TABLE evidence ADD COLUMN IF NOT EXISTS skill_claim_id UUID REFERENCES skill_claims(id) ON DELETE SET NULL;
      ALTER TABLE evidence ADD COLUMN IF NOT EXISTS proof_dimension VARCHAR(30) NOT NULL DEFAULT 'PROJECT_OWNERSHIP';
      ALTER TABLE evidence DROP CONSTRAINT IF EXISTS evidence_proof_dimension_check;
      ALTER TABLE evidence
        ADD CONSTRAINT evidence_proof_dimension_check
        CHECK (proof_dimension IN ('ASSESSMENT_PERFORMANCE', 'PROJECT_OWNERSHIP', 'REVIEWER_VERIFICATION'));
      ALTER TABLE evidence ADD COLUMN IF NOT EXISTS visibility VARCHAR(20) NOT NULL DEFAULT 'SHARED';
      ALTER TABLE evidence DROP CONSTRAINT IF EXISTS evidence_visibility_check;
      ALTER TABLE evidence
        ADD CONSTRAINT evidence_visibility_check
        CHECK (visibility IN ('PRIVATE', 'SHARED'));
      ALTER TABLE evidence ADD COLUMN IF NOT EXISTS verification_method VARCHAR(60);
      ALTER TABLE evidence ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
      ALTER TABLE evidence ADD COLUMN IF NOT EXISTS integrity_signals JSONB DEFAULT '[]'::jsonb;

      CREATE INDEX IF NOT EXISTS idx_evidence_skill_key ON evidence(skill_key);
      CREATE INDEX IF NOT EXISTS idx_evidence_skill_claim ON evidence(skill_claim_id);
      CREATE INDEX IF NOT EXISTS idx_evidence_visibility ON evidence(visibility);
    `);
    console.log('evidence extended.');

    // 4. skill_verification_appeals — correction/appeal workflow for disputed or rejected decisions
    await client.query(`
      CREATE TABLE IF NOT EXISTS skill_verification_appeals (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
        skill_claim_id UUID REFERENCES skill_claims(id) ON DELETE SET NULL,
        candidate_id UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
        reason TEXT NOT NULL,
        supporting_url VARCHAR(500),
        status VARCHAR(30) NOT NULL DEFAULT 'OPEN'
          CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'UPHELD', 'REVERSED')),
        resolution_note TEXT,
        resolved_by UUID REFERENCES users(id) ON DELETE SET NULL,
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_sva_evidence ON skill_verification_appeals(evidence_id);
      CREATE INDEX IF NOT EXISTS idx_sva_candidate ON skill_verification_appeals(candidate_id);
      CREATE INDEX IF NOT EXISTS idx_sva_company ON skill_verification_appeals(company_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_sva_one_open_per_evidence
        ON skill_verification_appeals(evidence_id)
        WHERE status IN ('OPEN', 'UNDER_REVIEW');
    `);
    console.log('skill_verification_appeals table ensured.');

    await client.query('COMMIT');
    console.log('Migration V44 completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration V44 failed:', err);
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
