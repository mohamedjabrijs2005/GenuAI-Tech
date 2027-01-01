const express = require('express');
const pool = require('../database/pool');
const { authenticate, requireCandidate, requireCompany } = require('../middleware/auth');
const { mutationLimiter } = require('../middleware/rateLimiter');
const skillClaimController = require('../controllers/skillClaimController');
const { inspectEvidenceLink } = require('../utils/evidenceLinkChecker');
const {
  createSkillClaimsValidator,
  claimIdValidator,
  editClaimValidator,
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
router.patch('/:claimId', editClaimValidator, skillClaimController.editClaim);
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
companyRouter.get('/evidence/:evidenceId/signals', async (req, res) => {
  try {
    const companyId = req.companyMembership.company_id;
    const { evidenceId } = req.params;
    const result = await pool.query(
      `SELECT e.id, e.visibility, e.evidence_type, e.external_url, e.review_status
         FROM evidence e
         JOIN targets t ON t.id = e.target_id
        WHERE e.id = $1 AND t.company_id = $2`,
      [evidenceId, companyId]
    );
    const ev = result.rows[0];
    if (!ev) return res.status(404).json({ error: 'Evidence not found' });
    if (String(ev.visibility || 'SHARED').toUpperCase() === 'PRIVATE') {
      return res.status(403).json({ error: 'Forbidden: Private candidate evidence cannot be inspected.', code: 'PRIVATE_EVIDENCE' });
    }
    if (String(ev.review_status || '').toUpperCase() === 'WITHDRAWN') {
      return res.status(403).json({ error: 'Forbidden: Withdrawn evidence cannot be inspected.', code: 'WITHDRAWN_EVIDENCE' });
    }
    const probeGitHub = String(req.query.probe || '').toLowerCase() === 'true';
    const inspection = await inspectEvidenceLink(
      { url: ev.external_url, evidenceType: ev.evidence_type },
      { probeGitHub, fetchFn: probeGitHub ? fetch : null }
    );
    return res.json({ evidenceId: ev.id, reviewStatus: ev.review_status, ...inspection });
  } catch (err) {
    console.error('Inspect evidence link error:', err);
    return res.status(500).json({ error: 'Could not inspect evidence link' });
  }
});

module.exports = { router, companyRouter };
