const express = require('express');
const { authenticate, requireCandidate, requireCompany } = require('../middleware/auth');
const { mutationLimiter } = require('../middleware/rateLimiter');
const skillClaimController = require('../controllers/skillClaimController');
const {
  createSkillClaimsValidator,
  claimIdValidator,
  targetIdProofValidator,
  candidateIdParamValidator,
  submitSkillEvidenceValidator,
  verifyEvidenceValidator,
  createAppealValidator,
  resolveAppealValidator,
} = require('../validators/skillClaimValidator');

const router = express.Router();

router.use(authenticate, requireCandidate);

router.get('/', skillClaimController.listClaims);
router.get('/profile', skillClaimController.getCandidateSkillProfile);
router.post('/', createSkillClaimsValidator, skillClaimController.createClaims);
router.post('/evidence', mutationLimiter, submitSkillEvidenceValidator, skillClaimController.submitSkillEvidence);
router.post('/evidence/:evidenceId/appeal', mutationLimiter, createAppealValidator, skillClaimController.createAppeal);
router.get('/appeals', skillClaimController.listCandidateAppeals);
router.patch('/:claimId/confirm', claimIdValidator, skillClaimController.confirmClaim);
router.delete('/:claimId', claimIdValidator, skillClaimController.withdrawClaim);
router.get('/targets/:targetId/proof', targetIdProofValidator, skillClaimController.getTargetProof);

const companyRouter = express.Router();
companyRouter.use(authenticate, requireCompany);
companyRouter.get('/targets/:targetId/proof', targetIdProofValidator, skillClaimController.getCompanyTargetProof);
companyRouter.get('/candidates/:candidateId/profile', candidateIdParamValidator, skillClaimController.getCompanyCandidateSkillProfile);
companyRouter.post('/evidence/:evidenceId/verify', mutationLimiter, verifyEvidenceValidator, skillClaimController.verifyEvidence);
companyRouter.get('/appeals', skillClaimController.listCompanyAppeals);
companyRouter.post('/appeals/:appealId/resolve', mutationLimiter, resolveAppealValidator, skillClaimController.resolveAppeal);

module.exports = { router, companyRouter };
