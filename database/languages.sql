-- =============================================================================
-- Sahay+ — a language for each person, and translated messages.
-- Run once in the Supabase SQL editor on an existing project, before deploying
-- code that has it. It deletes nothing and can be run again.
-- schema.sql and full-reset.sql already include it.
-- =============================================================================

-- >>> languages
alter table public.users
  add column if not exists language text not null default 'en';
alter table public.users drop constraint if exists users_language_ck;
alter table public.users
  add constraint users_language_ck check (language in ('en', 'hi', 'mr'));

-- What a message says in the other languages of the circle: {"hi": "…"}.
-- `text` always stays exactly as it was written.
alter table public.messages
  add column if not exists translations jsonb not null default '{}';
-- <<< languages
