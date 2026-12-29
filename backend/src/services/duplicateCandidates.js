'use strict';

/**
 * Possible duplicate candidate accounts (pure). Groups accounts whose normalised full name
 * matches. A shared, real phone number raises confidence. Results are for admin review only;
 * nothing is merged automatically.
 */

const PLACEHOLDER_PHONES = new Set(['', '—', '-', 'n/a', 'na', '0']);

function normaliseName(first, last) {
  return `${first || ''} ${last || ''}`.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
}

function normalisePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (PLACEHOLDER_PHONES.has(String(phone || '').trim().toLowerCase()) || digits.length < 8) return null;
  return digits.slice(-10);
}

function findPossibleDuplicates(candidates) {
  const byName = new Map();
  for (const c of candidates) {
    const key = normaliseName(c.first_name, c.last_name);
    if (!key || key.split(' ').length < 2) continue;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(c);
  }
  const groups = [];
  for (const [name, members] of byName) {
    if (members.length < 2) continue;
    const phones = members.map(m => normalisePhone(m.phone)).filter(Boolean);
    const samePhone = phones.length >= 2 && new Set(phones).size === 1;
    groups.push({
      name,
      confidence: samePhone ? 'high' : 'name_only',
      accounts: members.map(m => ({ id: m.id, email: m.email, phoneOnFile: Boolean(normalisePhone(m.phone)) })),
    });
  }
  return groups.sort((a, b) => (a.confidence === 'high' ? -1 : 1) - (b.confidence === 'high' ? -1 : 1));
}

module.exports = { findPossibleDuplicates, normaliseName, normalisePhone };
