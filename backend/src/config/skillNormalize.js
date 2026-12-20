const ALIASES = {
  'node': 'nodejs', 'node.js': 'nodejs', 'nodejs': 'nodejs',
  'js': 'javascript', 'javascript': 'javascript',
  'postgres': 'postgresql', 'postgresql': 'postgresql', 'psql': 'postgresql',
  'rest': 'rest api', 'rest api': 'rest api', 'restful': 'rest api',
  'sql': 'sql', 'docker': 'docker', 'git': 'git', 'github': 'git',
  'c': 'c', 'c program': 'c',
};

function normalizeSkill(name) {
  const key = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return ALIASES[key] || key;
}

module.exports = { normalizeSkill };
