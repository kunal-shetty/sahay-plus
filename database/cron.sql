-- =============================================================================
-- Sahay+ — the server's own check for late doses, every minute.
-- Run once in the Supabase SQL editor. It adds to the project and deletes no
-- app data. Running it again is safe: it makes a new key and replaces the job.
--
-- If your site has another address, change it near the end of this file.
-- To stop the check:  select cron.unschedule('sahay-minute');
-- =============================================================================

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
