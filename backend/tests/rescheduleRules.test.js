'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { validateReschedule } = require('../src/config/rescheduleRules');

const NOW = new Date('2027-01-10T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

describe('Interview reschedule rules', () => {
  test('a future time within 90 days is accepted', () => {
    const r = validateReschedule({ scheduledAt: new Date(NOW.getTime() + DAY).toISOString(), currentStatus: 'Scheduled', now: NOW });
    assert.equal(r.ok, true);
  });
  test('a time in the past is rejected', () => {
    const r = validateReschedule({ scheduledAt: new Date(NOW.getTime() - DAY).toISOString(), currentStatus: 'Scheduled', now: NOW });
    assert.equal(r.ok, false);
  });
  test('a time more than 90 days ahead is rejected', () => {
    const r = validateReschedule({ scheduledAt: new Date(NOW.getTime() + 120 * DAY).toISOString(), currentStatus: 'Scheduled', now: NOW });
    assert.equal(r.ok, false);
  });
  test('an invalid date is rejected', () => {
    const r = validateReschedule({ scheduledAt: 'not a date', currentStatus: 'Scheduled', now: NOW });
    assert.equal(r.ok, false);
  });
  test('completed or cancelled interviews cannot move', () => {
    for (const status of ['Completed', 'Cancelled', 'No Show']) {
      const r = validateReschedule({ scheduledAt: new Date(NOW.getTime() + DAY).toISOString(), currentStatus: status, now: NOW });
      assert.equal(r.ok, false, status);
    }
  });
  test('duration must be a whole number within 15 to 240 minutes', () => {
    const ok = validateReschedule({ scheduledAt: new Date(NOW.getTime() + DAY).toISOString(), durationMins: 45, currentStatus: 'Scheduled', now: NOW });
    const bad = validateReschedule({ scheduledAt: new Date(NOW.getTime() + DAY).toISOString(), durationMins: 500, currentStatus: 'Scheduled', now: NOW });
    assert.equal(ok.ok, true);
    assert.equal(bad.ok, false);
  });
});
