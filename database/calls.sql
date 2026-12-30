-- =============================================================================
-- Sahay+ — backup phone calls and their monthly limit.
-- It deletes nothing and can be run again. setup.sql, schema.sql and
-- full-reset.sql already include it.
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
