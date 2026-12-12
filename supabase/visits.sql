-- Pings: "Been here" answers and fan reactions for creators.
-- Run once in Supabase → SQL editor. Safe to run again.

-- ─── Visits ("Been here") ────────────────────────────────────────────────────
create table if not exists public.visits (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  video_id   uuid not null references public.videos(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, video_id)
);
alter table public.visits enable row level security;
drop policy if exists "visits own" on public.visits;
create policy "visits own" on public.visits
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ─── Fan reactions on the signed-in creator's spots ──────────────────────────
-- Counts only (never who), since a given time, leaving out the creator's own saves/visits.
create or replace function public.creator_reactions(since timestamptz)
returns table (video_id uuid, place_name text, saves bigint, last_save_at timestamptz, visits bigint, last_visit_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.id,
         coalesce(v.place_name, v.address),
         (select count(*) from public.saved_videos s where s.video_id = v.id and s.created_at >= since and s.user_id <> v.creator_id),
         (select max(s.created_at) from public.saved_videos s where s.video_id = v.id and s.created_at >= since and s.user_id <> v.creator_id),
         (select count(*) from public.visits x where x.video_id = v.id and x.created_at >= since and x.user_id <> v.creator_id),
         (select max(x.created_at) from public.visits x where x.video_id = v.id and x.created_at >= since and x.user_id <> v.creator_id)
    from public.videos v
   where v.creator_id = auth.uid();
$$;
grant execute on function public.creator_reactions(timestamptz) to authenticated;
