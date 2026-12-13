import pg from 'pg';
import { SUPABASE_CA } from './supabase-ca';

/** A certificate given in the environment wins; hosted Supabase databases otherwise use the bundled one. */
export function caFor(url: string, ca?: string) {
  if (ca) return ca.replace(/\\n/g, '\n'); // Env UIs often store newlines as \n.
  return /@[^/?]*\.supabase\.(com|co)(:\d+)?(\/|\?|$)/i.test(url) ? SUPABASE_CA : undefined;
}

export type Db = pg.Pool;
export function createDb(url: string, ca?: string): Db {
  const cert = caFor(url, ca);
  const pool = new pg.Pool({ connectionString: url, max: 10, ...(cert ? { ssl: { ca: cert } } : {}) });
  pool.on('error', () => console.error('database connection error'));
  return pool;
}
export async function tx<T>(db: Db, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
