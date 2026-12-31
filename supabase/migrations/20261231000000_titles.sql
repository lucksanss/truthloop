-- Optional funny title each player chooses for themselves, shown beside their name in games.
create table if not exists profile_titles (
  user_id uuid primary key references profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 24)
);
alter table profile_titles enable row level security;
revoke all on profile_titles from anon, authenticated;
