import { Pool, types } from 'pg';
import { SCHEMA } from './schema.js';

// COUNT(*) and SUM() come back as strings from node-postgres; the dashboard counts with them.
types.setTypeParser(20, (value) => Number(value));
types.setTypeParser(1700, (value) => Number(value));

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
if (!connectionString) {
  throw new Error('DATABASE_URL is not set. Point it at a Postgres database, for example the one Neon gives you.');
}

const needsSsl = /neon\.tech|sslmode=require|supabase|render\.com/.test(connectionString);

export const pool = new Pool({
  connectionString,
  max: Number(process.env.PGPOOL_MAX || 5),
  idleTimeoutMillis: 10_000,
  ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
});

// The queries in this app were written with ? placeholders. Postgres wants $1, $2, ..., so
// they are numbered here in one place. Question marks inside quoted SQL text are left alone.
function toPg(sql) {
  let out = '';
  let n = 0;
  let inString = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'") { inString = !inString; out += ch; continue; }
    if (ch === '?' && !inString) { n += 1; out += `$${n}`; continue; }
    out += ch;
  }
  return out;
}

export const db = {
  prepare(sql) {
    const text = toPg(sql);
    return {
      async get(...args) {
        const result = await pool.query(text, args);
        return result.rows[0];
      },
      async all(...args) {
        const result = await pool.query(text, args);
        return result.rows;
      },
      async run(...args) {
        const result = await pool.query(text, args);
        return { changes: result.rowCount, lastInsertRowid: result.rows[0] ? result.rows[0].id : undefined };
      },
    };
  },
  async exec(sql) {
    await pool.query(sql);
  },
};

// The tables are created once per cold start, and every request waits on the same promise,
// so only the first request after a deployment pays for it.
let readyPromise = null;
export function ready() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await db.exec(SCHEMA);
    })().catch((error) => {
      readyPromise = null; // let the next request try again
      throw error;
    });
  }
  return readyPromise;
}
