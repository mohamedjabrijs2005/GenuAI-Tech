require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const pool = require('./pool');

/**
 * Removes TEST companies and their vacancies. Safe by design:
 *  - Dry run by default. Nothing is deleted unless you pass --apply.
 *  - Only matches test records: company or vacancy names ending in a 13-digit timestamp,
 *    or companies with a @genuai.test email.
 *  - Never touches candidates, candidate accounts, or real companies.
 *  - Runs in one transaction; any failure rolls everything back.
 *
 * Usage:  node src/database/purge_test_data.js            (report only)
 *         node src/database/purge_test_data.js --apply    (delete)
 */

const TEST_NAME = '\\d{13}$';
const TEST_EMAIL = '@genuai\\.test$';

const VACANCY_DELETES = [
  `DELETE FROM targets WHERE vacancy_id = ANY($1::uuid[])`,
  `DELETE FROM applications WHERE role_id = ANY($1::uuid[])`,
  `DELETE FROM candidate_interest WHERE vacancy_id = ANY($1::uuid[])`,
  `DELETE FROM requirements WHERE role_id = ANY($1::uuid[])`,
  `DELETE FROM vacancy_versions WHERE role_id = ANY($1::uuid[])`,
  `DELETE FROM company_roles WHERE id = ANY($1::uuid[])`,
];

async function run(apply) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const companies = (await client.query(
      `SELECT id, name, official_email FROM companies
        WHERE name ~ $1 OR official_email ~* $2`,
      [TEST_NAME, TEST_EMAIL]
    )).rows;
    const companyIds = companies.map((c) => c.id);

    const vacancies = (await client.query(
      `SELECT id, title FROM company_roles
        WHERE title ~ $1 OR company_id = ANY($2::uuid[])`,
      [TEST_NAME, companyIds]
    )).rows;
    const vacancyIds = vacancies.map((v) => v.id);

    console.log(`Test companies found: ${companies.length}`);
    companies.slice(0, 20).forEach((c) => console.log(`  - ${c.name} <${c.official_email || 'no email'}>`));
    console.log(`Test vacancies found: ${vacancies.length}`);
    vacancies.slice(0, 20).forEach((v) => console.log(`  - ${v.title}`));

    if (!apply) {
      await client.query('ROLLBACK');
      console.log('\nDry run only. Nothing was deleted. Re-run with --apply to delete.');
      return;
    }

    if (vacancyIds.length > 0) {
      for (const sql of VACANCY_DELETES) await client.query(sql, [vacancyIds]);
    }
    if (companyIds.length > 0) {
      await client.query(`DELETE FROM companies WHERE id = ANY($1::uuid[])`, [companyIds]);
    }
    await client.query('COMMIT');
    console.log(`\nDeleted ${vacancyIds.length} vacancies and ${companyIds.length} companies.`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Purge failed and was rolled back:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  run(process.argv.includes('--apply'))
    .then(() => pool.end())
    .catch(() => process.exit(1));
}

module.exports = { run };
