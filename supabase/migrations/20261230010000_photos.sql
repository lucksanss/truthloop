-- Profile pictures: small JPEGs (resized in the browser), served only to signed-in players.
create table if not exists profile_photos (
  user_id uuid primary key references profiles(id) on delete cascade,
  data bytea not null check (octet_length(data) between 100 and 200000),
  updated_at timestamptz not null default now()
);
alter table profile_photos enable row level security;
revoke all on profile_photos from anon, authenticated;
