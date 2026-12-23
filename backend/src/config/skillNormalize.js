const { getCachedAliasMap, loadSkillLibrary } = require('../services/skillLibraryService');

function normalizeSkill(name, aliasMap = getCachedAliasMap()) {
  const key = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!key) return '';
  return aliasMap.get(key) || key;
}

async function normalizeSkillFromLibrary(name, db) {
  const lib = await loadSkillLibrary(db);
  return normalizeSkill(name, lib.aliasMap);
}

module.exports = { normalizeSkill, normalizeSkillFromLibrary };
