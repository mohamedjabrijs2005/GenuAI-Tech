const pool = require('../database/pool');
const { normalizeSkill } = require('../config/skillNormalize');

async function getRankedVacancies(candidateId) {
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

  // 3. Group in memory (rows = vacancies × requirements, both small)
  const byVacancy = new Map();
  for (const row of rows.rows) {
    if (!byVacancy.has(row.vacancy_id)) {
      byVacancy.set(row.vacancy_id, {
        vacancyId: row.vacancy_id,
        title: row.title,
        companyName: row.company_name,
        requirements: [],
      });
    }
    byVacancy.get(row.vacancy_id).requirements.push({
      name: row.requirement_name,
      skillKey: row.skill_key || null,
    });
  }

  // 4. Compare using canonical skill_key only (unmapped requirements are tracked separately, no score)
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

  // 5. Fewest missing first, then title (vacancies with 0 mapped skills sort after mapped ones)
  vacancies.sort((a, b) => {
    const aUnmappedOnly = a.requiredCount === 0 ? 1 : 0;
    const bUnmappedOnly = b.requiredCount === 0 ? 1 : 0;
    if (aUnmappedOnly !== bUnmappedOnly) return aUnmappedOnly - bUnmappedOnly;
    return a.missing.length - b.missing.length || a.title.localeCompare(b.title);
  });

  return {
    hasConfirmedSkills: claimed.size > 0,
    vacancies,
  };
}

module.exports = { getRankedVacancies };
