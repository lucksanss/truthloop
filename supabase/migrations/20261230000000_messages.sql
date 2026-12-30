-- Direct messages between accounts. The server also runs this at startup (idempotent).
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
revoke all on dm_messages from anon, authenticated;
