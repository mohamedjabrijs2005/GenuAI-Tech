'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../src/services/resumeService.js'), 'utf8');
const upload = src.slice(src.indexOf('async function uploadAndParseResume'), src.indexOf('async function getLatestParsedResume'));

describe('Resume replacement on re-upload (static guards)', () => {
  test('withdraws only unconfirmed resume-sourced claims without active evidence absent from new resume', () => {
    assert.match(upload, /SET withdrawn_at = NOW\(\)[\s\S]*source = 'resume'[\s\S]*COALESCE\(confirmed_by_candidate, FALSE\) = FALSE[\s\S]*NOT EXISTS[\s\S]*FROM evidence[\s\S]*NOT \(LOWER\(TRIM\(skill_name\)\) = ANY\(\$2::text\[\]\)\)/);
  });

  test('never withdraws manually added claims', () => {
    const start = upload.indexOf('SET withdrawn_at = NOW(), confirmed_by_candidate = FALSE');
    assert.ok(start > 0, 'withdraw statement present');
    const statement = upload.slice(start, upload.indexOf('`', start));
    assert.match(statement, /source = 'resume'/, 'withdraw is limited to resume-sourced claims');
    assert.match(statement, /COALESCE\(confirmed_by_candidate, FALSE\) = FALSE/, 'confirmed claims are preserved');
    assert.match(statement, /NOT EXISTS/, 'claims with active evidence are preserved');
  });

  test('points candidates.resume_url at the current resume so profile completion updates', () => {
    assert.match(upload, /UPDATE candidates SET resume_url = \$2 WHERE id = \$1/);
  });

  test('recomputes target proof only after commit, so it cannot roll back the upload', () => {
    const commit = upload.indexOf("await client.query('COMMIT')");
    const recompute = upload.indexOf('recomputeCandidateTargets(pool, candidateId)');
    assert.ok(commit > 0, 'commit present');
    assert.ok(recompute > commit, 'recompute runs after COMMIT');
    assert.equal(upload.slice(0, commit).includes('recomputeCandidateTargets('), false, 'no recompute inside the transaction');
  });
});
