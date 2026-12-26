const { Pool } = require('pg');

const rawDbUrl = (process.env.DATABASE_URL || '').trim();

if (!rawDbUrl && process.env.NODE_ENV === 'production') {
  throw new Error('DATABASE_URL environment variable is required.');
}

const isRemote = rawDbUrl.includes('supabase') || rawDbUrl.includes('pooler') || rawDbUrl.includes('aws') || rawDbUrl.includes('render') || process.env.NODE_ENV === 'production';

let pool;

if (rawDbUrl) {
  try {
    // Validate URL syntax without logging credentials
    new URL(rawDbUrl);
  } catch (_) {
    console.warn('[DB] DATABASE_URL could not be parsed as a valid URL. If your password contains special characters like "@", URL-encode them (e.g. "@" -> "%40").');
  }

  pool = new Pool({
    connectionString: rawDbUrl,
    ssl: isRemote
      ? { rejectUnauthorized: false }
      : false,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  });

  pool.on('connect', () => {
    if (process.env.NODE_ENV !== 'test') {
      console.log('Database connected');
    }
  });

  pool.on('error', (err) => {
    console.error('Database pool error:', err.message || err);
  });
} else {
  const createDbUnavailableError = () => {
    const err = new Error('DATABASE_URL is not configured. Please set DATABASE_URL in backend/.env to connect PostgreSQL.');
    err.code = 'ECONNREFUSED';
    return err;
  };
  pool = {
    query: async () => {
      throw createDbUnavailableError();
    },
    connect: async () => {
      throw createDbUnavailableError();
    },
    end: async () => {},
    on: () => {},
  };
}

module.exports = pool;
