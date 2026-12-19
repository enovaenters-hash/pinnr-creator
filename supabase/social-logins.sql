-- POVGo: "Log in with TikTok". Links a TikTok account to a POVGo login (fans and creators).
-- Run once in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run. Safe to re-run.

-- PRIVATE: RLS is on with NO policies, so only the server (service-role key) can read or write it.
-- Holds no tokens. external_id is TikTok's open_id, which is different for each TikTok client key, so
-- rows made with Sandbox keys stop matching once Production keys are used (people just link again).
create table if not exists public.social_logins (
  user_id     uuid not null references auth.users(id) on delete cascade,
  platform    text not null check (platform in ('tiktok', 'instagram')),
  external_id text not null,
  handle      text,
  created_at  timestamptz not null default now(),
  primary key (user_id, platform),
  unique (platform, external_id)
);
alter table public.social_logins enable row level security;

-- The account the person picked as their main one ("Choose your main account", TikTok by default). Safe to re-run.
alter table public.social_logins add column if not exists is_primary boolean not null default false;
