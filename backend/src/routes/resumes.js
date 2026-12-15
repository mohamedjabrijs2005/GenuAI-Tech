const express = require('express');
const { body, param } = require('express-validator');
const { authenticate, requireCandidate } = require('../middleware/auth');
const { handleValidationErrors } = require('../validators/common');
const { sendSuccess, sendError } = require('../utils/apiResponse');
const resumeService = require('../services/resumeService');

const router = express.Router();
router.use(authenticate, requireCandidate);

router.get('/latest', async (req, res) => {
  try {
    const data = await resumeService.getLatestParsedResume(req.candidateId);
    return sendSuccess(res, data);
  } catch (err) {
    console.error('Get latest resume error:', err);
    return sendError(res, { statusCode: 500, error: 'Failed to load resume' });
  }
});

router.post(
  '/upload',
  [
    body('fileName').isString().trim().notEmpty(),
    body('mimeType').optional().isString().trim(),
    body('fileBase64').isString().notEmpty(),
    handleValidationErrors,
  ],
  async (req, res) => {
    try {
      const data = await resumeService.uploadAndParseResume(req.candidateId, req.user, req.body);
      return sendSuccess(res, {
        ...data,
        message: 'Resume uploaded and parsed. Confirm or remove each extracted skill.',
      }, 201);
    } catch (err) {
      console.error('Upload resume error:', err);
      return sendError(res, {
        statusCode: err.statusCode || 500,
        error: err.message || 'Failed to parse resume',
        code: 'RESUME_UPLOAD_ERROR',
      });
    }
  }
);

router.post(
  '/confirm-skills',
  [
    body('parsedResumeId').optional({ nullable: true }).isUUID(),
    body('acceptSkillIds').optional().isArray(),
    body('removeSkillIds').optional().isArray(),
    handleValidationErrors,
  ],
  async (req, res) => {
    try {
      const data = await resumeService.confirmOrRemoveParsedSkills(req.candidateId, req.user, req.body || {});
      return sendSuccess(res, {
        ...data,
        message: 'Parsed resume skills updated as claimed.',
      });
    } catch (err) {
      console.error('Confirm resume skills error:', err);
      return sendError(res, { statusCode: 500, error: 'Failed to update resume skill confirmations' });
    }
  }
);

router.get(
  '/:id/download',
  [param('id').isUUID(), handleValidationErrors],
  async (req, res) => {
    try {
      const file = await resumeService.downloadResumeFile(req.params.id, req.candidateId);
      if (!file || !file.file_data) {
        return sendError(res, { statusCode: 404, error: 'Resume file not found', code: 'NOT_FOUND' });
      }
      res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${String(file.file_name || 'resume').replace(/"/g, '')}"`);
      return res.send(file.file_data);
    } catch (err) {
      console.error('Download resume error:', err);
      return sendError(res, { statusCode: 500, error: 'Failed to download resume' });
    }
  }
);

module.exports = { router };
