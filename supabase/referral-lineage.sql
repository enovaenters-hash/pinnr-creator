-- Referral lineage for creators: how many people joined through you (level 1), through the creators you
-- invited (level 2), and so on. Numbers only, never names.
-- Run once in Supabase → SQL editor (safe to run again). Needs referrals.sql first.

create or replace function public.referral_lineage()
returns table (level int, people bigint)
language sql stable security definer set search_path = public as $$
  with recursive tree as (
    select s.user_id, 1 as lvl
      from public.referral_signups s
     where s.creator_id = auth.uid()
    union all
    select s.user_id, t.lvl + 1
      from public.referral_signups s
      join tree t on s.creator_id = t.user_id
     where t.lvl < 10
  )
  select lvl, count(*)::bigint from tree where auth.uid() is not null group by lvl order by lvl;
$$;
grant execute on function public.referral_lineage() to authenticated;
