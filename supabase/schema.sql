-- ============================================================================
-- Aetheris: Pulau Melayang & Glider — Supabase PostgreSQL Schema & RLS Policy
-- Salin seluruh isi file ini ke SQL Editor di dashboard Supabase Anda.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Tabel saved_worlds: menyimpan hasil bangunan sandbox & Share Code 6 digit
create table if not exists public.saved_worlds (
  id uuid primary key default gen_random_uuid(),
  share_code text unique not null check (char_length(share_code) = 6),
  title text not null default 'Pulau Aetheris' check (char_length(trim(title)) between 1 and 80),
  objects jsonb not null default '[]'::jsonb check (
    jsonb_typeof(objects) = 'array' and jsonb_array_length(objects) <= 300
  ),
  crystals_collected int not null default 0 check (crystals_collected between 0 and 8),
  best_time_ms int null check (best_time_ms is null or best_time_ms > 0),
  owner_id uuid null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_saved_worlds_share_code on public.saved_worlds (share_code);

-- Trigger otomatis untuk updated_at
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_saved_worlds_updated_at on public.saved_worlds;
create trigger trg_saved_worlds_updated_at
  before update on public.saved_worlds
  for each row
  execute function public.handle_updated_at();

-- 2. Tabel leaderboard: catatan waktu tercepat mengumpulkan 8/8 kristal
create table if not exists public.leaderboard (
  id uuid primary key default gen_random_uuid(),
  player_name text not null check (char_length(trim(player_name)) between 1 and 32),
  completion_time_ms int not null check (completion_time_ms between 5000 and 86400000),
  created_at timestamptz not null default now()
);

create index if not exists idx_leaderboard_time on public.leaderboard (completion_time_ms asc);

-- 3. Aktifkan Row Level Security (RLS)
alter table public.saved_worlds enable row level security;
alter table public.leaderboard enable row level security;

-- Policy saved_worlds
drop policy if exists "saved_worlds_public_read" on public.saved_worlds;
create policy "saved_worlds_public_read"
  on public.saved_worlds
  for select
  using (true);

drop policy if exists "saved_worlds_validated_insert" on public.saved_worlds;
create policy "saved_worlds_validated_insert"
  on public.saved_worlds
  for insert
  with check (
    char_length(share_code) = 6
    and char_length(trim(title)) between 1 and 80
    and jsonb_typeof(objects) = 'array'
    and jsonb_array_length(objects) <= 300
    and crystals_collected between 0 and 8
    and (owner_id is null or owner_id = auth.uid())
  );

drop policy if exists "saved_worlds_owner_update" on public.saved_worlds;
create policy "saved_worlds_owner_update"
  on public.saved_worlds
  for update
  using (auth.uid() is not null and auth.uid() = owner_id)
  with check (
    auth.uid() = owner_id
    and char_length(trim(title)) between 1 and 80
    and jsonb_typeof(objects) = 'array'
    and jsonb_array_length(objects) <= 300
    and crystals_collected between 0 and 8
  );

-- Policy leaderboard
drop policy if exists "leaderboard_public_read" on public.leaderboard;
create policy "leaderboard_public_read"
  on public.leaderboard
  for select
  using (true);

drop policy if exists "leaderboard_validated_insert" on public.leaderboard;
create policy "leaderboard_validated_insert"
  on public.leaderboard
  for insert
  with check (
    char_length(trim(player_name)) between 1 and 32
    and completion_time_ms between 5000 and 86400000
  );
