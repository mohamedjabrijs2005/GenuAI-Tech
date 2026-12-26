const express = require('express');
const { body, param } = require('express-validator');
const { authenticate, requireCandidate } = require('../middleware/auth');
const { handleValidationErrors } = require('../validators/common');
const { sendSuccess, sendError } = require('../utils/apiResponse');
const { uploadLimiter } = require('../middleware/rateLimiter');
const resumeService = require('../services/resumeService');

const ALLOWED_DOWNLOAD_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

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
  uploadLimiter,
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

router.get(
  '/:id/download',
  [param('id').isUUID(), handleValidationErrors],
  async (req, res) => {
    try {
      const file = await resumeService.downloadResumeFile(req.params.id, req.candidateId);
      if (!file || !file.file_data) {
        return sendError(res, { statusCode: 404, error: 'Resume file not found', code: 'NOT_FOUND' });
      }
      const rawMime = String(file.mime_type || '').toLowerCase().trim();
      const safeMime = ALLOWED_DOWNLOAD_MIMES.has(rawMime) ? rawMime : 'application/octet-stream';
      const safeDownloadName = resumeService.sanitizeFileName(file.file_name || 'resume');
      res.setHeader('Content-Type', safeMime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
      return res.send(file.file_data);
    } catch (err) {
      console.error('Download resume error:', err);
      return sendError(res, { statusCode: 500, error: 'Failed to download resume' });
    }
  }
);

// Get suggested skills for one of the candidate's resumes
router.get(
  '/:id/skills',
  [param('id').isUUID(), handleValidationErrors],
  async (req, res) => {
    try {
      const data = await resumeService.getSuggestedSkills(req.candidateId, req.params.id);
      return sendSuccess(res, data);
    } catch (err) {
      return sendError(res, {
        statusCode: err.statusCode || 500,
        error: err.message || 'Failed to load resume skills',
        code: 'RESUME_SKILLS_ERROR',
      });
    }
  }
);

// Candidate confirms which skills are real (only these become claimed)
router.post(
  '/:id/skills/confirm',
  [
    param('id').isUUID(),
    body('confirmed').isArray({ max: 100 }),
    body('confirmed.*').isString().trim().isLength({ min: 1, max: 60 }),
    handleValidationErrors,
  ],
  async (req, res) => {
    try {
      const data = await resumeService.confirmSkills(
        req.candidateId,
        req.params.id,
        req.body.confirmed
      );
      return sendSuccess(res, data);
    } catch (err) {
      return sendError(res, {
        statusCode: err.statusCode || 500,
        error: err.message || 'Failed to confirm resume skills',
        code: 'RESUME_SKILLS_ERROR',
      });
    }
  }
);

module.exports = { router };
