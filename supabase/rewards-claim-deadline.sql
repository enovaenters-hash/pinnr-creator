-- Optional claim deadline per reward: a fixed date (claim_by) or N days after winning (claim_days). Safe to run again.
alter table public.rewards add column if not exists claim_by timestamptz;
alter table public.rewards add column if not exists claim_days int check (claim_days is null or claim_days between 1 and 365);

-- A winner's own deadline.
create or replace function public.claim_deadline(r public.rewards, won timestamptz)
returns timestamptz language sql immutable as $$
  select case when r.claim_by is not null then r.claim_by
              when r.claim_days is not null and won is not null then won + make_interval(days => r.claim_days)
         end;
$$;

-- Claiming after the deadline is refused (returns false).
create or replace function public.claim_prize(p_reward uuid)
returns boolean language sql volatile security definer set search_path = public as $$
  update reward_winners w set claimed_at = coalesce(w.claimed_at, now())
    from rewards r
   where r.id = w.reward_id and w.reward_id = p_reward and w.user_id = auth.uid()
     and (w.claimed_at is not null or public.claim_deadline(r, w.won_at) is null or now() <= public.claim_deadline(r, w.won_at))
  returning true;
$$;
grant execute on function public.claim_prize(uuid) to authenticated;

drop function if exists public.rewards_board();
create or replace function public.rewards_board()
returns table (
  id uuid, title text, action text, threshold int, winners_max int, winners bigint, audience text,
  prize text, starts_at timestamptz, ends_at timestamptz, live boolean,
  target_label text, target_video uuid, target_url text, target_lat double precision, target_lng double precision,
  progress int, won boolean, won_at timestamptz, sent_at timestamptz, claim_how text, claimed_at timestamptz,
  claim_deadline timestamptz, claim_days int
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
         r.claim_days
    from rewards r
    left join reward_winners me on me.reward_id = r.id and me.user_id = auth.uid()
   where auth.uid() is not null
     and (public.reward_open_to(r, auth.uid()) or me.user_id is not null)
   order by (me.user_id is not null) desc, r.starts_at desc;
$$;
grant execute on function public.rewards_board() to authenticated;
