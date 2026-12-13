import pg from 'pg';

export type Db = pg.Pool;
export function createDb(url: string, ca?: string): Db {
  // Env UIs often store newlines as \n.
  const pool = new pg.Pool({ connectionString: url, max: 10, ...(ca ? { ssl: { ca: ca.replace(/\\n/g, '\n') } } : {}) });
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
