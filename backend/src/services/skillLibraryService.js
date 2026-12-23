const pool = require('../database/pool');
const { SKILLS, SKILL_ALIASES } = require('../config/skillSeedData');

const CACHE_TTL_MS = 60 * 1000;

let cache = {
  loadedFromDb: false,
  expiresAt: 0,
  skills: SKILLS.slice(),
  skillKeys: new Set(SKILLS.map((s) => s.skill_key)),
  aliasMap: buildAliasMap(SKILLS, SKILL_ALIASES),
};

function buildAliasMap(skillRows, aliasRows) {
  const map = new Map();
  for (const s of skillRows) {
    const key = String(s.skill_key || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (key) {
      map.set(key, key);
      const disp = String(s.display_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (disp) map.set(disp, key);
    }
  }
  for (const a of aliasRows) {
    const alias = String(a.alias || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const key = String(a.skill_key || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (alias && key) {
      map.set(alias, key);
    }
  }
  return map;
}

function getCachedAliasMap() {
  return cache.aliasMap;
}

function getCachedSkills() {
  return cache.skills;
}

function getCachedSkillKeys() {
  return cache.skillKeys;
}

function setSkillLibraryCache({ skills, aliases, loadedFromDb = false, ttlMs = CACHE_TTL_MS }) {
  const skillList = Array.isArray(skills) ? skills : [];
  const aliasList = Array.isArray(aliases) ? aliases : [];
  cache = {
    loadedFromDb,
    expiresAt: Date.now() + ttlMs,
    skills: skillList,
    skillKeys: new Set(skillList.map((s) => String(s.skill_key).trim().toLowerCase())),
    aliasMap: buildAliasMap(skillList, aliasList),
  };
  return cache;
}

function resetSkillLibraryCache() {
  cache = {
    loadedFromDb: false,
    expiresAt: 0,
    skills: SKILLS.slice(),
    skillKeys: new Set(SKILLS.map((s) => s.skill_key)),
    aliasMap: buildAliasMap(SKILLS, SKILL_ALIASES),
  };
}

/**
 * Load canonical skills and aliases from public.skills / public.skill_aliases.
 * Falls back cleanly to in-memory seed data if the DB is unavailable or not yet migrated.
 */
async function loadSkillLibrary(dbOrPool = pool, { force = false } = {}) {
  if (!force && cache.loadedFromDb && Date.now() < cache.expiresAt) {
    return cache;
  }

  try {
    const db = dbOrPool || pool;
    const [skillsRes, aliasesRes] = await Promise.all([
      db.query(
        `SELECT skill_key, display_name, category
           FROM public.skills
          WHERE is_active = TRUE
          ORDER BY display_name ASC`
      ),
      db.query(
        `SELECT sa.alias, sa.skill_key
           FROM public.skill_aliases sa
           JOIN public.skills s ON s.skill_key = sa.skill_key
          WHERE s.is_active = TRUE`
      ),
    ]);

    if (skillsRes.rows.length > 0) {
      return setSkillLibraryCache({
        skills: skillsRes.rows,
        aliases: aliasesRes.rows,
        loadedFromDb: true,
      });
    }
  } catch (err) {
    // Allow fallback when DB is offline or migration V42 has not run yet
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[skillLibrary] Falling back to bundled skill seed:', err.message);
    }
  }

  return cache;
}

async function getKnownSkills(dbOrPool = pool) {
  const lib = await loadSkillLibrary(dbOrPool);
  return lib.skills.map((s) => s.display_name).filter(Boolean);
}

/**
 * Resolve a requirement/skill label ONLY to an existing canonical skill_key in the library.
 * Returns null if no exact skill or alias exists (never invents vague keys).
 */
function lookupSkillKey(name, aliasMap = cache.aliasMap, skillKeys = cache.skillKeys) {
  const normalized = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return null;
  const resolved = aliasMap.get(normalized);
  if (resolved && skillKeys.has(resolved)) return resolved;
  return null;
}

module.exports = {
  loadSkillLibrary,
  getKnownSkills,
  getCachedAliasMap,
  getCachedSkills,
  getCachedSkillKeys,
  setSkillLibraryCache,
  resetSkillLibraryCache,
  lookupSkillKey,
  buildAliasMap,
};
