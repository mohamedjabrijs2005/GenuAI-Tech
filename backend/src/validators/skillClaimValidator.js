const { body } = require('express-validator');
const { handleValidationErrors, uuidParam } = require('./common');

const createSkillClaimsValidator = [
  body('claims').isArray({ min: 1, max: 50 }).withMessage('Provide claims array (1-50 items)'),
  body('claims.*.skillName').trim().notEmpty().withMessage('skillName is required').isLength({ max: 255 }),
  body('claims.*.claimText').optional({ nullable: true }).isString().isLength({ max: 1000 }),
  body('claims.*.source').optional().isIn(['resume', 'profile', 'manual']).withMessage('source must be resume, profile, or manual'),
  handleValidationErrors,
];

const claimIdValidator = [
  uuidParam('claimId'),
  handleValidationErrors,
];

const editClaimValidator = [
  uuidParam('claimId'),
  body('skill_name').optional({ nullable: true }).isString().trim().isLength({ min: 1, max: 255 }),
  body('skillName').optional({ nullable: true }).isString().trim().isLength({ min: 1, max: 255 }),
  body().custom((value) => {
    const raw = String(value?.skill_name ?? value?.skillName ?? '').trim();
    if (!raw) throw new Error('skill_name is required');
    return true;
  }),
  handleValidationErrors,
];

const {
  EVIDENCE_TYPES,
  VERIFICATION_METHODS,
  REVIEWER_DECISIONS,
} = require('../config/skillVerification');

const targetIdProofValidator = [
  uuidParam('targetId'),
  handleValidationErrors,
];

const candidateIdParamValidator = [
  uuidParam('candidateId'),
  handleValidationErrors,
];

const submitSkillEvidenceValidator = [
  body('skillName').optional({ nullable: true }).isString().trim().isLength({ max: 255 }),
  body('requirementId').optional({ nullable: true }).isUUID().withMessage('requirementId must be a valid UUID'),
  body('targetId').optional({ nullable: true }).isUUID().withMessage('targetId must be a valid UUID'),
  body('skillClaimId').optional({ nullable: true }).isUUID().withMessage('skillClaimId must be a valid UUID'),
  body('evidenceType').optional().isIn(EVIDENCE_TYPES).withMessage(`evidenceType must be one of: ${EVIDENCE_TYPES.join(', ')}`),
  body('visibility').optional().isIn(['PRIVATE', 'SHARED']).withMessage('visibility must be PRIVATE or SHARED'),
  body('title').trim().notEmpty().withMessage('title is required').isLength({ max: 255 }),
  body('description').optional({ nullable: true }).isString().isLength({ max: 4000 }),
  body('externalUrl').optional({ nullable: true }).isString().isLength({ max: 500 }),
  body('fileUrl').optional({ nullable: true }).isString().isLength({ max: 500 }),
  body('fileHash').optional({ nullable: true }).isString().isLength({ max: 128 }),
  handleValidationErrors,
];

const verifyEvidenceValidator = [
  uuidParam('evidenceId'),
  body('decision')
    .isIn(['ACCEPT', 'REJECT', ...REVIEWER_DECISIONS])
    .withMessage(`decision must be one of: ACCEPT, REJECT, ${REVIEWER_DECISIONS.join(', ')}`),
  body('verificationMethod').optional({ nullable: true }).isIn(VERIFICATION_METHODS).withMessage(`verificationMethod must be one of: ${VERIFICATION_METHODS.join(', ')}`),
  body('reviewerNote').optional({ nullable: true }).isString().isLength({ max: 2000 }),
  body('note').optional({ nullable: true }).isString().isLength({ max: 2000 }),
  handleValidationErrors,
];

const createAppealValidator = [
  uuidParam('evidenceId'),
  body('reason').trim().isLength({ min: 10, max: 2000 }).withMessage('Appeal reason must be 10-2000 characters'),
  body('supportingUrl').optional({ nullable: true }).isString().isLength({ max: 500 }),
  handleValidationErrors,
];

const resolveAppealValidator = [
  uuidParam('appealId'),
  body('decision').isIn(['UPHELD', 'REVERSED']).withMessage('decision must be UPHELD or REVERSED'),
  body('resolutionNote').trim().isLength({ min: 3, max: 2000 }).withMessage('resolutionNote is required'),
  body('verificationMethod').optional({ nullable: true }).isIn(VERIFICATION_METHODS),
  handleValidationErrors,
];

module.exports = {
  createSkillClaimsValidator,
  claimIdValidator,
  editClaimValidator,
  targetIdProofValidator,
  candidateIdParamValidator,
  submitSkillEvidenceValidator,
  verifyEvidenceValidator,
  createAppealValidator,
  resolveAppealValidator,
};
