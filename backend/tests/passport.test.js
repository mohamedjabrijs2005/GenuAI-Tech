'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { newShareToken, hashShareToken, buildPublicPassport } = require('../src/config/passport');

describe('Skill passport', () => {
  test('tokens are long, unique, and never stored raw (hash is deterministic and differs)', () => {
    const a = newShareToken();
    const b = newShareToken();
    assert.notEqual(a, b);
    assert.ok(a.length >= 32);
    assert.notEqual(hashShareToken(a), a);
    assert.equal(hashShareToken(a), hashShareToken(a));
  });
  test('only verified and assessed skills appear publicly', () => {
    const view = buildPublicPassport({
      firstName: 'Mohamed', lastName: 'Jabri',
      ledger: [
        { skill: 'Node.js', level: 'verified' },
        { skill: 'SQL', level: 'assessed' },
        { skill: 'Docker', level: 'claimed' },
        { skill: 'Excel', level: 'not_confirmed' },
      ],
    });
    assert.deepEqual(view.skills.map(s => s.skill), ['Node.js', 'SQL']);
    assert.equal(view.verifiedCount, 1);
    assert.equal(view.assessedCount, 1);
  });
  test('public view shows first name and last initial only, with no contact details', () => {
    const view = buildPublicPassport({ firstName: 'Mohamed', lastName: 'Jabri', ledger: [] });
    assert.equal(view.displayName, 'Mohamed J.');
    assert.equal(JSON.stringify(view).includes('@'), false);
  });
});
