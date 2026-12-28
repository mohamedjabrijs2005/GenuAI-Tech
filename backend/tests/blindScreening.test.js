'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const bs = require('../src/config/blindScreening');

describe('Blind screening rule (pure)', () => {
  test('identity is hidden until a shortlist-or-later decision', () => {
    assert.equal(bs.isRevealed(null), false);
    assert.equal(bs.isRevealed('PENDING_REVIEW'), false);
    assert.equal(bs.isRevealed('REQUEST_MORE_EVIDENCE'), false);
    assert.equal(bs.isRevealed('SHORTLISTED'), true);
    assert.equal(bs.isRevealed('hired'), true);
  });

  test('redacted rows hide every identity field and never expose null', () => {
    const row = { candidate_id: 'c1', first_name: 'Asha', last_name: 'Rao', email: 'a@x.test', phone: '+91999', location: 'Chennai', resume_url: '/api/x', candidate_email: 'a@x.test', status: 'Review' };
    const out = bs.redactRow(row, { revealed: false });
    for (const f of bs.IDENTITY_FIELDS) if (f in row) assert.equal(out[f], '', f);
    assert.equal(out.status, 'Review', 'non-identity fields are kept');
    assert.equal(out.identity_revealed, false);
    assert.match(out.candidate_label, /^Candidate [0-9A-F]{6}$/);
    assert.equal(JSON.stringify(out).includes('Asha'), false);
  });

  test('revealed rows keep identity', () => {
    const out = bs.redactRow({ candidate_id: 'c1', first_name: 'Asha' }, { revealed: true });
    assert.equal(out.first_name, 'Asha');
    assert.equal(out.identity_revealed, true);
  });

  test('the anonymous label is stable per candidate and differs between candidates', () => {
    assert.equal(bs.candidateLabel('c1'), bs.candidateLabel('c1'));
    assert.notEqual(bs.candidateLabel('c1'), bs.candidateLabel('c2'));
  });
});

describe('Blind screening is wired into every company identity endpoint', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

  test('applicant list, interviews and evidence views redact by the reveal rule', () => {
    assert.match(read('routes/vacancies.js'), /redactRow\(r, \{ revealed: r\.identity_revealed \}\)/);
    assert.match(read('routes/interviews.js'), /redactRow\(r, \{ revealed: r\.identity_revealed \}\)/);
    assert.match(read('routes/evidence.js'), /redactRow\(r, \{ revealed: isRevealed\(r\.recruiter_decision\) \}\)/);
    assert.match(read('routes/evidence.js'), /Object\.assign\(target, redactRow\(target/);
  });

  test('reveal is decided on the server from recruiter decisions, not from the client', () => {
    assert.match(read('routes/vacancies.js'), /rt\.recruiter_decision IN \(\$\{REVEAL_DECISIONS_SQL\}\)/);
    assert.match(read('routes/interviews.js'), /rt\.recruiter_decision IN \(\$\{REVEAL_DECISIONS_SQL\}\)/);
  });
});

describe('Company candidate list is covered', () => {
  test('the candidate list redacts identity by the reveal rule', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'controllers/candidateController.js'), 'utf8');
    assert.match(src, /candidates: merged\.map\(\(r\) => redactRow\(r/);
    assert.match(src, /rt\.recruiter_decision IN \(\$\{REVEAL_DECISIONS_SQL\}\)\) AS identity_revealed/);
  });
});

describe('Single-candidate and appeal views are covered', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
  test('candidate detail redacts identity by the reveal rule', () => {
    const src = read('controllers/candidateController.js');
    assert.match(src, /identityRevealedFor\(row\.candidate_id, row\.role_id\)/);
    assert.match(src, /Object\.assign\(tgt, redactRow\(tgt/);
  });
  test('company appeals list redacts identity by the reveal rule', () => {
    const src = read('services/skillVerificationService.js');
    assert.match(src, /AS identity_revealed/);
    assert.match(src, /redactRow\(r, \{ revealed: r\.identity_revealed/);
  });
});
