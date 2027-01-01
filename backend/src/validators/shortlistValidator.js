const { body } = require('express-validator');
const { handleValidationErrors, uuidParam } = require('./common');

const shortlistGetValidator = [
  uuidParam('vacancyId'),
  handleValidationErrors,
];

const shortlistOverrideValidator = [
  uuidParam('vacancyId'),
  uuidParam('targetId'),
  body('overrideRank').optional({ nullable: true }).isInt({ min: 1, max: 10000 }).withMessage('overrideRank must be a positive integer'),
  body('overrideFit').optional({ nullable: true }).isIn(['strong', 'promising', 'partial', 'not_ready']).withMessage('Invalid overrideFit'),
  body('reason').trim().notEmpty().withMessage('Override reason is required').isLength({ max: 2000 }),
  handleValidationErrors,
];

const { MIN_DECISION_REASON_LENGTH } = require('../config/v1Decision');

const hiringOutcomeValidator = [
  uuidParam('vacancyId'),
  uuidParam('targetId'),
  body('decision')
    .trim()
    .notEmpty().withMessage('Decision is required')
    .custom((v) => ['shortlisted', 'rejected', 'offered', 'joined', 'on_hold', 'hold'].includes(String(v).toLowerCase()))
    .withMessage('Invalid decision. Allowed: shortlisted, rejected, hold, on_hold, offered, joined'),
  body('reasonCode').optional({ nullable: true }).trim().isLength({ max: 100 }),
  body('reason').optional({ nullable: true }).isString().isLength({ max: 4000 }),
  body('notes').optional({ nullable: true }).isString().isLength({ max: 4000 }),
  body().custom((val) => {
    const raw = val?.reason !== undefined && val?.reason !== null ? val.reason : val?.notes;
    if (String(raw || '').trim().length < MIN_DECISION_REASON_LENGTH) {
      throw new Error(`Decision reason is required and must be at least ${MIN_DECISION_REASON_LENGTH} characters.`);
    }
    return true;
  }),
  handleValidationErrors,
];

const interviewStageValidator = [
  uuidParam('vacancyId'),
  uuidParam('targetId'),
  body('stage')
    .trim()
    .notEmpty().withMessage('Interview stage is required')
    .custom((v) => ['not_started', 'screening', 'technical_round', 'final_round', 'offer_stage', 'completed'].includes(String(v).toLowerCase()))
    .withMessage('Invalid interview stage'),
  body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 }),
  handleValidationErrors,
];

module.exports = {
  shortlistGetValidator,
  shortlistOverrideValidator,
  hiringOutcomeValidator,
  interviewStageValidator,
};
