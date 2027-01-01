const pool = require('../database/pool');
const vacancyChecklistService = require('../services/vacancyChecklistService');
const { sendSuccess, sendError } = require('../utils/apiResponse');
const { validateVacancyRequirements } = require('../validators/v1RequirementRules');

async function getChecklist(req, res) {
  try {
    const companyId = req.companyMembership.company_id;
    const data = await vacancyChecklistService.getChecklist(req.params.id, companyId);
    if (!data) {
      return sendError(res, { statusCode: 404, error: 'Vacancy not found or access denied', code: 'NOT_FOUND' });
    }
    return sendSuccess(res, data);
  } catch (err) {
    console.error('Get checklist error:', err);
    return sendError(res, { statusCode: err.statusCode || 500, error: err.message || 'Failed to load checklist', code: 'CHECKLIST_ERROR' });
  }
}

async function generateChecklist(req, res) {
  try {
    const companyId = req.companyMembership.company_id;
    const result = await vacancyChecklistService.generateChecklist(
      req.params.id,
      companyId,
      req.user,
      req.body || {}
    );
    return sendSuccess(res, {
      ...result,
      message: 'Skill checklist generated',
    }, 201);
  } catch (err) {
    console.error('Generate checklist error:', err);
    return sendError(res, { statusCode: err.statusCode || 500, error: err.message || 'Failed to generate checklist', code: err.code || 'CHECKLIST_ERROR' });
  }
}

async function updateChecklistItems(req, res) {
  try {
    const companyId = req.companyMembership.company_id;
    const result = await vacancyChecklistService.updateChecklistItems(
      req.params.id,
      companyId,
      req.user,
      req.body.items
    );
    return sendSuccess(res, {
      ...result,
      message: 'Checklist items updated',
    });
  } catch (err) {
    console.error('Update checklist items error:', err);
    return sendError(res, { statusCode: err.statusCode || 500, error: err.message || 'Failed to update checklist', code: 'CHECKLIST_ERROR' });
  }
}

async function approveChecklist(req, res) {
  try {
    const companyId = req.companyMembership.company_id;
    const result = await vacancyChecklistService.approveChecklist(
      req.params.id,
      companyId,
      req.user,
      { notes: req.body?.notes, lockNow: Boolean(req.body?.lockNow) }
    );
    return sendSuccess(res, {
      ...result,
      message: result.checklist.status === 'locked' ? 'Checklist approved and locked' : 'Checklist approved',
    });
  } catch (err) {
    console.error('Approve checklist error:', err);
    return sendError(res, {
      statusCode: err.statusCode || 500,
      error: err.message || 'Failed to approve checklist',
      code: err.code || 'CHECKLIST_ERROR',
      details: err.blockers ? { blockers: err.blockers } : undefined,
    });
  }
}

async function lockChecklist(req, res) {
  try {
    const companyId = req.companyMembership.company_id;
    const result = await vacancyChecklistService.lockChecklist(
      req.params.id,
      companyId,
      req.user,
      { notes: req.body?.notes }
    );
    return sendSuccess(res, {
      ...result,
      message: 'Checklist locked',
    });
  } catch (err) {
    console.error('Lock checklist error:', err);
    return sendError(res, {
      statusCode: err.statusCode || 500,
      error: err.message || 'Failed to lock checklist',
      code: err.code || 'CHECKLIST_ERROR',
      details: err.blockers ? { blockers: err.blockers } : undefined,
    });
  }
}

async function getRequirements(req, res) {
  try {
    const companyId = req.companyMembership.company_id;
    const result = await pool.query(
      `SELECT r.* FROM requirements r
       JOIN company_roles cr ON cr.id = r.role_id
       WHERE r.role_id = $1 AND cr.company_id = $2 ORDER BY r.display_order ASC, r.created_at ASC`,
      [req.params.id, companyId]
    );
    return sendSuccess(res, { requirements: result.rows });
  } catch (err) {
    console.error('Get requirements error:', err);
    return sendError(res, { statusCode: 500, error: 'Failed to fetch requirements' });
  }
}

async function createRequirement(req, res) {
  try {
    const companyId = req.companyMembership.company_id;
    const roleId = req.params.id;
    const {
      name,
      description,
      category,
      reqType,
      priority,
      proficiency,
      evalMethod,
      evaluationMethods,
      requirementType,
      importance,
      weight,
      skillKey,
      mappingStatus,
      nonSkillReason,
    } = req.body;

    const vacCheck = await pool.query(
      'SELECT id, status FROM company_roles WHERE id = $1 AND company_id = $2',
      [roleId, companyId]
    );
    if (vacCheck.rowCount === 0) {
      return res.status(404).json({ error: 'Vacancy not found in your company' });
    }

    const clCheck = await pool.query(
      `SELECT status FROM vacancy_skill_checklists WHERE vacancy_id = $1 ORDER BY version DESC LIMIT 1`,
      [roleId]
    );
    if (clCheck.rowCount > 0 && clCheck.rows[0].status === 'locked') {
      return res.status(409).json({ error: 'Checklist is locked and cannot be modified' });
    }

    const { loadSkillLibrary } = require('../services/skillLibraryService');
    const skillLib = await loadSkillLibrary(pool);
    const cleanSkillKey = typeof skillKey === 'string' && skillKey.trim()
      ? skillKey.trim().toLowerCase().replace(/\s+/g, ' ')
      : null;
    if (cleanSkillKey && !skillLib.skillKeys.has(cleanSkillKey)) {
      return res.status(422).json({ error: `Unknown skill_key "${cleanSkillKey}". Select a canonical skill from the skill library.` });
    }
    const cleanNonSkillReason = typeof nonSkillReason === 'string' && nonSkillReason.trim()
      ? nonSkillReason.trim()
      : null;
    let resolvedMappingStatus = 'needs_mapping';
    if (String(mappingStatus || '').toLowerCase() === 'non_skill' && cleanNonSkillReason) {
      resolvedMappingStatus = 'non_skill';
    } else if (cleanSkillKey) {
      resolvedMappingStatus = 'mapped';
    }

    const rawReqType = String(reqType || req.body.type || importance || 'Required').trim().toUpperCase();
    const normalizedReqType = (rawReqType.includes('PREF') || rawReqType.includes('OPT') || rawReqType.includes('NICE') || rawReqType.includes('GOOD'))
      ? 'Preferred'
      : 'Required';
    const normalizedImportance = importance || normalizedReqType.toUpperCase();
    const normalizedType = requirementType || (category ? category.toUpperCase() : 'SKILL');
    const finalEvalMethod = evalMethod || req.body.method || 'Official Technical Assessment';
    const normalizedEvalMethods = evaluationMethods || [finalEvalMethod || 'ASSESSMENT'];

    const existingReqsRes = await pool.query(
      'SELECT id, name, skill_key, req_type, importance FROM requirements WHERE role_id = $1 AND company_id = $2',
      [roleId, companyId]
    );
    const v1Check = validateVacancyRequirements(
      existingReqsRes.rows,
      [{ name, skillKey: cleanSkillKey, reqType: normalizedReqType, importance: normalizedImportance }],
      { aliasMap: skillLib.aliasMap }
    );
    if (!v1Check.ok) {
      return res.status(v1Check.statusCode || 400).json({ error: v1Check.error, code: v1Check.code });
    }
    const derivedSkillKey = cleanSkillKey || v1Check.normalized[0]?.normalizedSkillKey || null;

    const result = await pool.query(
      `INSERT INTO requirements
       (role_id, company_id, name, description, category, req_type, priority,
        proficiency, eval_method, requirement_type, importance, evaluation_methods, weight,
        skill_key, mapping_status, non_skill_reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [
        roleId,
        companyId,
        name,
        description || null,
        category || 'Technical',
        normalizedReqType,
        priority || 'High',
        proficiency || 'Intermediate',
        finalEvalMethod,
        normalizedType,
        normalizedImportance,
        JSON.stringify(normalizedEvalMethods),
        weight || 1.0,
        resolvedMappingStatus === 'mapped' ? cleanSkillKey : (derivedSkillKey && resolvedMappingStatus !== 'non_skill' ? derivedSkillKey : null),
        resolvedMappingStatus,
        resolvedMappingStatus === 'non_skill' ? cleanNonSkillReason : null,
      ]
    );

    return res.status(201).json({ requirement: result.rows[0] });
  } catch (err) {
    console.error('Create requirement error:', err);
    return res.status(500).json({ error: 'Failed to create requirement' });
  }
}

async function updateRequirement(req, res) {
  try {
    const companyId = req.companyMembership.company_id;
    const { id: roleId, reqId } = req.params;
    const {
      name, description, category, reqType, type, priority, proficiency, evalMethod, method, importance,
      skillKey, mappingStatus, nonSkillReason,
    } = req.body;

    const vacCheck = await pool.query(
      'SELECT id FROM company_roles WHERE id = $1 AND company_id = $2',
      [roleId, companyId]
    );
    if (vacCheck.rowCount === 0) {
      return res.status(404).json({ error: 'Vacancy not found in your company' });
    }

    const clCheck = await pool.query(
      `SELECT status FROM vacancy_skill_checklists WHERE vacancy_id = $1 ORDER BY version DESC LIMIT 1`,
      [roleId]
    );
    if (clCheck.rowCount > 0 && clCheck.rows[0].status === 'locked') {
      return res.status(409).json({ error: 'Checklist is locked and cannot be modified' });
    }

    const hasMappingUpdate = skillKey !== undefined || mappingStatus !== undefined || nonSkillReason !== undefined;
    let nextSkillKey = null;
    let nextMappingStatus = null;
    let nextNonSkillReason = null;

    if (hasMappingUpdate) {
      const { loadSkillLibrary } = require('../services/skillLibraryService');
      const skillLib = await loadSkillLibrary(pool);
      const cleanKey = typeof skillKey === 'string' && skillKey.trim()
        ? skillKey.trim().toLowerCase().replace(/\s+/g, ' ')
        : null;
      if (cleanKey && !skillLib.skillKeys.has(cleanKey)) {
        return res.status(422).json({ error: `Unknown skill_key "${cleanKey}". Select a canonical skill from the skill library.` });
      }
      const cleanReason = typeof nonSkillReason === 'string' && nonSkillReason.trim()
        ? nonSkillReason.trim()
        : null;
      const requestedStatus = String(mappingStatus || '').toLowerCase();
      if (requestedStatus === 'non_skill') {
        if (!cleanReason) {
          return res.status(422).json({ error: 'A non-skill reason is required when marking a requirement as non_skill.' });
        }
        nextMappingStatus = 'non_skill';
        nextSkillKey = null;
        nextNonSkillReason = cleanReason;
      } else if (cleanKey) {
        nextMappingStatus = 'mapped';
        nextSkillKey = cleanKey;
        nextNonSkillReason = null;
      } else {
        nextMappingStatus = 'needs_mapping';
        nextSkillKey = null;
        nextNonSkillReason = null;
      }
    }

    const rawNextReqType = reqType || type || null;
    const nextReqType = rawNextReqType
      ? (/(PREF|OPT|NICE|GOOD)/i.test(String(rawNextReqType)) ? 'Preferred' : 'Required')
      : null;
    const nextImportance = importance || (nextReqType ? nextReqType.toUpperCase() : null);
    const nextEval = evalMethod || method || null;

    if (name !== undefined || nextReqType !== null || nextImportance !== null || hasMappingUpdate) {
      const siblingReqsRes = await pool.query(
        'SELECT id, name, skill_key, req_type, importance FROM requirements WHERE role_id = $1 AND company_id = $2',
        [roleId, companyId]
      );
      const currentRow = siblingReqsRes.rows.find((r) => r.id === reqId);
      if (currentRow) {
        const others = siblingReqsRes.rows.filter((r) => r.id !== reqId);
        const { loadSkillLibrary } = require('../services/skillLibraryService');
        const lib = await loadSkillLibrary(pool);
        const candidateUpdate = {
          name: name ? String(name).trim() : currentRow.name,
          skillKey: hasMappingUpdate ? nextSkillKey : currentRow.skill_key,
          reqType: nextReqType || currentRow.req_type,
          importance: nextImportance || currentRow.importance,
        };
        const v1Check = validateVacancyRequirements(others, [candidateUpdate], { aliasMap: lib.aliasMap });
        if (!v1Check.ok) {
          return res.status(v1Check.statusCode || 400).json({ error: v1Check.error, code: v1Check.code });
        }
      }
    }

    const result = await pool.query(
      `UPDATE requirements SET
         name = COALESCE($1, name),
         description = COALESCE($2, description),
         category = COALESCE($3, category),
         req_type = COALESCE($4, req_type),
         importance = COALESCE($5, importance),
         priority = COALESCE($6, priority),
         proficiency = COALESCE($7, proficiency),
         eval_method = COALESCE($8, eval_method),
         skill_key = CASE WHEN $12::boolean THEN $13 ELSE skill_key END,
         mapping_status = CASE WHEN $12::boolean THEN $14 ELSE mapping_status END,
         non_skill_reason = CASE WHEN $12::boolean THEN $15 ELSE non_skill_reason END,
         updated_at = NOW()
       WHERE id = $9 AND role_id = $10 AND company_id = $11 RETURNING *`,
      [
        name ? String(name).trim() : null,
        description !== undefined ? description : null,
        category || null,
        nextReqType,
        nextImportance,
        priority || null,
        proficiency || null,
        nextEval,
        reqId,
        roleId,
        companyId,
        hasMappingUpdate,
        nextSkillKey,
        nextMappingStatus,
        nextNonSkillReason,
      ]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Requirement not found' });
    }
    return sendSuccess(res, { requirement: result.rows[0] });
  } catch (err) {
    console.error('Update requirement error:', err);
    return sendError(res, { statusCode: 500, error: 'Failed to update requirement' });
  }
}

async function deleteRequirement(req, res) {
  try {
    const companyId = req.companyMembership.company_id;
    const { id: roleId, reqId } = req.params;

    const clCheck = await pool.query(
      `SELECT status FROM vacancy_skill_checklists WHERE vacancy_id = $1 ORDER BY version DESC LIMIT 1`,
      [roleId]
    );
    if (clCheck.rowCount > 0 && clCheck.rows[0].status === 'locked') {
      return res.status(409).json({ error: 'Checklist is locked and cannot be modified' });
    }

    const result = await pool.query(
      `DELETE FROM requirements WHERE id = $1 AND role_id = $2 AND company_id = $3 RETURNING id`,
      [reqId, roleId, companyId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Requirement not found' });
    }
    return sendSuccess(res, { deletedId: reqId });
  } catch (err) {
    console.error('Delete requirement error:', err);
    return sendError(res, { statusCode: 500, error: 'Failed to delete requirement' });
  }
}

module.exports = {
  getChecklist,
  generateChecklist,
  updateChecklistItems,
  approveChecklist,
  lockChecklist,
  getRequirements,
  createRequirement,
  updateRequirement,
  deleteRequirement,
};
