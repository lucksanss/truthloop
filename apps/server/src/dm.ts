import type { DmMessage, Me, Person } from '@truthloop/shared';
import type { Db } from './db';

/** Same SQL as supabase/migrations/20261230000000_messages.sql, run at startup so the hosted database needs no manual step. */
const SCHEMA = `
create table if not exists dm_messages (
  id bigserial primary key,
  sender_id uuid not null references profiles(id) on delete cascade,
  recipient_id uuid not null references profiles(id) on delete cascade,
  client_id uuid not null,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (sender_id, client_id),
  check (sender_id <> recipient_id)
);
create index if not exists dm_pair_idx on dm_messages (sender_id, recipient_id, id);
create index if not exists dm_unread_idx on dm_messages (recipient_id) where read_at is null;
alter table dm_messages enable row level security;
revoke all on dm_messages from anon, authenticated;`;

const COLUMNS = `m.id::text, m.client_id as "clientId", m.sender_id as "from", m.recipient_id as "to", m.body as text, m.created_at as "createdAt", m.read_at as "readAt"`;
export interface Conversation extends Person { text: string; createdAt: string; mine: boolean; unread: number }

export class DmError extends Error { constructor(public code: string, message: string) { super(message); } }

export async function createDm(db: Db) {
  await db.query(SCHEMA);
  return {
    async people(me: string): Promise<Person[]> {
      const { rows } = await db.query<Person>(`select id, display_name as name, color from profiles where status = 'active' and id <> $1 order by lower(display_name)`, [me]);
      return rows;
    },
    async person(id: string): Promise<Person | null> {
      const { rows } = await db.query<Person>(`select id, display_name as name, color from profiles where status = 'active' and id = $1`, [id]);
      return rows[0] ?? null;
    },
    async inbox(me: string): Promise<Conversation[]> {
      const { rows } = await db.query<Conversation>(`
        with m as (select *, case when sender_id = $1 then recipient_id else sender_id end as other from dm_messages where sender_id = $1 or recipient_id = $1),
        last as (select distinct on (other) other, id, body, created_at, sender_id from m order by other, id desc),
        unread as (select sender_id as other, count(*)::int as n from dm_messages where recipient_id = $1 and read_at is null group by 1)
        select p.id, p.display_name as name, p.color, l.body as text, l.created_at as "createdAt", (l.sender_id = $1) as mine, coalesce(u.n, 0) as unread
        from last l join profiles p on p.id = l.other left join unread u on u.other = l.other
        where p.status = 'active' order by l.id desc`, [me]);
      return rows;
    },
    async unreadTotal(me: string): Promise<number> {
      const { rows } = await db.query<{ n: number }>('select count(*)::int as n from dm_messages where recipient_id = $1 and read_at is null', [me]);
      return rows[0]!.n;
    },
    async thread(me: string, other: string): Promise<DmMessage[]> {
      const { rows } = await db.query<DmMessage>(`select ${COLUMNS} from dm_messages m where (m.sender_id = $1 and m.recipient_id = $2) or (m.sender_id = $2 and m.recipient_id = $1) order by m.id desc limit 100`, [me, other]);
      return rows.reverse();
    },
    async send(user: Me, to: string, clientId: string, text: string) {
      if (to === user.id) throw new DmError('self', 'You cannot message yourself.');
      if (!(await this.person(to))) throw new DmError('unavailable', 'That person is not available.');
      // Someone who blocked you cannot be messaged. The reply is the same as for any failure.
      const blocked = await db.query('select 1 from blocks where blocker_id = $1 and blocked_id = $2', [to, user.id]);
      if (blocked.rowCount) throw new DmError('unavailable', 'That person is not available.');
      const inserted = await db.query('insert into dm_messages (sender_id, recipient_id, client_id, body) values ($1,$2,$3,$4) on conflict (sender_id, client_id) do nothing returning id', [user.id, to, clientId, text]);
      const { rows } = await db.query<DmMessage>(`select ${COLUMNS} from dm_messages m where m.sender_id = $1 and m.client_id = $2`, [user.id, clientId]);
      return { message: rows[0]!, fresh: !!inserted.rowCount };
    },
    /** Marks what `other` sent to `me` as read. Returns when, or null if nothing was unread. */
    async read(me: string, other: string): Promise<string | null> {
      const { rows } = await db.query<{ at: string }>('update dm_messages set read_at = now() where recipient_id = $1 and sender_id = $2 and read_at is null returning read_at as at', [me, other]);
      return rows[0]?.at ?? null;
    },
  };
}
