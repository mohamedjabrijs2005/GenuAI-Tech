'use strict';
const crypto = require('crypto');

const PUBLIC_LEVELS = ['verified', 'assessed'];

function newShareToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function hashShareToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/** Builds the public view. Only proven skills appear, and no contact details are included. */
function buildPublicPassport({ firstName, lastName, ledger }) {
  const initial = lastName ? `${String(lastName).trim().charAt(0).toUpperCase()}.` : '';
  const skills = (ledger || [])
    .filter(s => PUBLIC_LEVELS.includes(s.level))
    .map(s => ({ skill: s.skill, level: s.level }));
  return {
    displayName: [firstName, initial].filter(Boolean).join(' '),
    verifiedCount: skills.filter(s => s.level === 'verified').length,
    assessedCount: skills.filter(s => s.level === 'assessed').length,
    skills,
  };
}

module.exports = { newShareToken, hashShareToken, buildPublicPassport, PUBLIC_LEVELS };
