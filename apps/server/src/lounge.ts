import type { ChatMessage, Me } from '@truthloop/shared';
import type { Db } from './db';

/** Kept in step with supabase/migrations/20261230000000_lounge.sql, so the hosted database needs no manual step. */
const SCHEMA = `
create table if not exists lounge_messages (
  id bigserial primary key,
  sender_id uuid not null references profiles(id) on delete cascade,
  client_id uuid not null,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  unique (sender_id, client_id)
);
alter table lounge_messages enable row level security;
revoke all on lounge_messages from anon, authenticated;`;

const KEEP = 100;
const SELECT = `select m.id::text, m.client_id as "clientId", m.sender_id as "senderId", p.display_name as "senderName", p.color as color, m.body as text, m.created_at as "createdAt"
  from lounge_messages m join profiles p on p.id = m.sender_id`;

export async function createLounge(db: Db) {
  await db.query(SCHEMA);
  return {
    async history(): Promise<ChatMessage[]> {
      const { rows } = await db.query<ChatMessage>(`${SELECT} order by m.id desc limit ${KEEP}`);
      return rows.reverse();
    },
    async send(user: Me, clientId: string, text: string) {
      const inserted = await db.query('insert into lounge_messages (sender_id, client_id, body) values ($1,$2,$3) on conflict (sender_id, client_id) do nothing returning id', [user.id, clientId, text]);
      if (inserted.rowCount) await db.query('delete from lounge_messages where id < (select id from lounge_messages order by id desc offset $1 limit 1)', [KEEP - 1]);
      const { rows } = await db.query<ChatMessage>(`${SELECT} where m.sender_id = $1 and m.client_id = $2`, [user.id, clientId]);
      return { message: rows[0]!, fresh: !!inserted.rowCount };
    },
  };
}

/** One person at a time may share their screen. The slot frees itself if their page stops checking in. */
export function createMovie(now: () => number = Date.now) {
  const STALE_MS = 45_000;
  let presenter: { id: string; name: string; seen: number } | null = null;
  const current = () => (presenter && now() - presenter.seen < STALE_MS ? presenter : null);
  return {
    status: () => { const p = current(); return { presenter: p ? { id: p.id, name: p.name } : null }; },
    /** Returns false when someone else holds the slot. */
    claim(user: Me) {
      const p = current();
      if (p && p.id !== user.id) return false;
      presenter = { id: user.id, name: user.displayName, seen: now() };
      return true;
    },
    release(userId: string) { if (presenter?.id === userId) presenter = null; },
    isPresenter: (userId: string) => current()?.id === userId,
  };
}
