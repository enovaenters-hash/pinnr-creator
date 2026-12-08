-- Lets a creator tag each video as Food, Fashion, Travel, Events or Other.
-- Empty (null) means "use the creator's profile types", so nothing changes for existing videos.
-- Run once in the Supabase SQL editor. Safe to run again.
alter table public.videos add column if not exists content_type text;
alter table public.videos drop constraint if exists videos_content_type_check;
alter table public.videos add constraint videos_content_type_check
  check (content_type is null or content_type in ('food', 'fashion', 'travel', 'events', 'other'));
