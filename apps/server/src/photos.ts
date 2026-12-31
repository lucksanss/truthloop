import type { Db } from './db';

/** Same SQL as supabase/migrations/20261230010000_photos.sql, run at startup. */
const SCHEMA = `
create table if not exists profile_photos (
  user_id uuid primary key references profiles(id) on delete cascade,
  data bytea not null check (octet_length(data) between 100 and 200000),
  updated_at timestamptz not null default now()
);
alter table profile_photos enable row level security;
revoke all on profile_photos from anon, authenticated;`;

export const MAX_PHOTO = 200_000;
/** Every JPEG starts FF D8 FF. The browser re-encodes the picture, so this is only a sanity check. */
export const looksLikeJpeg = (b: unknown): b is Buffer => Buffer.isBuffer(b) && b.length >= 100 && b.length <= MAX_PHOTO && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export async function createPhotos(db: Db) {
  await db.query(SCHEMA);
  return {
    async set(userId: string, data: Buffer) {
      await db.query('insert into profile_photos (user_id, data) values ($1,$2) on conflict (user_id) do update set data = $2, updated_at = now()', [userId, data]);
    },
    async remove(userId: string) { await db.query('delete from profile_photos where user_id = $1', [userId]); },
    async get(userId: string): Promise<{ data: Buffer; at: number } | null> {
      const { rows } = await db.query<{ data: Buffer; at: string }>(
        `select f.data, extract(epoch from f.updated_at)::text as at from profile_photos f join profiles p on p.id = f.user_id where f.user_id = $1 and p.status = 'active'`, [userId]);
      return rows[0] ? { data: rows[0].data, at: Math.round(Number(rows[0].at) * 1000) } : null;
    },
  };
}
