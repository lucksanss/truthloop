-- Lounge: one shared group chat for every account. The server also runs this at startup (idempotent).
create table if not exists lounge_messages (
  id bigserial primary key,
  sender_id uuid not null references profiles(id) on delete cascade,
  client_id uuid not null,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  unique (sender_id, client_id)
);
alter table lounge_messages enable row level security;
revoke all on lounge_messages from anon, authenticated;
