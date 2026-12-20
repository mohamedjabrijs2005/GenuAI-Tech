const { normalizeSkill } = require('../config/skillNormalize');

function rankVacancies(claimed, rows) {
  const byVacancy = new Map();
  for (const row of rows) {
    const vacancyId = row.vacancy_id ?? row.vacancyId;
    const companyName = row.company_name ?? row.companyName;
    if (!byVacancy.has(vacancyId)) {
      byVacancy.set(vacancyId, {
        vacancyId,
        title: row.title,
        companyName,
        requirements: [],
      });
    }
    byVacancy.get(vacancyId).requirements.push({
      name: row.requirement_name,
      skillKey: row.skill_key || null,
    });
  }

  const vacancies = [...byVacancy.values()].map((v) => {
    const missing = [];
    const unmapped = [];
    let claimedCount = 0;
    let mappedCount = 0;

    for (const req of v.requirements) {
      if (!req.skillKey) {
        unmapped.push(req.name);
        continue;
      }
      mappedCount += 1;
      if (claimed.has(req.skillKey)) {
        claimedCount += 1;
      } else {
        missing.push(req.name);
      }
    }

    return {
      vacancyId: v.vacancyId,
      title: v.title,
      companyName: v.companyName,
      requiredCount: mappedCount,
      claimedCount,
      claimedText: mappedCount > 0
        ? `${claimedCount} of ${mappedCount} required skills claimed`
        : 'Skills not yet mapped',
      missing,
      unmapped,
    };
  });

  vacancies.sort((a, b) => {
    const aUnmappedOnly = a.requiredCount === 0 ? 1 : 0;
    const bUnmappedOnly = b.requiredCount === 0 ? 1 : 0;
    if (aUnmappedOnly !== bUnmappedOnly) return aUnmappedOnly - bUnmappedOnly;
    return a.missing.length - b.missing.length || a.title.localeCompare(b.title);
  });

  return vacancies;
}

async function getRankedVacancies(candidateId) {
  const pool = require('../database/pool');
  // 1. Candidate's confirmed, not-withdrawn skills
  const claims = await pool.query(
    `SELECT skill_name FROM public.skill_claims
      WHERE candidate_id = $1
        AND confirmed_by_candidate = true
        AND withdrawn_at IS NULL`,
    [candidateId]
  );
  const claimed = new Set(claims.rows.map((r) => normalizeSkill(r.skill_name)).filter(Boolean));

  // 2. Open vacancies with their confirmed requirements, in one query
  const rows = await pool.query(
    `SELECT cr.id AS vacancy_id, cr.title, c.name AS company_name,
            r.name AS requirement_name, r.skill_key
       FROM public.company_roles cr
       JOIN public.companies c ON c.id = cr.company_id
       JOIN public.requirements r ON r.role_id = cr.id AND r.req_status = 'Confirmed'
      WHERE cr.status = 'PUBLISHED'
        AND (c.verification_status = 'APPROVED' OR c.verification_status = 'ACTIVE')
        AND c.suspended_at IS NULL
        AND c.onboarding_submitted = TRUE
        AND (cr.closing_date IS NULL OR cr.closing_date >= CURRENT_DATE)
        AND (cr.application_deadline IS NULL OR cr.application_deadline >= CURRENT_DATE)
      ORDER BY cr.id`
  );

  // 3. Pure ranking & grouping
  return {
    hasConfirmedSkills: claimed.size > 0,
    vacancies: rankVacancies(claimed, rows.rows),
  };
}

module.exports = { getRankedVacancies, rankVacancies };
