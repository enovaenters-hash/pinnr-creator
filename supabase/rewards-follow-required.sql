-- Optional "must be following creator X" requirement on a reward, so a prize only goes to that creator's fans.
-- Run once in Supabase → SQL editor (safe to run again). Needs rewards.sql, rewards-places.sql, rewards-claim.sql
-- and rewards-claim-deadline.sql first.

alter table public.rewards add column if not exists require_follow uuid references public.creators(id) on delete set null;

-- Does this person meet the follow requirement (or does the reward have none)? Following any time counts.
create or replace function public.reward_follow_ok(r public.rewards, uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select r.require_follow is null
      or exists (select 1 from follows f where f.user_id = uid and f.creator_id = r.require_follow);
$$;
revoke all on function public.reward_follow_ok(public.rewards, uuid) from public, anon, authenticated;

-- Winners now must also meet the follow requirement.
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
              and public.reward_follow_ok(x, uid)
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

-- The Rewards page: adds who you must follow, and whether you do.
drop function if exists public.rewards_board();
create or replace function public.rewards_board()
returns table (
  id uuid, title text, action text, threshold int, winners_max int, winners bigint, audience text,
  prize text, starts_at timestamptz, ends_at timestamptz, live boolean,
  target_label text, target_video uuid, target_url text, target_lat double precision, target_lng double precision,
  progress int, won boolean, won_at timestamptz, sent_at timestamptz, claim_how text, claimed_at timestamptz,
  claim_deadline timestamptz, claim_days int,
  require_follow uuid, follow_handle text, follow_ok boolean
)
language sql stable security definer set search_path = public as $$
  select r.id, r.title, r.action, r.threshold, r.winners_max,
         (select count(*) from reward_winners w where w.reward_id = r.id),
         r.audience, r.prize, r.starts_at, r.ends_at,
         public.reward_open_to(r, auth.uid()),
         coalesce(
           (select '@' || c.tiktok_username from creators c where c.id = r.target_creator),
           (select coalesce(v.place_name, v.address) from videos v where v.id = r.target_video),
           r.target_name, r.target_address,
           r.target_achievement),
         r.target_video, r.target_url, r.target_lat, r.target_lng,
         public.reward_progress(r, auth.uid()),
         me.user_id is not null, me.won_at, me.sent_at,
         case when me.user_id is not null then r.claim_how else null end,
         me.claimed_at,
         public.claim_deadline(r, me.won_at),
         r.claim_days,
         r.require_follow,
         (select '@' || c.tiktok_username from creators c where c.id = r.require_follow),
         public.reward_follow_ok(r, auth.uid())
    from rewards r
    left join reward_winners me on me.reward_id = r.id and me.user_id = auth.uid()
   where auth.uid() is not null
     and (public.reward_open_to(r, auth.uid()) or me.user_id is not null)
   order by (me.user_id is not null) desc, r.starts_at desc;
$$;
grant execute on function public.rewards_board() to authenticated;
