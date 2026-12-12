-- POVGo creator links: a creator adds links to their socials, shop or tip jar.
-- They show as buttons on their public page /c/<username>.
-- Run once in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run. Safe to re-run.

create table if not exists public.creator_links (
  id         uuid primary key default gen_random_uuid(),
  creator_id uuid not null default auth.uid() references public.creators(id) on delete cascade,
  label      text not null check (char_length(label) between 1 and 30),
  url        text not null check (char_length(url) <= 500 and url ~* '^https?://[^\s]+$'),
  position   int  not null default 0,
  created_at timestamptz not null default now()
);
alter table public.creator_links enable row level security;

-- Anyone can see a creator's links, except while that creator is hidden (then only they and admins can).
drop policy if exists "creator links public read" on public.creator_links;
create policy "creator links public read" on public.creator_links
  for select using (
    creator_id = auth.uid()
    or public.is_admin()
    or exists (select 1 from public.creators c where c.id = creator_id and not c.hidden)
  );

-- Only the owner adds, edits or removes their own links.
drop policy if exists "creator links owner write" on public.creator_links;
create policy "creator links owner write" on public.creator_links
  for all using (creator_id = auth.uid()) with check (creator_id = auth.uid());

-- At most 10 links per creator.
create or replace function public.creator_links_limit() returns trigger
language plpgsql as $$
begin
  if (select count(*) from public.creator_links where creator_id = new.creator_id) >= 10 then
    raise exception 'You can add up to 10 links.';
  end if;
  return new;
end;
$$;
drop trigger if exists creator_links_limit on public.creator_links;
create trigger creator_links_limit before insert on public.creator_links
  for each row execute function public.creator_links_limit();

create index if not exists creator_links_creator_idx on public.creator_links (creator_id, position, created_at);
