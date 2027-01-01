const express = require('express');
const pool = require('../database/pool');
const { sendSuccess, sendError } = require('../utils/apiResponse');

// Public, unauthenticated vacancy listing for SEO and discovery.
// Only returns fields that are safe to show anyone: no company internals,
// no candidate data, no applicant counts, no review notes.
const router = express.Router();

const PUBLIC_VACANCY_SQL = `
  SELECT cr.id, cr.title, cr.location, cr.work_mode, cr.salary_range,
         cr.experience_level, cr.employment_type, cr.closing_date, cr.published_at,
         c.name AS company_name,
         d.name AS department_name,
         COALESCE(
           json_agg(DISTINCT r.name) FILTER (WHERE r.id IS NOT NULL),
           '[]'::json
         ) AS requirements
    FROM public.company_roles cr
    JOIN public.companies c ON c.id = cr.company_id
    LEFT JOIN public.departments d ON d.id = cr.department_id
    LEFT JOIN public.requirements r ON r.role_id = cr.id AND r.req_status = 'Confirmed'
   WHERE cr.status = 'PUBLISHED'
     AND (c.verification_status = 'APPROVED' OR c.verification_status = 'ACTIVE')
     AND c.suspended_at IS NULL
     AND c.onboarding_submitted = TRUE
     AND (cr.closing_date IS NULL OR cr.closing_date >= CURRENT_DATE)
     AND (cr.application_deadline IS NULL OR cr.application_deadline >= CURRENT_DATE)
`;

router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `${PUBLIC_VACANCY_SQL}
       GROUP BY cr.id, c.name, d.name
       ORDER BY cr.published_at DESC NULLS LAST
       LIMIT 200`
    );
    return sendSuccess(res, { vacancies: result.rows });
  } catch (err) {
    console.error('Public vacancies list error:', err);
    return sendError(res, { statusCode: 500, error: 'Could not load vacancies', code: 'PUBLIC_VACANCY_LIST_ERROR' });
  }
});

router.get('/:id', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) {
    return sendError(res, { statusCode: 404, error: 'Vacancy not found', code: 'NOT_FOUND' });
  }
  try {
    const result = await pool.query(
      `${PUBLIC_VACANCY_SQL}
         AND cr.id = $1
       GROUP BY cr.id, c.name, d.name`,
      [req.params.id]
    );
    if (!result.rows[0]) {
      return sendError(res, { statusCode: 404, error: 'Vacancy not found', code: 'NOT_FOUND' });
    }
    return sendSuccess(res, { vacancy: result.rows[0] });
  } catch (err) {
    console.error('Public vacancy detail error:', err);
    return sendError(res, { statusCode: 500, error: 'Could not load vacancy', code: 'PUBLIC_VACANCY_DETAIL_ERROR' });
  }
});

module.exports = { router };
