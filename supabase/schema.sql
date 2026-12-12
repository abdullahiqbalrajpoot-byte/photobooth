-- Run this once in your Supabase SQL Editor (https://supabase.com/dashboard -> SQL Editor)

create table if not exists public.booth_sessions (
  id text primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  left_photos jsonb not null default '[null, null, null, null]'::jsonb,
  right_photos jsonb not null default '[null, null, null, null]'::jsonb,
  left_completed boolean not null default false,
  right_completed boolean not null default false,
  friend_joined boolean not null default false,
  friend_joined_at timestamptz,
  completed_at timestamptz,
  left_city text not null default '',
  right_city text not null default ''
);

-- Grant table access to Supabase anon/authenticated roles
grant usage on schema public to anon, authenticated;
grant select, insert, update on table public.booth_sessions to anon, authenticated;

-- Enable Row Level Security with capability-URL access (13-char random session IDs)
alter table public.booth_sessions enable row level security;

drop policy if exists "Anyone can read a session" on public.booth_sessions;
create policy "Anyone can read a session"
  on public.booth_sessions for select
  using (true);

drop policy if exists "Anyone can create a session" on public.booth_sessions;
create policy "Anyone can create a session"
  on public.booth_sessions for insert
  with check (true);

drop policy if exists "Anyone can update a session" on public.booth_sessions;
create policy "Anyone can update a session"
  on public.booth_sessions for update
  using (true);

-- Enable Realtime updates for live two-person sync
do $$
begin
  alter publication supabase_realtime add table public.booth_sessions;
exception
  when duplicate_object then null;
end $$;
