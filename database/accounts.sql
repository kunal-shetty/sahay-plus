-- =============================================================================
-- Sahay+ — consent, and deleting an account safely.
-- It deletes nothing and can be run again. setup.sql, schema.sql and
-- full-reset.sql already include it.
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
