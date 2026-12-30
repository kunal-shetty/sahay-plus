-- =============================================================================
-- Sahay+ — real schedules, one record per planned dose, and counted supply.
-- Run once in the Supabase SQL editor on an existing project, BEFORE the new
-- version of the site goes live. It keeps every medicine and every dose already
-- recorded, and running it again changes nothing.
-- schema.sql and full-reset.sql already include it.
-- =============================================================================

begin;

-- >>> schedules (the same lines are in schema.sql and full-reset.sql)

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

-- <<< schedules

commit;
