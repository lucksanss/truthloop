-- TRUTHLOOP schema. Only the server (direct Postgres connection) writes these tables.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(display_name) between 1 and 20),
  color text not null default '#7FD1B9',
  role text not null default 'player' check (role in ('admin','player')),
  status text not null default 'active' check (status in ('active','disabled')),
  must_change_password boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Internal username -> auth identity mapping. Never readable by clients.
create table public.auth_identities (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  email text not null unique
);
create table public.app_sessions (
  token_hash text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index app_sessions_user on public.app_sessions(user_id);

create table public.rooms (
  id uuid primary key,
  code text not null check (code ~ '^[A-Z2-9]{6}$'),
  name text not null check (char_length(name) between 1 and 32),
  host_id uuid references public.profiles(id) on delete set null,
  max_players int not null check (max_players between 2 and 10),
  comfort text not null check (comfort in ('chill','party','deep')),
  round_limit int check (round_limit between 1 and 100),
  privacy text not null check (privacy in ('code','approval')),
  locked boolean not null default false,
  status text not null default 'open' check (status in ('open','expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expired_at timestamptz
);
create unique index rooms_open_code on public.rooms(code) where status = 'open';

create table public.room_members (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  banned boolean not null default false,
  primary key (room_id, user_id)
);
create index room_members_user on public.room_members(user_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  client_id uuid not null,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  unique (room_id, sender_id, client_id)
);
create index messages_room_time on public.messages(room_id, created_at desc);

-- Authoritative game snapshot, one per room, versioned.
create table public.game_sessions (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  version int not null check (version > 0),
  phase text not null check (phase in ('LOBBY','SELECT_QUESTIONER','SELECT_ANSWERER','CHOOSING','ASKING_LIVE','RESPONDING','CONFIRMING','ROUND_END','FINISHED','PAUSED')),
  state jsonb not null,
  updated_at timestamptz not null default now()
);
-- Turn history. Deliberately no question or prompt text anywhere.
create table public.game_turns (
  id uuid primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  questioner_id uuid references public.profiles(id) on delete set null,
  answerer_id uuid references public.profiles(id) on delete set null,
  choice text check (choice in ('truth','dare')),
  auto_dare boolean not null default false,
  outcome text not null check (outcome in ('completed','cancelled')),
  ended_at timestamptz not null default now(),
  check (questioner_id is null or questioner_id <> answerer_id)
);
create index game_turns_room on public.game_turns(room_id, ended_at);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_id uuid not null references public.profiles(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  reason text not null check (char_length(reason) between 3 and 300),
  created_at timestamptz not null default now(),
  check (reporter_id <> reported_id)
);
create table public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

-- RLS on everything. The browser never talks to the database; these policies are defence in depth
-- in case the public anon key is used directly against the Supabase REST API.
alter table public.profiles enable row level security;
alter table public.auth_identities enable row level security;
alter table public.app_sessions enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.messages enable row level security;
alter table public.game_sessions enable row level security;
alter table public.game_turns enable row level security;
alter table public.reports enable row level security;
alter table public.blocks enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.blocks to authenticated;
create policy profiles_read_self on public.profiles for select to authenticated using (id = auth.uid());
create policy blocks_read_own on public.blocks for select to authenticated using (blocker_id = auth.uid());
