import type { Db } from './db';

/** Same SQL as supabase/migrations/20261231000000_titles.sql, run at startup. */
const SCHEMA = `
create table if not exists profile_titles (
  user_id uuid primary key references profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 24)
);
alter table profile_titles enable row level security;
revoke all on profile_titles from anon, authenticated;`;

export async function createTitles(db: Db) {
  await db.query(SCHEMA);
  return {
    /** An empty title removes it. Only the owner ever sets their own. */
    async set(userId: string, title: string) {
      if (!title) await db.query('delete from profile_titles where user_id = $1', [userId]);
      else await db.query('insert into profile_titles (user_id, title) values ($1,$2) on conflict (user_id) do update set title = $2', [userId, title]);
    },
    async all(): Promise<Record<string, string>> {
      const { rows } = await db.query<{ id: string; title: string }>(`select t.user_id as id, t.title from profile_titles t join profiles p on p.id = t.user_id where p.status = 'active'`);
      return Object.fromEntries(rows.map((r) => [r.id, r.title]));
    },
  };
}
