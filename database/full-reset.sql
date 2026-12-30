-- =============================================================================
-- Sahay+ — FRESH START: wipes Sahay+ and creates everything again, in one file.
--
-- ⚠️  IT CAN'T BE UNDONE. It deletes every medicine, dose, message and family,
-- and EVERY SIGN-IN ACCOUNT of this Supabase project. Everyone signs up again.
-- Don't run it in a project that another app also uses.
--
-- Paste all of it into the Supabase SQL editor and press Run. No other script
-- is needed after it. To keep your data, use setup.sql instead.
--
-- It is reset.sql, the accounts, then setup.sql. Change those files first; a
-- test checks that this one says the same.
-- =============================================================================

-- >>> reset.sql
-- 1. Drop every RLS policy on public tables
do $$
declare
  r record;
begin
  for r in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- 2. Drop triggers on public tables (including the auth-user one)
do $$
declare
  r record;
begin
  for r in
    select c.relname as table_name, t.tgname as trigger_name
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and not t.tgisinternal
  loop
    execute format('drop trigger if exists %I on public.%I', r.trigger_name, r.table_name);
  end loop;
end $$;

drop trigger if exists trg_on_auth_user_created on auth.users;

-- 3. Drop helper functions (and any that depend on the dropped types)
drop function if exists public.tg_set_updated_at() cascade;
drop function if exists public.is_in_relationship(uuid) cascade;
drop function if exists public.is_in_relationship_for_med(uuid) cascade;
drop function if exists public.handle_new_user() cascade;

-- 4. Drop tables in FK-safe order (children first, parents last)
drop table if exists public.calls                cascade;
drop table if exists public.push_devices         cascade;
drop table if exists public.notifications        cascade;
drop table if exists public.safety_checks        cascade;
drop table if exists public.handovers           cascade;
drop table if exists public.pharmacist_contacts cascade;
drop table if exists public.emergency_contacts  cascade;
drop table if exists public.messages            cascade;
drop table if exists public.wellness_entries    cascade;
drop table if exists public.day_closures        cascade;
drop table if exists public.contextual_notes    cascade;
drop table if exists public.timeline_events     cascade;
drop table if exists public.medication_logs     cascade;
drop table if exists public.medications         cascade;
drop table if exists public.care_members        cascade;
drop table if exists public.care_relationships  cascade;
drop table if exists public.users               cascade;

-- 5. Drop enums (so the recreated types are clean and include any new values)
drop type if exists public.notification_type   cascade;
drop type if exists public.safety_check_status cascade;
drop type if exists public.wellness_level      cascade;
drop type if exists public.note_link_type      cascade;
drop type if exists public.care_member_status  cascade;
drop type if exists public.care_member_role    cascade;
drop type if exists public.actor_type          cascade;
drop type if exists public.timeline_event_type cascade;
drop type if exists public.time_of_day         cascade;
drop type if exists public.caregiver_status    cascade;
drop type if exists public.user_role           cascade;
-- <<< reset.sql

-- Sign-in accounts. Without their profiles, which are gone now, they can't be used.
delete from auth.users;

-- >>> schema.sql
-- Required extensions -------------------------------------------------------
create extension if not exists "pgcrypto";   -- gen_random_uuid()
create extension if not exists "citext";     -- case-insensitive email

-- =============================================================================
-- ENUMS
-- =============================================================================

do $$ begin
  create type user_role           as enum ('caregiver', 'care_receiver', 'pharmacist');
exception when duplicate_object then null; end $$;

do $$ begin
  create type caregiver_status    as enum ('active', 'away', 'independent');
exception when duplicate_object then null; end $$;

do $$ begin
  create type time_of_day         as enum ('morning', 'afternoon', 'evening');
exception when duplicate_object then null; end $$;

do $$ begin
  create type timeline_event_type as enum (
    'medication_taken',
    'medication_skipped',
    'dose_changed',
    'medication_added',
    'medication_removed',
    'refill_noted',
    'note_added',
    'check_in',
    'day_closed',
    'wellness_logged',
    'voice_confirmed',
    'message_sent',
    'safety_check_triggered',
    'safety_check_dismissed',
    'safety_check_escalated',
    'fine_check_in',
    'help_requested',
    'handover_started',
    'handover_ended',
    'routine_changed'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type actor_type          as enum ('caregiver', 'care_receiver', 'pharmacist');
exception when duplicate_object then null; end $$;

do $$ begin
  create type care_member_role    as enum ('primary', 'member');
exception when duplicate_object then null; end $$;

do $$ begin
  create type care_member_status  as enum ('pending', 'active');
exception when duplicate_object then null; end $$;

do $$ begin
  create type note_link_type      as enum ('medication', 'day');
exception when duplicate_object then null; end $$;

do $$ begin
  create type wellness_level      as enum ('great', 'okay', 'not_great');
exception when duplicate_object then null; end $$;

do $$ begin
  create type safety_check_status as enum ('idle', 'pending_check', 'escalating');
exception when duplicate_object then null; end $$;

do $$ begin
  create type notification_type   as enum (
    'medication_reminder',
    'refill_warning',
    'safety_alert',
    'wellness_reminder',
    'message',
    'check_in_suggestion',
    'medication_taken'
  );
exception when duplicate_object then null; end $$;

-- Migration: extend the enum on an existing DB.  Run this snippet if
-- the type was already created without 'medication_taken'.
do $$ begin
  alter type public.notification_type add value if not exists 'medication_taken';
exception when others then null; end $$;

-- =============================================================================
-- 1. users
-- Public-profile table that mirrors auth.users (1:1).  The id column is
-- kept equal to auth.users.id so we can FK against it directly.
-- =============================================================================
create table if not exists public.users (
  id                  uuid        primary key references auth.users(id) on delete cascade,
  email               citext      unique not null,
  phone               varchar(20),
  name                varchar(100) not null,
  nickname            varchar(100),
  role                user_role,
  -- 6-char alphanumeric code that caregivers enter to link to this
  -- care receiver.  Only set for users whose role is 'care_receiver'.
  care_code           varchar(6)  unique,
  prefer_voice_confirm boolean    not null default false,
  push_token          text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists users_phone_idx   on public.users (phone);
create index if not exists users_care_code_idx on public.users (care_code);

-- Keep updated_at fresh
create or replace function public.tg_set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_users_updated_at on public.users;
create trigger trg_users_updated_at
before update on public.users
for each row execute function public.tg_set_updated_at();

-- =============================================================================
-- 2. care_relationships  ("care circle": exactly one per care receiver)
-- caregiver_id is the PRIMARY caregiver. Every caregiver in the circle,
-- including the primary, also has a row in care_members (below).
-- =============================================================================
create table if not exists public.care_relationships (
  id                  uuid              primary key default gen_random_uuid(),
  caregiver_id        uuid              not null references public.users(id) on delete cascade,
  care_receiver_id    uuid              not null unique references public.users(id) on delete cascade,
  caregiver_status    caregiver_status  not null default 'active',
  away_until          timestamptz,
  independent_times   time_of_day[]     not null default '{}',
  current_streak      integer           not null default 0,
  longest_streak      integer           not null default 0,
  total_days_tracked  integer           not null default 0,
  created_at          timestamptz       not null default now()
);

create index if not exists cr_caregiver_idx     on public.care_relationships (caregiver_id);

-- =============================================================================
-- 2b. care_members  (many caregivers per care receiver, many receivers per
-- caregiver).  The first caregiver to link becomes 'primary' and is active
-- straight away; later caregivers join as 'member' with status 'pending'
-- until the primary approves them.
-- =============================================================================
create table if not exists public.care_members (
  id                    uuid                primary key default gen_random_uuid(),
  care_relationship_id  uuid                not null references public.care_relationships(id) on delete cascade,
  user_id               uuid                not null references public.users(id) on delete cascade,
  member_role           care_member_role    not null default 'member',
  status                care_member_status  not null default 'pending',
  approved_by           uuid                references public.users(id) on delete set null,
  approved_at           timestamptz,
  created_at            timestamptz         not null default now(),
  unique (care_relationship_id, user_id)
);

create index if not exists care_members_user_idx on public.care_members (user_id, status);
create index if not exists care_members_rel_idx  on public.care_members (care_relationship_id, status);

-- Only one primary per circle
create unique index if not exists care_members_one_primary
  on public.care_members (care_relationship_id) where member_role = 'primary';

-- =============================================================================
-- 3. medications
-- =============================================================================
create table if not exists public.medications (
  id                  uuid          primary key default gen_random_uuid(),
  care_relationship_id uuid         not null references public.care_relationships(id) on delete cascade,
  name                varchar(100)  not null,
  dosage              varchar(50),
  time_of_day         time_of_day   not null,
  time                time,
  notes               text,
  simple_explanation  text,
  refill_days_left    integer,
  pharmacist_note     text,
  is_active           boolean       not null default true,
  created_at          timestamptz   not null default now(),
  updated_at          timestamptz   not null default now()
);

create index if not exists medications_relationship_idx on public.medications (care_relationship_id);

drop trigger if exists trg_medications_updated_at on public.medications;
create trigger trg_medications_updated_at
before update on public.medications
for each row execute function public.tg_set_updated_at();

-- =============================================================================
-- 4. medication_logs
-- =============================================================================
create table if not exists public.medication_logs (
  id            uuid        primary key default gen_random_uuid(),
  medication_id uuid        not null references public.medications(id) on delete cascade,
  date          date        not null,
  taken         boolean     not null,
  taken_at      timestamptz,
  marked_by     uuid        references public.users(id) on delete set null,
  streak        integer,
  created_at    timestamptz not null default now()
);

-- =============================================================================
-- 5. timeline_events
-- =============================================================================
create table if not exists public.timeline_events (
  id                    uuid                 primary key default gen_random_uuid(),
  care_relationship_id  uuid                 not null references public.care_relationships(id) on delete cascade,
  type                  timeline_event_type  not null,
  medication_id         uuid                 references public.medications(id) on delete set null,
  note                  text,
  actor_id              uuid                 references public.users(id) on delete set null,
  actor_type            actor_type,
  created_at            timestamptz          not null default now()
);

create index if not exists timeline_rel_created_idx
  on public.timeline_events (care_relationship_id, created_at desc);
create index if not exists timeline_med_idx
  on public.timeline_events (medication_id);

-- =============================================================================
-- 6. contextual_notes
-- =============================================================================
create table if not exists public.contextual_notes (
  id                    uuid           primary key default gen_random_uuid(),
  care_relationship_id  uuid           not null references public.care_relationships(id) on delete cascade,
  text                  text           not null,
  linked_type           note_link_type not null,
  linked_medication_id  uuid           references public.medications(id) on delete cascade,
  linked_date           date,
  created_at            timestamptz    not null default now(),
  created_by            uuid           references public.users(id) on delete set null,
  -- Exactly one of the two linked_* fields must be set
  constraint notes_link_ck check (
    (linked_type = 'medication' and linked_medication_id is not null and linked_date is null) or
    (linked_type = 'day'        and linked_date           is not null and linked_medication_id is null)
  )
);

create index if not exists notes_rel_idx        on public.contextual_notes (care_relationship_id);
create index if not exists notes_med_idx         on public.contextual_notes (linked_medication_id);
create index if not exists notes_date_idx        on public.contextual_notes (linked_date);

-- =============================================================================
-- 7. day_closures
-- =============================================================================
create table if not exists public.day_closures (
  id                    uuid        primary key default gen_random_uuid(),
  care_relationship_id  uuid        not null references public.care_relationships(id) on delete cascade,
  date                  date        not null,
  closed_at             timestamptz not null default now(),
  all_taken             boolean     not null,
  total_meds            integer     not null default 0,
  taken_count           integer     not null default 0,
  closed_by             uuid        references public.users(id) on delete set null,
  unique (care_relationship_id, date)
);

create index if not exists day_closures_rel_idx on public.day_closures (care_relationship_id, date desc);

-- =============================================================================
-- 8. wellness_entries
-- =============================================================================
create table if not exists public.wellness_entries (
  id                    uuid           primary key default gen_random_uuid(),
  care_relationship_id  uuid           not null references public.care_relationships(id) on delete cascade,
  user_id               uuid           not null references public.users(id) on delete cascade,
  date                  date           not null,
  level                 wellness_level not null,
  note                  text,
  created_at            timestamptz    not null default now()
);

create index if not exists wellness_rel_date_idx
  on public.wellness_entries (care_relationship_id, date desc);

-- =============================================================================
-- 9. messages
-- =============================================================================
create table if not exists public.messages (
  id                    uuid        primary key default gen_random_uuid(),
  care_relationship_id  uuid        not null references public.care_relationships(id) on delete cascade,
  from_user_id          uuid        not null references public.users(id) on delete cascade,
  text                  text        not null,
  is_read               boolean     not null default false,
  created_at            timestamptz not null default now()
);

create index if not exists messages_rel_created_idx
  on public.messages (care_relationship_id, created_at desc);

-- =============================================================================
-- 10. emergency_contacts
-- =============================================================================
create table if not exists public.emergency_contacts (
  id                    uuid         primary key default gen_random_uuid(),
  care_relationship_id  uuid         not null references public.care_relationships(id) on delete cascade,
  name                  varchar(100) not null,
  relationship          varchar(50),
  phone                 varchar(20)  not null,
  is_primary            boolean      not null default false,
  created_at            timestamptz  not null default now()
);

create index if not exists em_contacts_rel_idx on public.emergency_contacts (care_relationship_id);

-- =============================================================================
-- 11. pharmacist_contacts
-- =============================================================================
create table if not exists public.pharmacist_contacts (
  id                    uuid         primary key default gen_random_uuid(),
  care_relationship_id  uuid         not null references public.care_relationships(id) on delete cascade,
  name                  varchar(100) not null,
  phone                 varchar(20),
  address               text,
  last_refill_confirm   timestamptz,
  note                  text,
  created_at            timestamptz  not null default now()
);

create index if not exists pharm_contacts_rel_idx on public.pharmacist_contacts (care_relationship_id);

-- =============================================================================
-- 12. handovers
-- =============================================================================
create table if not exists public.handovers (
  id                    uuid         primary key default gen_random_uuid(),
  care_relationship_id  uuid         not null references public.care_relationships(id) on delete cascade,
  from_caregiver_id     uuid         not null references public.users(id) on delete cascade,
  to_person_name        varchar(100) not null,
  start_date            timestamptz  not null default now(),
  end_date              timestamptz,
  is_active             boolean      not null default true,
  created_at            timestamptz  not null default now()
);

create index if not exists handovers_rel_active_idx
  on public.handovers (care_relationship_id, is_active);

-- =============================================================================
-- 13. safety_checks
-- =============================================================================
create table if not exists public.safety_checks (
  id                    uuid                 primary key default gen_random_uuid(),
  care_relationship_id  uuid                 not null references public.care_relationships(id) on delete cascade,
  status                safety_check_status  not null default 'pending_check',
  triggered_at          timestamptz          not null default now(),
  resolved_at           timestamptz,
  escalated_to          uuid                 references public.users(id) on delete set null
);

create index if not exists safety_checks_rel_status_idx
  on public.safety_checks (care_relationship_id, status);

-- =============================================================================
-- 14. notifications
-- =============================================================================
create table if not exists public.notifications (
  id         uuid              primary key default gen_random_uuid(),
  user_id    uuid              not null references public.users(id) on delete cascade,
  type       notification_type not null,
  title      varchar(200)      not null,
  body       text,
  created_at timestamptz       not null default now(),
  sent_at    timestamptz,
  dedupe_key  text
);

create index if not exists notifications_user_idx
  on public.notifications (user_id, created_at desc);
-- The same missed dose, reported by several phones, is only saved once.
alter table public.notifications add column if not exists dedupe_key text; -- older projects
create unique index if not exists notifications_dedupe_idx
  on public.notifications (user_id, dedupe_key);

-- 15. push_devices
-- One row per phone or browser. `address` is the Firebase token or the web push
-- endpoint; it belongs to whoever signed in there last.
create table if not exists public.push_devices (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references public.users(id) on delete cascade,
  kind        text        not null check (kind in ('android', 'web')),
  address     text        not null unique,
  keys        jsonb,      -- web push only: { p256dh, auth }
  updated_at  timestamptz not null default now()
);
create index if not exists push_devices_user_idx on public.push_devices (user_id);

-- =============================================================================
-- ROW-LEVEL SECURITY
-- The Next.js API routes use the service_role key and enforce who may do
-- what (see lib/server-auth.ts).  The browser's anon client is only used for
-- auth and realtime, so it gets READ access to its own circles and no write
-- access at all: every write has to go through an API route.
-- =============================================================================

alter table public.users                enable row level security;
alter table public.care_relationships   enable row level security;
alter table public.care_members         enable row level security;
alter table public.medications          enable row level security;
alter table public.medication_logs      enable row level security;
alter table public.timeline_events      enable row level security;
alter table public.contextual_notes     enable row level security;
alter table public.day_closures         enable row level security;
alter table public.wellness_entries     enable row level security;
alter table public.messages             enable row level security;
alter table public.emergency_contacts   enable row level security;
alter table public.pharmacist_contacts  enable row level security;
alter table public.handovers            enable row level security;
alter table public.safety_checks        enable row level security;
alter table public.notifications        enable row level security;
alter table public.push_devices         enable row level security; -- no policies: only the API uses it

-- users: each user can read & update their own row
drop policy if exists "users self read"   on public.users;
create policy "users self read" on public.users
  for select using (auth.uid() = id);

drop policy if exists "users self update" on public.users;

-- A user is "in" a circle if they are its care receiver or an approved
-- (active) caregiver in care_members.
-- security definer so the check itself is not filtered by RLS on
-- care_members (which would recurse).
create or replace function public.is_in_relationship(relationship_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.care_relationships r
    where r.id = relationship_id and r.care_receiver_id = auth.uid()
  ) or exists (
    select 1 from public.care_members m
    where m.care_relationship_id = relationship_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  );
$$;

-- care_members: you can see your own membership rows, and every row of a
-- circle you belong to.  Writes go through the API (service role) only.
drop policy if exists "care_members_select" on public.care_members;
create policy "care_members_select" on public.care_members
  for select using (user_id = auth.uid() or public.is_in_relationship(care_relationship_id));

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('care_relationships', 'id'),
      ('medications',         'care_relationship_id'),
      ('medication_logs',     'medication_id'),   -- handled separately below
      ('timeline_events',     'care_relationship_id'),
      ('contextual_notes',    'care_relationship_id'),
      ('day_closures',        'care_relationship_id'),
      ('wellness_entries',    'care_relationship_id'),
      ('messages',            'care_relationship_id'),
      ('emergency_contacts',  'care_relationship_id'),
      ('pharmacist_contacts', 'care_relationship_id'),
      ('handovers',           'care_relationship_id'),
      ('safety_checks',       'care_relationship_id')
    ) as t(table_name, col)
  loop
    -- Skip tables that need a different policy (medication_logs)
    continue when r.table_name = 'medication_logs';

    execute format('drop policy if exists %I_select on public.%I', r.table_name, r.table_name);
    execute format(
      'create policy %I_select on public.%I for select using (public.is_in_relationship(%I))',
      r.table_name, r.table_name, r.col);
    execute format('drop policy if exists %I_write on public.%I', r.table_name, r.table_name);
  end loop;
end $$;

-- medication_logs is scoped via medication -> care_relationship
create or replace function public.is_in_relationship_for_med(med uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.medications m
    where m.id = med and public.is_in_relationship(m.care_relationship_id)
  );
$$;

drop policy if exists "medication_logs_select" on public.medication_logs;
create policy "medication_logs_select" on public.medication_logs
  for select using (public.is_in_relationship_for_med(medication_id));

drop policy if exists "medication_logs_write" on public.medication_logs;

-- notifications are per-user, not per-relationship
drop policy if exists "notifications self" on public.notifications;
create policy "notifications self" on public.notifications
  for select using (auth.uid() = user_id);

-- =============================================================================
-- AUTO-CREATE A public.users ROW ON SIGN-UP
-- =============================================================================

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.users (id, email, name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'name',''), null)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists trg_on_auth_user_created on auth.users;
create trigger trg_on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- =============================================================================
-- SCHEDULES, ONE RECORD PER PLANNED DOSE, AND SUPPLY  (same as schedules.sql)
-- =============================================================================

-- medications: when it is taken, and how much is left.
do $$
declare
  had_stock boolean := exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'medications' and column_name = 'stock');
begin
  alter table public.medications
    add column if not exists times      time[]       not null default '{}',  -- planned times of a day, in order
    add column if not exists weekdays   smallint[]   not null default '{}',  -- 1 = Monday to 7 = Sunday; empty = every day
    add column if not exists start_date date,                                -- first and last day, both included
    add column if not exists end_date   date,
    -- {"08:00": "2026-12-30T04:00:00Z"}: a time added later only counts from then,
    -- so changing a schedule never makes a dose late that nobody planned.
    add column if not exists times_since jsonb       not null default '{}',
    add column if not exists stock      numeric(8,2),                        -- tablets (or ml, puffs) left; null = not counted
    add column if not exists per_dose   numeric(6,2) not null default 1;     -- how many of those make one dose
  if not had_stock then
    -- Until now every medicine was one dose a day, so days left = doses left.
    update public.medications set stock = refill_days_left where refill_days_left is not null;
  end if;
end $$;
comment on column public.medications.refill_days_left is
  'Not used any more: the API works out the days left from stock and the schedule.';

-- time and time_of_day stay as the first planned time. A row that only has those gets its list from them.
create or replace function public.tg_medication_times()
returns trigger language plpgsql set search_path = public as $$
begin
  if cardinality(new.times) = 0 then
    new.times := array[coalesce(new.time, case new.time_of_day
      when 'morning' then time '08:00' when 'afternoon' then time '13:00' else time '19:00' end)];
  end if;
  return new;
end $$;
drop trigger if exists trg_medications_times on public.medications;
create trigger trg_medications_times before insert or update on public.medications
for each row execute function public.tg_medication_times();
-- Fills the list for medicines that are already there.
update public.medications set times = times where cardinality(times) = 0;

do $$ begin
  alter table public.medications add constraint medications_schedule_ck check (
    cardinality(times) between 1 and 12
    and weekdays <@ array[1,2,3,4,5,6,7]::smallint[]
    and (end_date is null or start_date is null or end_date >= start_date)
    and (stock is null or stock >= 0) and per_dose > 0
  );
exception when duplicate_object then null; end $$;

-- medication_logs: which planned dose of that day it was.
alter table public.medication_logs add column if not exists time time;
update public.medication_logs l set time = m.times[1]
from public.medications m where m.id = l.medication_id and l.time is null;

create or replace function public.tg_log_time()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.time is null then
    select times[1] into new.time from public.medications where id = new.medication_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_logs_time on public.medication_logs;
create trigger trg_logs_time before insert on public.medication_logs
for each row execute function public.tg_log_time();
alter table public.medication_logs alter column time set not null;

-- One record per planned dose, so a double tap can never count twice.
drop index if exists public.med_logs_med_date_uniq;
create unique index if not exists med_logs_dose_uniq
  on public.medication_logs (medication_id, date, time);

-- Supply goes down when a dose is taken and back up when that is undone. It is
-- done here so it happens exactly once, whichever app recorded the dose.
create or replace function public.tg_count_stock()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  was int := case when tg_op <> 'INSERT' and old.taken then 1 else 0 end;
  now_taken int := case when tg_op <> 'DELETE' and new.taken then 1 else 0 end;
begin
  if was <> now_taken then
    update medications set stock = greatest(0, stock - (now_taken - was) * per_dose)
    where id = case when tg_op = 'DELETE' then old.medication_id else new.medication_id end
      and stock is not null;
  end if;
  return null;
end $$;
drop trigger if exists trg_logs_stock on public.medication_logs;
create trigger trg_logs_stock after insert or update or delete on public.medication_logs
for each row execute function public.tg_count_stock();

-- =============================================================================
-- LANGUAGES  (same as languages.sql)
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

-- =============================================================================
-- CONSENT AND DELETING AN ACCOUNT  (same as accounts.sql)
-- =============================================================================
-- >>> accounts
-- What the person agreed to before any health data is saved, and when.
alter table public.users
  add column if not exists consent_version smallint,
  add column if not exists consent_at      timestamptz;

-- A circle outlives its main caregiver: without one, the receiver keeps their
-- medicines, and the next caregiver who enters the care code takes over.
alter table public.care_relationships alter column caregiver_id drop not null;
alter table public.care_relationships drop constraint if exists care_relationships_caregiver_id_fkey;
alter table public.care_relationships
  add constraint care_relationships_caregiver_id_fkey
  foreign key (caregiver_id) references public.users(id) on delete set null;

-- Before a main caregiver is deleted, whoever has been in the circle longest
-- becomes the main caregiver.
create or replace function public.tg_hand_over_circles()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  circle uuid;
  heir   uuid;
begin
  for circle in select id from care_relationships where caregiver_id = old.id loop
    heir := null;
    select user_id into heir from care_members
      where care_relationship_id = circle and user_id <> old.id and status = 'active'
      order by created_at, id limit 1;
    delete from care_members where care_relationship_id = circle and user_id = old.id;
    update care_members set member_role = 'primary'
      where care_relationship_id = circle and user_id = heir;
    update care_relationships set caregiver_id = heir where id = circle;
  end loop;
  return old;
end $$;
revoke execute on function public.tg_hand_over_circles() from public, anon, authenticated;
drop trigger if exists trg_users_hand_over on public.users;
create trigger trg_users_hand_over before delete on public.users
for each row execute function public.tg_hand_over_circles();
-- <<< accounts

-- =============================================================================
-- BACKUP PHONE CALLS  (same as calls.sql)
-- =============================================================================
-- >>> calls
-- One row per call. The number that was called isn't kept here. Rows outlive
-- accounts, without a name, so deleting an account never frees up money.
create table if not exists public.calls (
  id                    uuid          primary key default gen_random_uuid(),
  care_relationship_id  uuid          references public.care_relationships(id) on delete set null,
  user_id               uuid          references public.users(id) on delete set null,
  kind                  text          not null check (kind in ('sos', 'dose')),
  about                 text          not null,   -- the SOS, or the day and time of the dose
  attempt_id            text,                     -- Sarvam's id for the call
  status                text          not null default 'calling'
                                      check (status in ('calling', 'answered', 'missed', 'failed')),
  cost                  numeric(8,2)  not null,   -- rupees: the most it can cost, until it has ended
  created_at            timestamptz   not null default now()
);
create unique index if not exists calls_once_idx  on public.calls (kind, about, user_id);
create index if not exists calls_created_idx      on public.calls (created_at);
create index if not exists calls_rel_idx          on public.calls (care_relationship_id);
alter table public.calls enable row level security; -- no policies: only the API uses it

-- Sets aside the money for a call before anyone is rung. Answers with the new
-- row's id, or 'done' (this person was already called about this) or 'limit'.
-- Dose calls stop first: they may not touch the part kept for SOS.
create or replace function public.book_call(
  circle uuid, person uuid, call_kind text, call_about text,
  max_cost numeric, month_limit numeric, kept_for_sos numeric
) returns text language plpgsql security definer set search_path = public as $$
declare
  spent numeric;
  made  uuid;
begin
  perform pg_advisory_xact_lock(hashtext('sahay-calls')); -- one at a time, or two could pass the limit together
  if exists (select 1 from calls c where c.kind = call_kind and c.about = call_about and c.user_id = person) then
    return 'done';
  end if;
  select coalesce(sum(c.cost), 0) into spent from calls c
    where c.created_at >= date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  if spent + max_cost > month_limit - (case when call_kind = 'sos' then 0 else kept_for_sos end) then
    return 'limit';
  end if;
  insert into calls (care_relationship_id, user_id, kind, about, cost)
    values (circle, person, call_kind, call_about, max_cost) returning id into made;
  return made::text;
end $$;
revoke execute on function public.book_call(uuid, uuid, text, text, numeric, numeric, numeric) from public, anon, authenticated;
grant  execute on function public.book_call(uuid, uuid, text, text, numeric, numeric, numeric) to service_role;
-- <<< calls
-- <<< schema.sql

-- >>> cron.sql
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- The key that proves a call comes from this database. It is made here and never
-- leaves the project, so nobody has to copy it. The API can't read this schema.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.cron (
  only_row  boolean     primary key default true check (only_row),
  key       text        not null,
  last_run  timestamptz
);
insert into private.cron (key) values (encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (only_row) do update set key = excluded.key;

-- Is this the right key? Also remembers when the check last ran.
create or replace function public.cron_start(key text)
returns boolean language sql security definer set search_path = '' as $$
  with run as (
    update private.cron c set last_run = now() where c.key = cron_start.key returning 1
  )
  select exists (select 1 from run);
$$;

create or replace function public.cron_last_run()
returns timestamptz language sql stable security definer set search_path = '' as $$
  select last_run from private.cron;
$$;

-- Only the API may call them.
revoke execute on function public.cron_start(text) from public, anon, authenticated;
revoke execute on function public.cron_last_run()  from public, anon, authenticated;
grant  execute on function public.cron_start(text) to service_role;
grant  execute on function public.cron_last_run()  to service_role;

select cron.schedule('sahay-minute', '* * * * *', $$
  select net.http_post(
    url := 'https://sahay-plus.vercel.app/api/cron/minute',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select key from private.cron)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);

-- The scheduler keeps a line for every run. A week of them is enough.
select cron.schedule('sahay-tidy', '30 21 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '7 days';
$$);
-- <<< cron.sql

-- =============================================================================
-- REALTIME: open web pages hear about changes at once
-- =============================================================================
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['notifications', 'timeline_events', 'medications', 'medication_logs', 'wellness_entries', 'handovers'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

select 'Sahay+ is ready' as result;
