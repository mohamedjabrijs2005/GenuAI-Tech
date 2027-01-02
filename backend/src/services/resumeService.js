const crypto = require('crypto');
const { extractSkillSectionItems } = require('../config/resumeSkillSections');
const { lookupSkillKey } = require('./skillLibraryService');
const { extractPhone, extractLinks, extractSummary, extractLanguages, toEmploymentEntries, buildEducationEntries } = require('../config/resumeProfileFields');
const path = require('path');
const pool = require('../database/pool');
const { logAudit } = require('./auditService');
const { computeTargetSkillProof } = require('./skillProofService');
const { recomputeTargetCoverage } = require('./evidenceService');

const { getKnownSkills, getCachedSkills } = require('./skillLibraryService');

const MAX_RESUME_BYTES = 5 * 1024 * 1024; // 5 MB

function isPdf(fileName, mimeType) {
  return String(mimeType || '').toLowerCase().includes('pdf') || /\.pdf$/i.test(String(fileName || ''));
}

function isDocx(fileName, mimeType) {
  const m = String(mimeType || '').toLowerCase();
  return m.includes('wordprocessingml') || m.includes('docx') || /\.docx$/i.test(String(fileName || ''));
}

function sanitizeFileName(rawName) {
  const base = path.basename(String(rawName || 'resume').replace(/\\/g, '/'));
  // Strip control characters, quotes, semicolons, and path-like characters
  const cleaned = base
    .replace(/[\r\n\x00-\x1f\x7f"';:<>|`$]/g, '')
    .trim()
    .slice(0, 180);
  return cleaned || 'resume';
}

function hasValidMagicBytes(buffer, fileName, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  if (isPdf(fileName, mimeType)) {
    return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (isDocx(fileName, mimeType)) {
    // DOCX files are ZIP archives starting with PK\x03\x04 (or empty/spanned PK headers)
    return buffer[0] === 0x50 && buffer[1] === 0x4b
      && ((buffer[2] === 0x03 && buffer[3] === 0x04)
        || (buffer[2] === 0x05 && buffer[3] === 0x06)
        || (buffer[2] === 0x07 && buffer[3] === 0x08));
  }
  return false;
}

function canonicalMimeType(fileName, mimeType) {
  if (isPdf(fileName, mimeType)) return 'application/pdf';
  if (isDocx(fileName, mimeType)) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  return 'application/octet-stream';
}

async function extractTextFromBuffer(buffer, mimeType, fileName) {
  if (isPdf(fileName, mimeType)) {
    const pdfParse = require('pdf-parse/lib/pdf-parse.js');
    const parsed = await pdfParse(buffer);
    return String(parsed?.text || '').trim();
  }
  if (isDocx(fileName, mimeType)) {
    const mammoth = require('mammoth');
    const parsed = await mammoth.extractRawText({ buffer });
    return String(parsed?.value || '').trim();
  }
  const err = new Error('Only PDF and DOCX resume files are supported.');
  err.statusCode = 400;
  throw err;
}

const EDUCATION_LINE = /\b(b\.?\s?e\.?|b\.?\s?sc\.?|b\.?\s?tech|b\.?\s?com|m\.?\s?e\.?|m\.?\s?sc\.?|m\.?\s?tech|mba|bachelor|master|diploma|sslc|hsc|higher secondary|secondary school|high school|school|university|college|institute|cgpa|gpa)\b/i;

function parseResumeText(rawText, knownSkills = getCachedSkills().map((s) => s.display_name)) {
  const text = String(rawText || '');
  const lower = text.toLowerCase();

  // 1. Extract canonical skills from skills/skill_aliases library + explicit Skills section
  const foundSkillsMap = new Map();
  for (const skill of knownSkills) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^a-z0-9])${escaped.toLowerCase()}([^a-z0-9]|$)`, 'i');
    if (regex.test(lower)) {
      foundSkillsMap.set(skill.toLowerCase(), skill);
    }
  }

  // Also capture comma/pipe/bullet-separated items on "Skills:" lines
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (/^(technical\s+)?skills?\s*[:\-]/i.test(line)) {
      const rest = line.replace(/^(technical\s+)?skills?\s*[:\-]/i, '');
      for (const token of rest.split(/[,|•;/]+/)) {
        const clean = token.trim();
        if (clean.length >= 2 && clean.length <= 45) {
          const key = clean.toLowerCase();
          if (!foundSkillsMap.has(key)) {
            foundSkillsMap.set(key, clean);
          }
        }
      }
    }
  }

  // 1b. Skills listed under a "Skills" heading (bullets on following lines)
  for (const item of extractSkillSectionItems(lines)) {
    const key = item.toLowerCase();
    if (!foundSkillsMap.has(key)) foundSkillsMap.set(key, item);
  }

  // 2. Extract work history entries (date-range lines or Experience section lines)
  const workHistory = [];
  const education = [];
  let inExperienceSection = false;
  let currentEntry = null; // only the entry being read inside the Experience section can take wrapped lines
  const dateRangePattern = /(19|20)\d{2}\s*[-–—to]+\s*((19|20)\d{2}|present|current)/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(work\s+history|experience|employment|professional\s+experience)\b/i.test(line)) {
      inExperienceSection = true;
      continue;
    }
    if (/^(education|skills|certifications|projects|summary|languages)\b/i.test(line) && line.length < 40) {
      inExperienceSection = false;
      currentEntry = null;
      continue;
    }

    if (EDUCATION_LINE.test(line)) {
      const periodMatch = line.match(dateRangePattern);
      education.push({
        degree: line.replace(dateRangePattern, '').replace(/^[-–—•|\s]+|[-–—•|\s]+$/g, '').trim() || line,
        institution: '',
        year: periodMatch ? periodMatch[0] : '',
      });
      continue;
    }

    // PDF line wraps: a line that starts lowercase continues the previous entry.
    if (currentEntry && inExperienceSection && /^[a-z]/.test(line) && !dateRangePattern.test(line) && line.length <= 160) {
      currentEntry.raw = `${currentEntry.raw} ${line}`;
      currentEntry.title = `${currentEntry.title} ${line}`;
      continue;
    }
    currentEntry = null;

    if (dateRangePattern.test(line) || (inExperienceSection && line.length >= 10 && line.length <= 160)) {
      const periodMatch = line.match(dateRangePattern);
      workHistory.push({
        title: line.replace(dateRangePattern, '').replace(/^[-–—•|\s]+|[-–—•|\s]+$/g, '') || line,
        period: periodMatch ? periodMatch[0] : null,
        raw: line,
      });
      currentEntry = workHistory[workHistory.length - 1];
      if (workHistory.length >= 12) break;
    }
  }

  return {
    skills: Array.from(foundSkillsMap.values()).slice(0, 40),
    workHistory,
    education: buildEducationEntries(lines),
    profileFields: {
      phone: extractPhone(text),
      ...extractLinks(text),
      experience_summary: extractSummary(lines),
      languages: extractLanguages(lines),
      employment_history: toEmploymentEntries(workHistory),
    },
  };
}

async function recomputeCandidateTargets(client, candidateId) {
  const tRes = await client.query(
    `SELECT id FROM targets WHERE candidate_id = $1 AND status NOT IN ('WITHDRAWN', 'CLOSED')`,
    [candidateId]
  );
  for (const row of tRes.rows) {
    await computeTargetSkillProof(client, row.id).catch(() => {});
    await recomputeTargetCoverage(client, row.id).catch(() => {});
  }
}

async function uploadAndParseResume(candidateId, user, { fileName, mimeType, fileBase64 }) {
  if (!fileName || !fileBase64) {
    const err = new Error('fileName and fileBase64 are required');
    err.statusCode = 400;
    throw err;
  }
  if (!isPdf(fileName, mimeType) && !isDocx(fileName, mimeType)) {
    const err = new Error('Unsupported file type. Only PDF and DOCX resumes are allowed.');
    err.statusCode = 400;
    throw err;
  }

  const safeFileName = sanitizeFileName(fileName);
  const safeMimeType = canonicalMimeType(safeFileName, mimeType);
  const cleanBase64 = String(fileBase64).replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(cleanBase64, 'base64');
  const fileSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  if (!buffer.length || buffer.length > MAX_RESUME_BYTES) {
    const err = new Error('Resume file must be between 1 byte and 5 MB.');
    err.statusCode = 400;
    throw err;
  }
  if (!hasValidMagicBytes(buffer, safeFileName, safeMimeType)) {
    const err = new Error('Uploaded file content does not match a valid PDF or DOCX document.');
    err.statusCode = 400;
    throw err;
  }

  const rawText = await extractTextFromBuffer(buffer, safeMimeType, safeFileName);
  const knownSkills = await getKnownSkills(pool);
  const { skills, workHistory, education, profileFields } = parseResumeText(rawText, knownSkills);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Block cross-account duplicate resume files
    const dup = await client.query(
      `SELECT 1 FROM public.resumes
       WHERE file_sha256 = $1 AND candidate_id <> $2
       LIMIT 1`,
      [fileSha256, candidateId]
    );
    if (dup.rowCount > 0) {
      const err = new Error(
        'This resume is already linked to another account. Contact support if this is your resume.'
      );
      err.statusCode = 409;
      throw err;
    }

    // Same file already stored for this candidate: make that copy current instead of
    // creating a duplicate row or failing. Nothing is re-parsed or re-stored.
    const sameOwner = await client.query(
      `SELECT id, candidate_id, file_name, mime_type, file_size_bytes, is_primary, uploaded_at
         FROM public.resumes WHERE file_sha256 = $1 AND candidate_id = $2
        ORDER BY uploaded_at DESC LIMIT 1`,
      [fileSha256, candidateId]
    );
    if (sameOwner.rowCount > 0) {
      const existing = sameOwner.rows[0];
      // Two steps: clear every flag first, then set the target. A single UPDATE can set the
      // target TRUE before the old primary is cleared, which breaks resumes_one_primary_per_candidate.
      await client.query(`UPDATE resumes SET is_primary = FALSE WHERE candidate_id = $1`, [candidateId]);
      await client.query(`UPDATE resumes SET is_primary = TRUE WHERE id = $1 AND candidate_id = $2`, [existing.id, candidateId]);
      const parsed = await client.query(
        `SELECT id, resume_id, candidate_id, parser_source, extracted_skills, extracted_experience,
                extracted_education, confirmed_by_candidate, created_at
           FROM public.parsed_resumes WHERE resume_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [existing.id]
      );
      await client.query('COMMIT');
      return {
        resume: {
          ...existing,
          is_primary: true,
          downloadUrl: `/api/candidate/resumes/${existing.id}/download`,
        },
        parsedResume: parsed.rows[0] || null,
        skillClaims: [],
        alreadyOnProfile: true,
      };
    }

    // Mark prior resumes non-primary for this candidate
    await client.query(`UPDATE resumes SET is_primary = FALSE WHERE candidate_id = $1`, [candidateId]);

    const resumeIns = await client.query(
      `INSERT INTO resumes (candidate_id, file_name, mime_type, file_size_bytes, raw_text, file_data, is_primary, file_sha256)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7)
       RETURNING id, candidate_id, file_name, mime_type, file_size_bytes, is_primary, uploaded_at`,
      [candidateId, safeFileName, safeMimeType, buffer.length, rawText, buffer, fileSha256]
    );
    const resume = resumeIns.rows[0];

    const parsedIns = await client.query(
      `INSERT INTO parsed_resumes
         (resume_id, candidate_id, parser_source, extracted_skills, extracted_experience, extracted_education, confirmed_by_candidate)
       VALUES ($1, $2, 'rules', $3, $4, $5::jsonb, FALSE)
       RETURNING id, resume_id, candidate_id, parser_source, extracted_skills, extracted_experience, confirmed_by_candidate, created_at`,
      [resume.id, candidateId, JSON.stringify(skills), JSON.stringify(workHistory), JSON.stringify(education)]
    );
    const parsedResume = parsedIns.rows[0];

    // Insert every parsed skill ONLY as unconfirmed `claimed` (`source = 'resume'`, NEVER assessed/verified)
    const claimRows = [];
    // One claim per canonical skill: two spellings of the same skill become one row.
    const seenSkillKeys = new Set();
    const uniqueSkills = skills.filter((s) => {
      const key = lookupSkillKey(s) || String(s).toLowerCase().trim();
      if (seenSkillKeys.has(key)) return false;
      seenSkillKeys.add(key);
      return true;
    });
    for (const skillName of uniqueSkills) {
      const existing = await client.query(
        `SELECT id, skill_name, source, confirmed_by_candidate, withdrawn_at
         FROM skill_claims
         WHERE candidate_id = $1 AND LOWER(TRIM(skill_name)) = LOWER(TRIM($2)) AND withdrawn_at IS NULL
         LIMIT 1`,
        [candidateId, skillName]
      );
      if (existing.rowCount > 0) {
        claimRows.push(existing.rows[0]);
      } else {
        const ins = await client.query(
          `INSERT INTO skill_claims (candidate_id, skill_name, source, confirmed_by_candidate)
           VALUES ($1, $2, 'resume', FALSE)
           RETURNING id, skill_name, source, confirmed_by_candidate, created_at`,
          [candidateId, skillName]
        );
        claimRows.push(ins.rows[0]);
      }
    }

    // Merge, do not overwrite confirmed or evidenced skills:
    // Only unconfirmed resume-sourced claims without active evidence absent from the new upload may be withdrawn.
    const newSkillKeys = skills.map((s) => String(s).toLowerCase().trim());
    await client.query(
      `UPDATE skill_claims
          SET withdrawn_at = NOW(), confirmed_by_candidate = FALSE, updated_at = NOW()
        WHERE candidate_id = $1
          AND source = 'resume'
          AND withdrawn_at IS NULL
          AND COALESCE(confirmed_by_candidate, FALSE) = FALSE
          AND NOT EXISTS (
            SELECT 1 FROM evidence e
             WHERE e.candidate_id = $1
               AND (
                 e.skill_claim_id = skill_claims.id
                 OR (skill_claims.skill_key IS NOT NULL AND e.skill_key = skill_claims.skill_key)
               )
               AND COALESCE(e.review_status, 'SUBMITTED') <> 'WITHDRAWN'
          )
          AND NOT (LOWER(TRIM(skill_name)) = ANY($2::text[]))`,
      [candidateId, newSkillKeys]
    );

    // Profile completion reads candidates.resume_url, so point it at the current resume.
    await client.query(
      `UPDATE candidates SET resume_url = $2 WHERE id = $1`,
      [candidateId, `/api/candidate/resumes/${resume.id}/download`]
    );

    // Fill empty profile fields from the resume. Filled values are never overwritten.
    const pf = profileFields || {};
    const emptyToNull = (v) => (v && String(v).trim() !== '' ? v : null);
    const arrayOrNull = (a) => (Array.isArray(a) && a.length > 0 ? JSON.stringify(a) : null);
    await client.query(
      `UPDATE candidates SET
         phone = CASE WHEN $2::text IS NOT NULL AND (phone IS NULL OR phone IN ('', '—')) THEN $2 ELSE phone END,
         github_url = CASE WHEN $3::text IS NOT NULL AND (github_url IS NULL OR github_url = '') THEN $3 ELSE github_url END,
         linkedin_url = CASE WHEN $4::text IS NOT NULL AND (linkedin_url IS NULL OR linkedin_url = '') THEN $4 ELSE linkedin_url END,
         portfolio_url = CASE WHEN $5::text IS NOT NULL AND (portfolio_url IS NULL OR portfolio_url = '') THEN $5 ELSE portfolio_url END,
         experience_summary = CASE WHEN $6::text IS NOT NULL AND (experience_summary IS NULL OR experience_summary = '') THEN $6 ELSE experience_summary END,
         languages = CASE WHEN $7::jsonb IS NOT NULL AND (languages IS NULL OR languages = '[]'::jsonb) THEN $7::jsonb ELSE languages END,
         employment_history = CASE WHEN $8::jsonb IS NOT NULL AND (employment_history IS NULL OR employment_history = '[]'::jsonb) THEN $8::jsonb ELSE employment_history END
       WHERE id = $1`,
      [
        candidateId,
        emptyToNull(pf.phone),
        emptyToNull(pf.github_url),
        emptyToNull(pf.linkedin_url),
        emptyToNull(pf.portfolio_url),
        emptyToNull(pf.experience_summary),
        arrayOrNull(pf.languages),
        arrayOrNull(pf.employment_history),
      ]
    );

    // Fill the profile's education only when it is still empty, so manual edits are never overwritten.
    if (education.length > 0) {
      await client.query(
        `UPDATE candidates SET education = $2::jsonb WHERE id = $1 AND (education IS NULL OR education = '[]'::jsonb)`,
        [candidateId, JSON.stringify(education)]
      );
    }

    await logAudit(client, {
      user,
      actorRole: 'CANDIDATE',
      action: 'CANDIDATE_RESUME_UPLOADED',
      entityType: 'Resume',
      entityId: resume.id,
      details: { candidateId, fileName: safeFileName, parsedSkillCount: skills.length, workHistoryCount: workHistory.length },
    });

    await client.query('COMMIT');

    // Recompute proof after the commit, so a proof error cannot roll back the saved resume.
    recomputeCandidateTargets(pool, candidateId).catch((err) =>
      console.error('Target recompute after resume upload failed:', err.message)
    );

    return {
      resume: {
        ...resume,
        downloadUrl: `/api/candidate/resumes/${resume.id}/download`,
      },
      parsedResume,
      skillClaims: claimRows,
    };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

async function getLatestParsedResume(candidateId) {
  const resRes = await pool.query(
    `SELECT id, candidate_id, file_name, mime_type, file_size_bytes, is_primary, uploaded_at
     FROM resumes
     WHERE candidate_id = $1
     ORDER BY is_primary DESC, uploaded_at DESC
     LIMIT 1`,
    [candidateId]
  );
  if (resRes.rowCount === 0) {
    return { resume: null, parsedResume: null, skillClaims: [] };
  }
  const resume = resRes.rows[0];

  const [parsedRes, claimsRes] = await Promise.all([
    pool.query(
      `SELECT id, resume_id, candidate_id, parser_source, extracted_skills, extracted_experience, confirmed_by_candidate, confirmed_at, created_at
       FROM parsed_resumes
       WHERE resume_id = $1 AND candidate_id = $2
       ORDER BY created_at DESC LIMIT 1`,
      [resume.id, candidateId]
    ),
    pool.query(
      `SELECT id, skill_name, source, confirmed_by_candidate, confirmed_at, created_at
       FROM skill_claims
       WHERE candidate_id = $1 AND source = 'resume' AND withdrawn_at IS NULL
       ORDER BY created_at ASC`,
      [candidateId]
    ),
  ]);

  return {
    resume: {
      ...resume,
      downloadUrl: `/api/candidate/resumes/${resume.id}/download`,
    },
    parsedResume: parsedRes.rows[0] || null,
    skillClaims: claimsRes.rows,
  };
}

async function downloadResumeFile(resumeId, candidateId) {
  const res = await pool.query(
    `SELECT id, file_name, mime_type, file_data
     FROM resumes
     WHERE id = $1 AND candidate_id = $2`,
    [resumeId, candidateId]
  );
  return res.rows[0] || null;
}

async function getSuggestedSkills(candidateId, resumeId) {
  const { rows } = await pool.query(
    `SELECT pr.extracted_skills, pr.confirmed_by_candidate, pr.confirmed_skills
       FROM public.parsed_resumes pr
       JOIN public.resumes r ON r.id = pr.resume_id
      WHERE pr.resume_id = $1 AND r.candidate_id = $2
      LIMIT 1`,
    [resumeId, candidateId]
  );
  if (rows.length === 0) {
    const err = new Error('Resume not found');
    err.statusCode = 404;
    throw err;
  }
  const row = rows[0];
  return {
    suggested: Array.isArray(row.extracted_skills) ? row.extracted_skills : [],
    confirmed: Array.isArray(row.confirmed_skills) ? row.confirmed_skills : [],
    isConfirmed: row.confirmed_by_candidate === true,
  };
}

async function confirmSkills(candidateId, resumeId, confirmed) {
  const suggested = await pool.query(
    `SELECT pr.extracted_skills
       FROM public.parsed_resumes pr
       JOIN public.resumes r ON r.id = pr.resume_id
      WHERE pr.resume_id = $1 AND r.candidate_id = $2
      LIMIT 1`,
    [resumeId, candidateId]
  );
  if (suggested.rows.length === 0) {
    const err = new Error('Resume not found');
    err.statusCode = 404;
    throw err;
  }
  // Only keep skills the parser actually suggested (no injected skills)
  const extracted = Array.isArray(suggested.rows[0].extracted_skills) ? suggested.rows[0].extracted_skills : [];
  const allowed = new Set(extracted);
  const clean = [...new Set(confirmed)].filter((s) => allowed.has(s));
  const cleanLower = clean.map((s) => s.toLowerCase().trim());
  const withdrawnLower = extracted.filter((s) => !clean.includes(s)).map((s) => s.toLowerCase().trim());

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(
      `UPDATE public.parsed_resumes pr
          SET confirmed_skills = $1::jsonb,
              confirmed_by_candidate = TRUE,
              confirmed_at = NOW(),
              updated_at = NOW()
         FROM public.resumes r
        WHERE pr.resume_id = r.id AND r.id = $2 AND r.candidate_id = $3`,
      [JSON.stringify(clean), resumeId, candidateId]
    );

    if (cleanLower.length > 0) {
      await client.query(
        `UPDATE public.skill_claims
         SET confirmed_by_candidate = TRUE,
             confirmed_at = COALESCE(confirmed_at, NOW()),
             withdrawn_at = NULL,
             updated_at = NOW()
         WHERE candidate_id = $1 AND LOWER(TRIM(skill_name)) = ANY($2::text[])`,
        [candidateId, cleanLower]
      );
    }

    if (withdrawnLower.length > 0) {
      await client.query(
        `UPDATE public.skill_claims
         SET withdrawn_at = NOW(),
             confirmed_by_candidate = FALSE,
             updated_at = NOW()
         WHERE candidate_id = $1 AND source = 'resume' AND LOWER(TRIM(skill_name)) = ANY($2::text[]) AND withdrawn_at IS NULL`,
        [candidateId, withdrawnLower]
      );
    }

    await client.query(
      `UPDATE candidates SET general_skills = (
         SELECT COALESCE(jsonb_agg(DISTINCT s), '[]'::jsonb)
           FROM jsonb_array_elements(COALESCE(general_skills, '[]'::jsonb) || $2::jsonb) AS s
       ) WHERE id = $1`,
      [candidateId, JSON.stringify(clean)]
    );

    await recomputeCandidateTargets(client, candidateId);
    await client.query('COMMIT');
    return { confirmed: clean };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  parseResumeText,
  sanitizeFileName,
  hasValidMagicBytes,
  canonicalMimeType,
  uploadAndParseResume,
  getLatestParsedResume,
  downloadResumeFile,
  getSuggestedSkills,
  confirmSkills,
};
