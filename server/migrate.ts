import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadConfig } from './config.js';
import { createPool } from './db.js';

const pool = createPool(loadConfig(process.env));
if (!pool.query || !pool.end) throw new Error('Database migrations require DATABASE_URL; in-memory mock mode does not support SQL migrations.');
try {
  const client = await (pool as unknown as import('pg').Pool).connect();
  try {
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
const files = ['001_initial.sql'];
    for (const name of files) {
      const exists = await client.query('SELECT 1 FROM schema_migrations WHERE name=$1', [name]);
      if (exists.rowCount) continue;
      await client.query('BEGIN');
      try {
        await client.query(await readFile(resolve('server/migrations', name), 'utf8'));
        await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [name]);
        await client.query('COMMIT');
        console.log(`Applied ${name}`);
      } catch (error) { await client.query('ROLLBACK'); throw error; }
    }
  } finally { client.release(); }
} finally { await pool.end(); }
