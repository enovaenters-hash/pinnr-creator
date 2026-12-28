-- Events: creators post events, fans and/or creators see them and say if they're going.
-- Run once in Supabase → SQL editor (safe to run again). Needs schema.sql and hide-creators.sql first.

-- ─── Events ──────────────────────────────────────────────────────────────────
-- The date and time are kept exactly as the creator typed them (the event's own local time), so everyone sees the same clock time.
create table if not exists public.events (
  id               uuid primary key default gen_random_uuid(),
  creator_id       uuid not null references public.creators(id) on delete cascade,
  title            text not null,
  event_date       date not null,
  event_time       time not null,
  location         text not null,
  details          text not null,
  invite_fans      boolean not null default true,
  invite_creators  boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint events_title    check (char_length(btrim(title)) between 1 and 100),
  constraint events_location check (char_length(btrim(location)) between 1 and 200),
  constraint events_details  check (char_length(btrim(details)) between 1 and 2000),
  constraint events_invited  check (invite_fans or invite_creators)
);
create index if not exists events_date_idx on public.events (event_date, event_time);
create index if not exists events_creator_idx on public.events (creator_id);
alter table public.events enable row level security;

-- Who is a creator (has a creator profile). Everyone else signed in counts as a fan.
create or replace function public.is_creator()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.creators where id = auth.uid());
$$;
grant execute on function public.is_creator() to authenticated;

-- Can the signed-in person see this event? The host and admins always can; others only if their kind is invited.
create or replace function public.event_visible(e public.events)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    e.creator_id = auth.uid()
    or public.is_admin()
    or (not public.creator_is_hidden(e.creator_id) and (
         (e.invite_creators and public.is_creator())
      or (e.invite_fans and not public.is_creator())))
  );
$$;
grant execute on function public.event_visible(public.events) to authenticated;

drop policy if exists "events read" on public.events;
create policy "events read" on public.events for select using (public.event_visible(events));

-- Only creators make events, and only as themselves.
drop policy if exists "events creator insert" on public.events;
create policy "events creator insert" on public.events for insert
  with check (creator_id = auth.uid() and public.is_creator());

-- The host edits and deletes their own; admins can edit and delete any.
drop policy if exists "events owner or admin update" on public.events;
create policy "events owner or admin update" on public.events for update
  using (creator_id = auth.uid() or public.is_admin())
  with check (creator_id = auth.uid() or public.is_admin());
drop policy if exists "events owner or admin delete" on public.events;
create policy "events owner or admin delete" on public.events for delete
  using (creator_id = auth.uid() or public.is_admin());

create or replace function public.events_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists events_touch on public.events;
create trigger events_touch before update on public.events for each row execute function public.events_touch();

-- ─── Who's going ─────────────────────────────────────────────────────────────
create table if not exists public.event_attendees (
  event_id    uuid not null references public.events(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  status      text not null,
  updated_at  timestamptz not null default now(),
  primary key (event_id, user_id),
  constraint event_attendees_status check (status in ('going','maybe','no'))
);
create index if not exists event_attendees_user_idx on public.event_attendees (user_id);
alter table public.event_attendees enable row level security;
-- Rows are only written through set_event_rsvp(); people can read their own, admins can read all.
drop policy if exists "rsvp read own or admin" on public.event_attendees;
create policy "rsvp read own or admin" on public.event_attendees for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "rsvp admin delete" on public.event_attendees;
create policy "rsvp admin delete" on public.event_attendees for delete using (public.is_admin());

-- Say you're going / maybe / can't go. Pass null to take your answer back.
create or replace function public.set_event_rsvp(p_event uuid, p_status text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare uid uuid := auth.uid(); ev public.events;
begin
  if uid is null then return null; end if;
  select * into ev from events where id = p_event;
  if ev.id is null or not public.event_visible(ev) then return null; end if;
  if p_status is null then
    delete from event_attendees where event_id = p_event and user_id = uid;
    return null;
  end if;
  if p_status not in ('going','maybe','no') then return null; end if;
  insert into event_attendees (event_id, user_id, status) values (p_event, uid, p_status)
    on conflict (event_id, user_id) do update set status = excluded.status, updated_at = now();
  return p_status;
end $$;
grant execute on function public.set_event_rsvp(uuid, text) to authenticated;

-- Every event the signed-in person can see, with the host, the going / maybe counts and their own answer.
create or replace function public.event_board()
returns table (
  id uuid, creator_id uuid, handle text, host_name text, avatar_url text,
  title text, event_date date, event_time time, location text, details text,
  invite_fans boolean, invite_creators boolean, going bigint, maybe bigint, my_status text, created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select e.id, e.creator_id, c.tiktok_username, coalesce(nullif(c.display_name, ''), '@' || c.tiktok_username), c.avatar_url,
         e.title, e.event_date, e.event_time, e.location, e.details, e.invite_fans, e.invite_creators,
         (select count(*) from event_attendees a where a.event_id = e.id and a.status = 'going'),
         (select count(*) from event_attendees a where a.event_id = e.id and a.status = 'maybe'),
         (select a.status from event_attendees a where a.event_id = e.id and a.user_id = auth.uid()),
         e.created_at
    from events e join creators c on c.id = e.creator_id
   where public.event_visible(e)
   order by e.event_date, e.event_time;
$$;
grant execute on function public.event_board() to authenticated;

-- Who said going or maybe (names only as they set them up; fans without a name show as "POVGo fan").
create or replace function public.event_people(p_event uuid)
returns table (name text, handle text, avatar_url text, status text, is_me boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(c.display_name, ''), case when c.id is not null then '@' || c.tiktok_username end,
                  nullif(u.raw_user_meta_data ->> 'display_name', ''), 'POVGo fan'),
         c.tiktok_username, c.avatar_url, a.status, a.user_id = auth.uid()
    from event_attendees a
    join events e on e.id = a.event_id
    join auth.users u on u.id = a.user_id
    left join creators c on c.id = a.user_id
   where a.event_id = p_event and a.status in ('going','maybe') and public.event_visible(e)
   order by (a.status = 'going') desc, a.updated_at;
$$;
grant execute on function public.event_people(uuid) to authenticated;

-- Admin: how many said going / maybe for every event (admins only).
create or replace function public.event_counts_admin()
returns table (event_id uuid, going bigint, maybe bigint, no bigint)
language sql stable security definer set search_path = public as $$
  select a.event_id,
         count(*) filter (where a.status = 'going'), count(*) filter (where a.status = 'maybe'), count(*) filter (where a.status = 'no')
    from event_attendees a where public.is_admin() group by a.event_id;
$$;
grant execute on function public.event_counts_admin() to authenticated;
