import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const ADMIN_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:54329/postgres';
const migrations = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));

/** Creates an empty database with all migrations applied. */
export async function freshDatabase(name: string) {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`create database ${name}`);
  await admin.end();
  const url = new URL(ADMIN_URL);
  url.pathname = '/' + name;
  const db = new pg.Client({ connectionString: url.href });
  await db.connect();
  await db.query(readFileSync(fileURLToPath(new URL('./bootstrap.sql', import.meta.url)), 'utf8'));
  for (const file of readdirSync(migrations).sort()) await db.query(readFileSync(join(migrations, file), 'utf8'));
  await db.end();
  return url.href;
}
