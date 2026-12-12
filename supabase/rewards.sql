-- Admin rewards: "the first X people who do Y win a prize".
-- Run once in Supabase → SQL editor (safe to run again). Needs schema.sql, fan.sql and visits.sql first.

-- ─── Rewards the admin sets up ───────────────────────────────────────────────
create table if not exists public.rewards (
  id                 uuid primary key default gen_random_uuid(),
  title              text not null,
  action             text not null,
  target_creator     uuid references public.creators(id) on delete set null,
  target_video       uuid references public.videos(id) on delete set null,
  target_achievement text,
  threshold          int  not null default 1,
  winners_max        int  not null default 10,
  audience           text not null default 'all',
  prize              text not null default '',
  claim_how          text not null default '',
  starts_at          timestamptz not null default now(),
  ends_at            timestamptz,
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  constraint rewards_action check (action in (
    'follow_creator','follow_count','save_spot','save_count','visit_spot','visit_count',
    'make_group','post_spot','post_at_spot','earn_achievement')),
  constraint rewards_audience check (audience in ('all','fans','creators')),
  constraint rewards_threshold check (threshold between 1 and 1000),
  constraint rewards_winners check (winners_max between 1 and 10000)
);
alter table public.rewards enable row level security;
drop policy if exists "rewards admin" on public.rewards;
create policy "rewards admin" on public.rewards for all using (public.is_admin()) with check (public.is_admin());

-- ─── Winners (only check_my_rewards() adds rows) ─────────────────────────────
create table if not exists public.reward_winners (
  reward_id  uuid not null references public.rewards(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text,
  email      text,
  won_at     timestamptz not null default now(),
  sent_at    timestamptz,
  primary key (reward_id, user_id)
);
create index if not exists reward_winners_user_idx on public.reward_winners (user_id);
alter table public.reward_winners enable row level security;
drop policy if exists "winners read own or admin" on public.reward_winners;
create policy "winners read own or admin" on public.reward_winners for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "winners admin update" on public.reward_winners;
create policy "winners admin update" on public.reward_winners for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "winners admin delete" on public.reward_winners;
create policy "winners admin delete" on public.reward_winners for delete using (public.is_admin());

-- ─── How far a person is toward one reward (counts only what happened after it started) ──
create or replace function public.reward_progress(r public.rewards, uid uuid)
returns int language plpgsql stable security definer set search_path = public as $$
declare
  n int := 0;
  seen jsonb;
  tv public.videos;
begin
  if r.action = 'follow_creator' then
    select count(*) into n from follows where user_id = uid and creator_id = r.target_creator and created_at >= r.starts_at;
  elsif r.action = 'follow_count' then
    select count(*) into n from follows where user_id = uid and created_at >= r.starts_at;
  elsif r.action = 'save_spot' then
    select count(*) into n from saved_videos where user_id = uid and video_id = r.target_video and created_at >= r.starts_at;
  elsif r.action = 'save_count' then
    select count(*) into n from saved_videos where user_id = uid and created_at >= r.starts_at;
  elsif r.action = 'visit_spot' then
    select count(*) into n from visits x join videos v on v.id = x.video_id
     join videos t on t.id = r.target_video
     where x.user_id = uid and x.created_at >= r.starts_at
       and (v.id = t.id or (lower(coalesce(v.address,'')) <> '' and lower(v.address) = lower(t.address))
            or (abs(v.lat - t.lat) < 0.0008 and abs(v.lng - t.lng) < 0.0008));
  elsif r.action = 'visit_count' then
    select count(*) into n from visits where user_id = uid and created_at >= r.starts_at;
  elsif r.action = 'make_group' then
    select count(*) into n from lists where user_id = uid and created_at >= r.starts_at;
  elsif r.action = 'post_spot' then
    select count(*) into n from videos where creator_id = uid and lat is not null and created_at >= r.starts_at;
  elsif r.action = 'post_at_spot' then
    select * into tv from videos where id = r.target_video;
    if tv.id is not null then
      select count(*) into n from videos v where v.creator_id = uid and v.lat is not null and v.created_at >= r.starts_at
        and ((lower(coalesce(v.address,'')) <> '' and lower(v.address) = lower(coalesce(tv.address,'')))
             or (abs(v.lat - tv.lat) < 0.0008 and abs(v.lng - tv.lng) < 0.0008));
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

-- Is this reward live and open to this person?
create or replace function public.reward_open_to(r public.rewards, uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select r.active and r.starts_at <= now() and (r.ends_at is null or r.ends_at > now())
     and (r.audience = 'all'
          or (r.audience = 'creators' and exists (select 1 from creators where id = uid))
          or (r.audience = 'fans' and not exists (select 1 from creators where id = uid)));
$$;
revoke all on function public.reward_open_to(public.rewards, uuid) from public, anon, authenticated;

-- ─── Check and claim: wins every open reward the person now qualifies for, first come first served ──
create or replace function public.check_my_rewards()
returns table (reward_id uuid, title text, prize text, claim_how text, won_at timestamptz)
language plpgsql volatile security definer set search_path = public as $$
#variable_conflict use_column
declare
  uid uuid := auth.uid();
  r public.rewards;
  who text;
  mail text;
begin
  if uid is null or exists (select 1 from admins where user_id = uid) then return; end if;
  for r in select * from rewards x
            where public.reward_open_to(x, uid)
              and not exists (select 1 from reward_winners w where w.reward_id = x.id and w.user_id = uid)
  loop
    if public.reward_progress(r, uid) >= (case when r.action in ('follow_creator','save_spot','visit_spot','post_at_spot','earn_achievement') then 1 else r.threshold end) then
      perform pg_advisory_xact_lock(hashtext(r.id::text));
      if (select count(*) from reward_winners w where w.reward_id = r.id) < r.winners_max then
        select coalesce(nullif(c.display_name, ''), '@' || c.tiktok_username) into who from creators c where c.id = uid;
        select email, coalesce(who, nullif(raw_user_meta_data->>'display_name', ''), split_part(email, '@', 1))
          into mail, who from auth.users where id = uid;
        insert into reward_winners (reward_id, user_id, name, email) values (r.id, uid, who, mail)
          on conflict do nothing;
        if found then
          reward_id := r.id; title := r.title; prize := r.prize; claim_how := r.claim_how; won_at := now();
          return next;
        end if;
      end if;
    end if;
  end loop;
end;
$$;
grant execute on function public.check_my_rewards() to authenticated;

-- ─── The Rewards page: live rewards open to you, plus any you've won ─────────
create or replace function public.rewards_board()
returns table (
  id uuid, title text, action text, threshold int, winners_max int, winners bigint, audience text,
  prize text, starts_at timestamptz, ends_at timestamptz, live boolean,
  target_label text, target_video uuid, progress int,
  won boolean, won_at timestamptz, sent_at timestamptz, claim_how text
)
language sql stable security definer set search_path = public as $$
  select r.id, r.title, r.action, r.threshold, r.winners_max,
         (select count(*) from reward_winners w where w.reward_id = r.id),
         r.audience, r.prize, r.starts_at, r.ends_at,
         public.reward_open_to(r, auth.uid()),
         coalesce(
           (select '@' || c.tiktok_username from creators c where c.id = r.target_creator), -- users see creators by TikTok handle
           (select coalesce(v.place_name, v.address) from videos v where v.id = r.target_video),
           r.target_achievement),
         r.target_video,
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
