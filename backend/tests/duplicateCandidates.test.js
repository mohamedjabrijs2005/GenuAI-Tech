'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { findPossibleDuplicates, normalisePhone } = require('../src/services/duplicateCandidates');

describe('Possible duplicate candidate accounts', () => {
  test('same name with the same real phone is high confidence', () => {
    const out = findPossibleDuplicates([
      { id: 'a', first_name: 'Mohamed', last_name: 'Jabri', email: 'x@gmail.com', phone: '+91 98765 43210' },
      { id: 'b', first_name: 'mohamed', last_name: 'jabri', email: 'y@gmail.com', phone: '9876543210' },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].confidence, 'high');
  });
  test('same name with placeholder phones is name-only, not high confidence', () => {
    const out = findPossibleDuplicates([
      { id: 'a', first_name: 'Ravi', last_name: 'Kumar', email: 'a@x.com', phone: '—' },
      { id: 'b', first_name: 'Ravi', last_name: 'Kumar', email: 'b@x.com', phone: '—' },
    ]);
    assert.equal(out[0].confidence, 'name_only');
  });
  test('single-word names and unique names are not grouped', () => {
    const out = findPossibleDuplicates([
      { id: 'a', first_name: 'Candidate', last_name: '', email: 'a@x.com', phone: '' },
      { id: 'b', first_name: 'Candidate', last_name: '', email: 'b@x.com', phone: '' },
      { id: 'c', first_name: 'Priya', last_name: 'Nair', email: 'c@x.com', phone: '' },
    ]);
    assert.equal(out.length, 0);
  });
  test('placeholder phones are never treated as a match', () => {
    assert.equal(normalisePhone('—'), null);
    assert.equal(normalisePhone('123'), null);
    assert.equal(normalisePhone('+91 98765 43210'), '9876543210');
  });
});
