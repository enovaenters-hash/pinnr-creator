-- Check in: fans credit the creator whose POV brought them to a spot.
-- Run once in Supabase → SQL editor (safe to run again). Needs visits.sql and rewards-places.sql first.

alter table public.visits add column if not exists verified boolean not null default false; -- true = phone was at the spot
alter table public.visits add column if not exists reaction text;
alter table public.visits drop constraint if exists visits_reaction;
alter table public.visits add constraint visits_reaction check (reaction is null or reaction in ('worth','loved','good','meh'));

-- Credit a creator's video for your visit. Only works when you're within 200 m of that video's spot.
create or replace function public.credit_visit(p_video uuid, p_lat double precision, p_lng double precision)
returns table (ok boolean, place text, handle text, message text)
language plpgsql volatile security definer set search_path = public as $$
declare uid uuid := auth.uid(); v public.videos; who text;
begin
  if uid is null then ok := false; message := 'Sign in to check in.'; return next; return; end if;
  select * into v from videos where id = p_video and hidden = false;
  if v.id is null or v.lat is null then ok := false; message := 'That spot isn''t on the map.'; return next; return; end if;
  select tiktok_username into who from creators where id = v.creator_id;
  if public.meters_between(p_lat, p_lng, v.lat, v.lng) > 200 then
    ok := false; place := coalesce(v.place_name, v.address); handle := who;
    message := 'You need to be at the spot to check in.'; return next; return;
  end if;
  insert into visits (user_id, video_id, verified) values (uid, p_video, true)
    on conflict (user_id, video_id) do update set verified = true;
  perform * from public.reward_check_in(p_lat, p_lng); -- also counts for rewards at this place
  ok := true; place := coalesce(v.place_name, v.address); handle := who; message := null;
  return next;
end;
$$;
grant execute on function public.credit_visit(uuid, double precision, double precision) to authenticated;

-- How was it? (only on a visit you already credited)
create or replace function public.react_visit(p_video uuid, p_reaction text)
returns boolean language sql volatile security definer set search_path = public as $$
  update visits set reaction = p_reaction
   where user_id = auth.uid() and video_id = p_video and p_reaction in ('worth','loved','good','meh')
  returning true;
$$;
grant execute on function public.react_visit(uuid, text) to authenticated;

-- Fan reactions for the signed-in creator, now with how many loved it.
drop function if exists public.creator_reactions(timestamptz);
create or replace function public.creator_reactions(since timestamptz)
returns table (video_id uuid, place_name text, saves bigint, last_save_at timestamptz, visits bigint, last_visit_at timestamptz, loved bigint)
language sql stable security definer set search_path = public as $$
  select v.id,
         coalesce(v.place_name, v.address),
         (select count(*) from public.saved_videos s where s.video_id = v.id and s.created_at >= since and s.user_id <> v.creator_id),
         (select max(s.created_at) from public.saved_videos s where s.video_id = v.id and s.created_at >= since and s.user_id <> v.creator_id),
         (select count(*) from public.visits x where x.video_id = v.id and x.created_at >= since and x.user_id <> v.creator_id),
         (select max(x.created_at) from public.visits x where x.video_id = v.id and x.created_at >= since and x.user_id <> v.creator_id),
         (select count(*) from public.visits x where x.video_id = v.id and x.created_at >= since and x.user_id <> v.creator_id and x.reaction in ('worth','loved'))
    from public.videos v
   where v.creator_id = auth.uid();
$$;
grant execute on function public.creator_reactions(timestamptz) to authenticated;
