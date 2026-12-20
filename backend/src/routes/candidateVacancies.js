const express = require('express');
const { authenticate, requireCandidate } = require('../middleware/auth');
const { sendSuccess, sendError } = require('../utils/apiResponse');
const vacancyRankingService = require('../services/vacancyRankingService');

const router = express.Router();
router.use(authenticate, requireCandidate);

router.get('/ranked', async (req, res) => {
  try {
    const { hasConfirmedSkills, vacancies } = await vacancyRankingService.getRankedVacancies(req.candidateId);
    return sendSuccess(res, { hasConfirmedSkills, vacancies });
  } catch (err) {
    console.error('Ranked vacancies error:', err);
    return sendError(res, { statusCode: 500, error: 'Could not load vacancies', code: 'VACANCY_RANK_ERROR' });
  }
});

module.exports = { router };
