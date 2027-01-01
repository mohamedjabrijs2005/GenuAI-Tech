const skillClaimService = require('../services/skillClaimService');
const { sendSuccess, sendError } = require('../utils/apiResponse');

async function listClaims(req, res) {
  try {
    const claims = await skillClaimService.listClaims(req.candidateId);
    return sendSuccess(res, { claims });
  } catch (err) {
    console.error('List skill claims error:', err);
    return sendError(res, { statusCode: 500, error: 'Failed to fetch skill claims' });
  }
}

async function createClaims(req, res) {
  try {
    const claims = await skillClaimService.createClaims(req.candidateId, req.user, req.body.claims);
    return sendSuccess(res, {
      claims,
      message: 'Claims saved. Confirm each claim to use it for matching.',
    }, 201);
  } catch (err) {
    console.error('Create skill claims error:', err);
    return sendError(res, { statusCode: err.statusCode || 500, error: err.message || 'Failed to create skill claims', code: 'SKILL_CLAIM_ERROR' });
  }
}

async function confirmClaim(req, res) {
  try {
    const claim = await skillClaimService.confirmClaim(req.params.claimId, req.candidateId, req.user);
    if (!claim) {
      return sendError(res, { statusCode: 404, error: 'Claim not found', code: 'NOT_FOUND' });
    }
    return sendSuccess(res, { claim, message: 'Claim confirmed' });
  } catch (err) {
    console.error('Confirm skill claim error:', err);
    return sendError(res, { statusCode: 500, error: 'Failed to confirm claim' });
  }
}

async function withdrawClaim(req, res) {
  try {
    const ok = await skillClaimService.withdrawClaim(req.params.claimId, req.candidateId, req.user);
    if (!ok) {
      return sendError(res, { statusCode: 404, error: 'Claim not found', code: 'NOT_FOUND' });
    }
    return sendSuccess(res, { message: 'Claim withdrawn' });
  } catch (err) {
    console.error('Withdraw skill claim error:', err);
    return sendError(res, { statusCode: 500, error: 'Failed to withdraw claim' });
  }
}

async function editClaim(req, res) {
  try {
    const claim = await skillClaimService.editClaim(
      req.candidateId,
      req.params.claimId,
      { skill_name: req.body.skill_name ?? req.body.skillName },
      req.user
    );
    if (!claim) {
      return sendError(res, { statusCode: 404, error: 'Claim not found', code: 'NOT_FOUND' });
    }
    return sendSuccess(res, { claim, message: 'Claim updated' });
  } catch (err) {
    console.error('Edit skill claim error:', err);
    return sendError(res, {
      statusCode: err.statusCode || 500,
      error: err.message || 'Failed to update claim',
      code: err.code || 'SKILL_CLAIM_ERROR',
    });
  }
}

async function getTargetProof(req, res) {
  try {
    const proof = await skillClaimService.getTargetProof(req.params.targetId, req.candidateId);
    if (!proof) {
      return sendError(res, { statusCode: 404, error: 'Target not found', code: 'NOT_FOUND' });
    }
    return sendSuccess(res, proof);
  } catch (err) {
    console.error('Candidate proof error:', err);
    return sendError(res, { statusCode: 500, error: 'Failed to compute proof levels' });
  }
}

const skillVerificationService = require('../services/skillVerificationService');

async function getCompanyTargetProof(req, res) {
  try {
    const companyId = req.companyMembership.company_id;
    const proof = await skillClaimService.getCompanyTargetProof(req.params.targetId, companyId);
    if (!proof) {
      return sendError(res, { statusCode: 404, error: 'Target not found', code: 'NOT_FOUND' });
    }
    return sendSuccess(res, proof);
  } catch (err) {
    console.error('Company target proof error:', err);
    return sendError(res, { statusCode: 500, error: 'Failed to compute proof levels' });
  }
}

async function getCandidateSkillProfile(req, res) {
  try {
    const profile = await skillVerificationService.getCandidateSkillProfile(req.candidateId, { viewer: 'candidate' });
    return sendSuccess(res, profile);
  } catch (err) {
    console.error('Candidate skill profile error:', err);
    return sendError(res, { statusCode: err.statusCode || 500, error: err.message || 'Failed to load skill profile', code: err.code || 'PROFILE_ERROR' });
  }
}

async function submitSkillEvidence(req, res) {
  try {
    const evidence = await skillVerificationService.submitSkillEvidence(req.candidateId, req.user, req.body);
    return sendSuccess(res, {
      evidence,
      message: 'Evidence submitted for verification review.',
    }, 201);
  } catch (err) {
    console.error('Submit skill evidence error:', err);
    return sendError(res, { statusCode: err.statusCode || 500, error: err.message || 'Failed to submit evidence', code: err.code || 'EVIDENCE_ERROR' });
  }
}

async function createAppeal(req, res) {
  try {
    const appeal = await skillVerificationService.createVerificationAppeal(
      req.params.evidenceId,
      req.candidateId,
      req.user,
      { reason: req.body.reason, supportingUrl: req.body.supportingUrl }
    );
    return sendSuccess(res, { appeal, message: 'Appeal submitted for reviewer reconsideration.' }, 201);
  } catch (err) {
    console.error('Create verification appeal error:', err);
    return sendError(res, { statusCode: err.statusCode || 500, error: err.message || 'Failed to submit appeal', code: err.code || 'APPEAL_ERROR' });
  }
}

async function listCandidateAppeals(req, res) {
  try {
    const appeals = await skillVerificationService.listCandidateAppeals(req.candidateId);
    return sendSuccess(res, { appeals });
  } catch (err) {
    console.error('List candidate appeals error:', err);
    return sendError(res, { statusCode: 500, error: 'Failed to load appeals' });
  }
}

async function getCompanyCandidateSkillProfile(req, res) {
  try {
    const companyId = req.companyMembership.company_id;
    const profile = await skillVerificationService.getCandidateSkillProfile(req.params.candidateId, {
      viewer: 'company',
      companyId,
    });
    return sendSuccess(res, profile);
  } catch (err) {
    console.error('Company candidate skill profile error:', err);
    return sendError(res, { statusCode: err.statusCode || 500, error: err.message || 'Failed to load candidate skill profile', code: err.code || 'PROFILE_ERROR' });
  }
}

async function verifyEvidence(req, res) {
  try {
    const result = await skillVerificationService.reviewEvidenceDecision(
      req.params.evidenceId,
      req.user,
      {
        companyMembership: req.companyMembership,
        decision: req.body.decision,
        verificationMethod: req.body.verificationMethod || null,
        reviewerNote: req.body.reviewerNote ?? req.body.note ?? null,
      }
    );
    return sendSuccess(res, {
      ...result,
      message: `Evidence decision recorded: ${result.evidence.review_status}`,
    });
  } catch (err) {
    console.error('Verify evidence error:', err);
    return sendError(res, { statusCode: err.statusCode || 500, error: err.message || 'Failed to record verification decision', code: err.code || 'VERIFICATION_ERROR' });
  }
}

async function listCompanyAppeals(req, res) {
  try {
    const appeals = await skillVerificationService.listCompanyAppeals(req.companyMembership.company_id);
    return sendSuccess(res, { appeals });
  } catch (err) {
    console.error('List company appeals error:', err);
    return sendError(res, { statusCode: 500, error: 'Failed to load verification appeals' });
  }
}

async function resolveAppeal(req, res) {
  try {
    const result = await skillVerificationService.resolveVerificationAppeal(
      req.params.appealId,
      req.user,
      {
        companyMembership: req.companyMembership,
        decision: req.body.decision,
        resolutionNote: req.body.resolutionNote,
        verificationMethod: req.body.verificationMethod || null,
      }
    );
    return sendSuccess(res, {
      ...result,
      message: `Appeal resolved: ${result.appeal.status}`,
    });
  } catch (err) {
    console.error('Resolve appeal error:', err);
    return sendError(res, { statusCode: err.statusCode || 500, error: err.message || 'Failed to resolve appeal', code: err.code || 'APPEAL_ERROR' });
  }
}

module.exports = {
  listClaims,
  createClaims,
  confirmClaim,
  withdrawClaim,
  editClaim,
  getTargetProof,
  getCompanyTargetProof,
  getCandidateSkillProfile,
  submitSkillEvidence,
  createAppeal,
  listCandidateAppeals,
  getCompanyCandidateSkillProfile,
  verifyEvidence,
  listCompanyAppeals,
  resolveAppeal,
};
