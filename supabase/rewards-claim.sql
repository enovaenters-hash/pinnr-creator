-- Winners tap "Claim reward": records when they asked for their prize (admin sees it). Safe to run again.
alter table public.reward_winners add column if not exists claimed_at timestamptz;

create or replace function public.claim_prize(p_reward uuid)
returns boolean language sql volatile security definer set search_path = public as $$
  update reward_winners set claimed_at = coalesce(claimed_at, now())
   where reward_id = p_reward and user_id = auth.uid()
  returning true;
$$;
grant execute on function public.claim_prize(uuid) to authenticated;

-- rewards_board(): add claimed_at so the page can show "Claim sent".
drop function if exists public.rewards_board();
create or replace function public.rewards_board()
returns table (
  id uuid, title text, action text, threshold int, winners_max int, winners bigint, audience text,
  prize text, starts_at timestamptz, ends_at timestamptz, live boolean,
  target_label text, target_video uuid, target_url text, target_lat double precision, target_lng double precision,
  progress int, won boolean, won_at timestamptz, sent_at timestamptz, claim_how text, claimed_at timestamptz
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
         case when me.user_id is not null then r.claim_how else null end,
         me.claimed_at
    from rewards r
    left join reward_winners me on me.reward_id = r.id and me.user_id = auth.uid()
   where auth.uid() is not null
     and (public.reward_open_to(r, auth.uid()) or me.user_id is not null)
   order by (me.user_id is not null) desc, r.starts_at desc;
$$;
grant execute on function public.rewards_board() to authenticated;
