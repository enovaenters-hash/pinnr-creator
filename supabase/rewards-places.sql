-- Rewards at places nobody has posted yet (picked from a Google Maps link).
-- Run once in Supabase → SQL editor (safe to run again). Needs rewards.sql first.

alter table public.rewards add column if not exists target_name text;
alter table public.rewards add column if not exists target_address text;
alter table public.rewards add column if not exists target_lat double precision;
alter table public.rewards add column if not exists target_lng double precision;
alter table public.rewards add column if not exists target_url text;

-- Check-ins at a reward's place (only reward_check_in() adds rows).
create table if not exists public.reward_checkins (
  reward_id  uuid not null references public.rewards(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (reward_id, user_id)
);
alter table public.reward_checkins enable row level security;
drop policy if exists "checkins read own or admin" on public.reward_checkins;
create policy "checkins read own or admin" on public.reward_checkins for select using (user_id = auth.uid() or public.is_admin());

-- Meters between two points (good enough at city scale).
create or replace function public.meters_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 111320 * sqrt(power(lat2 - lat1, 2) + power((lng2 - lng1) * cos(radians((lat1 + lat2) / 2)), 2));
$$;

-- Check in where you are: counts for every open visit reward whose place is within 150m.
create or replace function public.reward_check_in(lat double precision, lng double precision)
returns table (reward_id uuid, place text)
language plpgsql volatile security definer set search_path = public as $$
#variable_conflict use_column
declare uid uuid := auth.uid(); r public.rewards;
begin
  if uid is null then return; end if;
  for r in select * from rewards x where x.action = 'visit_spot' and x.target_lat is not null and public.reward_open_to(x, uid)
  loop
    if public.meters_between(lat, lng, r.target_lat, r.target_lng) <= 150 then
      insert into reward_checkins (reward_id, user_id) values (r.id, uid) on conflict do nothing;
      reward_id := r.id; place := coalesce(r.target_name, r.target_address, 'this spot');
      return next;
    end if;
  end loop;
end;
$$;
grant execute on function public.reward_check_in(double precision, double precision) to authenticated;

-- Progress now also understands rewards aimed at a place (target_lat/lng) instead of a video.
create or replace function public.reward_progress(r public.rewards, uid uuid)
returns int language plpgsql stable security definer set search_path = public as $$
declare
  n int := 0;
  seen jsonb;
  tv public.videos;
  plat double precision; plng double precision; paddr text;
begin
  -- Where the reward's spot is: a picked place, or the picked video's spot.
  if r.target_lat is not null then
    plat := r.target_lat; plng := r.target_lng; paddr := r.target_address;
  elsif r.target_video is not null then
    select * into tv from videos where id = r.target_video;
    plat := tv.lat; plng := tv.lng; paddr := tv.address;
  end if;

  if r.action = 'follow_creator' then
    select count(*) into n from follows where user_id = uid and creator_id = r.target_creator and created_at >= r.starts_at;
  elsif r.action = 'follow_count' then
    select count(*) into n from follows where user_id = uid and created_at >= r.starts_at;
  elsif r.action = 'save_spot' then
    select count(*) into n from saved_videos s join videos v on v.id = s.video_id
     where s.user_id = uid and s.created_at >= r.starts_at
       and (v.id = r.target_video or (plat is not null and v.lat is not null and public.meters_between(v.lat, v.lng, plat, plng) <= 90));
  elsif r.action = 'save_count' then
    select count(*) into n from saved_videos where user_id = uid and created_at >= r.starts_at;
  elsif r.action = 'visit_spot' then
    select count(*) into n from visits x join videos v on v.id = x.video_id
     where x.user_id = uid and x.created_at >= r.starts_at
       and (v.id = r.target_video
            or (plat is not null and v.lat is not null and public.meters_between(v.lat, v.lng, plat, plng) <= 90)
            or (coalesce(paddr,'') <> '' and lower(coalesce(v.address,'')) = lower(paddr)));
    n := n + (select count(*) from reward_checkins c where c.reward_id = r.id and c.user_id = uid);
  elsif r.action = 'visit_count' then
    select count(*) into n from visits where user_id = uid and created_at >= r.starts_at;
  elsif r.action = 'make_group' then
    select count(*) into n from lists where user_id = uid and created_at >= r.starts_at;
  elsif r.action = 'post_spot' then
    select count(*) into n from videos where creator_id = uid and lat is not null and created_at >= r.starts_at;
  elsif r.action = 'post_at_spot' then
    if plat is not null then
      select count(*) into n from videos v where v.creator_id = uid and v.lat is not null and v.created_at >= r.starts_at
        and (public.meters_between(v.lat, v.lng, plat, plng) <= 90
             or (coalesce(paddr,'') <> '' and lower(coalesce(v.address,'')) = lower(paddr)));
    end if;
  elsif r.action = 'earn_achievement' then
    select coalesce(raw_user_meta_data->'achievements_seen_v2', '[]'::jsonb) into seen from auth.users where id = uid;
    if r.target_achievement = 'platinum' then
      n := case when seen ?& array['on-the-map','top-3-set','first-group','recruiter'] then 1 else 0 end;
    else
      n := case when seen ? r.target_achievement then 1 else 0 end;
    end if;
  end if;
  return n;
end;
$$;
revoke all on function public.reward_progress(public.rewards, uuid) from public, anon, authenticated;

-- The Rewards page, now with the place's name and a Google Maps link.
drop function if exists public.rewards_board();
create or replace function public.rewards_board()
returns table (
  id uuid, title text, action text, threshold int, winners_max int, winners bigint, audience text,
  prize text, starts_at timestamptz, ends_at timestamptz, live boolean,
  target_label text, target_video uuid, target_url text, target_lat double precision, target_lng double precision,
  progress int, won boolean, won_at timestamptz, sent_at timestamptz, claim_how text
)
language sql stable security definer set search_path = public as $$
  select r.id, r.title, r.action, r.threshold, r.winners_max,
         (select count(*) from reward_winners w where w.reward_id = r.id),
         r.audience, r.prize, r.starts_at, r.ends_at,
         public.reward_open_to(r, auth.uid()),
         coalesce(
           (select '@' || c.tiktok_username from creators c where c.id = r.target_creator), -- users see creators by TikTok handle
           (select coalesce(v.place_name, v.address) from videos v where v.id = r.target_video),
           r.target_name, r.target_address,
           r.target_achievement),
         r.target_video, r.target_url, r.target_lat, r.target_lng,
         public.reward_progress(r, auth.uid()),
         me.user_id is not null, me.won_at, me.sent_at,
         case when me.user_id is not null then r.claim_how else null end
    from rewards r
    left join reward_winners me on me.reward_id = r.id and me.user_id = auth.uid()
   where auth.uid() is not null
     and (public.reward_open_to(r, auth.uid()) or me.user_id is not null)
   order by (me.user_id is not null) desc, r.starts_at desc;
$$;
grant execute on function public.rewards_board() to authenticated;
