import { describe, expect, it, vi } from 'vitest';
import { one, project, script } from './helpers/postgres';

/** database/setup.sql, the one file that makes or updates everything. */

vi.setConfig({ testTimeout: 60_000 }); // the first test also starts Postgres

const id = (n: number) => `'00000000-0000-4000-8000-${String(n).padStart(12, '0')}'`;
const [RECEIVER, ANITA, VIKRAM, CIRCLE, PILL] = [1, 2, 3, 10, 20].map(id);
const text = (f: string) => script(f).replace(/\r/g, '');
const block = (f: string, name: string) => text(f).split(new RegExp(`^-- [<>]{3} ${name}$`, 'm'))[1].trim();

const PEOPLE = `
  insert into auth.users (id, email) values (${RECEIVER}, 'r@x.com'), (${ANITA}, 'a@x.com'), (${VIKRAM}, 'v@x.com');
  insert into care_relationships (id, caregiver_id, care_receiver_id) values (${CIRCLE}, ${ANITA}, ${RECEIVER});
  insert into care_members (care_relationship_id, user_id, member_role, status) values (${CIRCLE}, ${ANITA}, 'primary', 'active');
  insert into medications (id, care_relationship_id, name, time_of_day, time, refill_days_left) values (${PILL}, ${CIRCLE}, 'Amlodipine', 'morning', '08:30', 12);
  insert into medication_logs (medication_id, date, taken) values (${PILL}, '2026-12-01', true);
  insert into messages (care_relationship_id, from_user_id, text) values (${CIRCLE}, ${ANITA}, 'Hello');`;

/** A project from the first version: no push, schedules, languages or accounts. */
async function oldest() {
  const pg = await project();
  const s = text('schema.sql');
  const start = s.indexOf('-- 15. push_devices'), rls = s.indexOf('-- ROW-LEVEL SECURITY');
  await pg.exec((s.slice(0, start) + s.slice(rls, s.indexOf('-- SCHEDULES, ONE RECORD'))).replace(/^alter table public.push_devices.*$/m, ''));
  await pg.exec(`drop index notifications_dedupe_idx; alter table notifications drop column dedupe_key;
    create unique index med_logs_med_date_uniq on medication_logs (medication_id, date);`);
  await pg.exec(PEOPLE);
  return pg;
}
const columns = async (pg: any) => (await pg.query(`select table_name, column_name, data_type, is_nullable from information_schema.columns
  where table_schema = 'public' order by 1, 2`)).rows;

describe('setup.sql', () => {
  it('says the same as the scripts it is made of', () => {
    const body = (s: string, from: string, to?: string) => s.slice(s.indexOf(from), to ? s.indexOf(to) : undefined).replace(/\n-- =+\s*$/, '').trim();
    expect(block('setup.sql', 'schema\\.sql')).toBe(body(text('schema.sql'), '-- Required extensions', '\n-- DONE'));
    expect(block('setup.sql', 'cron\\.sql')).toBe(body(text('cron.sql'), 'create extension'));
    for (const part of ['accounts', 'calls'])
      for (const f of ['schema.sql', 'full-reset.sql']) expect(block(f, part)).toBe(block(`${part}.sql`, part));
  });

  it('creates everything in an empty project, and can be run again', async () => {
    const pg = await project('setup.sql', 'setup.sql');
    expect(await columns(pg)).toEqual(await columns(await project('schema.sql')));
    expect(Number(await one(pg, 'select count(*) from cron.job'))).toBe(2);
    expect(Number(await one(pg, `select count(*) from pg_publication_tables where pubname = 'supabase_realtime'`))).toBe(6);
    expect(Number(await one(pg, `select count(*) from pg_tables where schemaname = 'public' and not rowsecurity`))).toBe(0);
  });

  it('updates the oldest project and keeps its data', async () => {
    const pg = await oldest();
    for (let i = 0; i < 2; i++) await pg.exec(script('setup.sql'));
    expect(await columns(pg)).toEqual(await columns(await project('schema.sql')));
    expect((await pg.query('select name, times::text, stock::float from medications')).rows).toEqual([{ name: 'Amlodipine', times: '{08:30:00}', stock: 12 }]);
    expect((await pg.query('select date::text, time::text, taken from medication_logs')).rows).toEqual([{ date: '2026-12-01', time: '08:30:00', taken: true }]);
    expect((await pg.query('select text, translations from messages')).rows).toEqual([{ text: 'Hello', translations: {} }]);
    expect((await pg.query('select distinct language, consent_at from users')).rows).toEqual([{ language: 'en', consent_at: null }]);
  });
});

describe('full-reset.sql', () => {
  it('says the same as reset.sql and setup.sql', () => {
    const s = text('setup.sql');
    expect(text('full-reset.sql')).toContain(s.slice(s.indexOf('-- >>> schema.sql')));
    const reset = text('reset.sql');
    expect(block('full-reset.sql', 'reset\\.sql')).toBe(reset.slice(reset.indexOf('-- 1. Drop'), reset.indexOf('-- NEXT STEP')).replace(/\n-- =+\s*$/, '').trim());
  });

  it('wipes an old project, accounts too, and new people can sign up', async () => {
    const pg = await oldest();
    for (let i = 0; i < 2; i++) await pg.exec(script('full-reset.sql'));
    expect(await columns(pg)).toEqual(await columns(await project('schema.sql')));
    for (const t of ['auth.users', 'users', 'medications', 'messages']) expect(Number(await one(pg, `select count(*) from ${t}`))).toBe(0);
    expect(Number(await one(pg, 'select count(*) from cron.job'))).toBe(2);
    await pg.exec(PEOPLE);
    expect(Number(await one(pg, 'select count(*) from users'))).toBe(3);
    await pg.exec('set role service_role');
    expect(Number(await one(pg, 'select count(*) from medications'))).toBe(1); // the API can read the new tables
  });
});

describe('deleting an account', () => {
  const primary = (pg: any) => one(pg, `select caregiver_id from care_relationships where id = ${CIRCLE}`);

  it('hands the circle to the next caregiver, and keeps the medicines when there is none', async () => {
    const pg = await project('setup.sql');
    await pg.exec(PEOPLE);
    await pg.exec(`insert into care_members (care_relationship_id, user_id, status) values (${CIRCLE}, ${VIKRAM}, 'active')`);
    await pg.exec(`delete from auth.users where id = ${ANITA}`);
    expect(`'${await primary(pg)}'`).toBe(VIKRAM);
    expect(await one(pg, 'select member_role from care_members')).toBe('primary');
    await pg.exec(`delete from auth.users where id = ${VIKRAM}`);
    expect(await primary(pg)).toBeNull();
    expect(Number(await one(pg, 'select count(*) from medications'))).toBe(1);
  });

  it('never makes someone who is still waiting the main caregiver', async () => {
    const pg = await project('setup.sql');
    await pg.exec(PEOPLE);
    await pg.exec(`insert into care_members (care_relationship_id, user_id) values (${CIRCLE}, ${VIKRAM})`);
    await pg.exec(`delete from auth.users where id = ${ANITA}`);
    expect(await primary(pg)).toBeNull();
    expect(await one(pg, 'select status from care_members')).toBe('pending');
  });

  it('removes everything about a care receiver', async () => {
    const pg = await project('setup.sql');
    await pg.exec(PEOPLE);
    await pg.exec(`delete from auth.users where id = ${RECEIVER}`);
    for (const t of ['care_relationships', 'medications', 'medication_logs', 'messages']) expect(Number(await one(pg, `select count(*) from ${t}`))).toBe(0);
  });
});

describe('the monthly limit for calls', () => {
  const book = (pg: any, kind: string, about: string, who = ANITA) =>
    one(pg, `select book_call(${CIRCLE}, ${who}, '${kind}', '${about}', 14, 100, 40)`);

  it('stops dose calls first, then every call, and never passes the limit', async () => {
    const pg = await project('setup.sql');
    await pg.exec(PEOPLE);
    for (let i = 0; i < 4; i++) expect(await book(pg, 'dose', `d${i}`)).toMatch(/^[0-9a-f-]{36}$/); // 56 of 60
    expect(await book(pg, 'dose', 'd4')).toBe('limit');
    for (let i = 0; i < 3; i++) expect(await book(pg, 'sos', `s${i}`)).toMatch(/^[0-9a-f-]{36}$/); // 98 of 100
    expect(await book(pg, 'sos', 's3')).toBe('limit');
    expect(Number(await one(pg, 'select sum(cost) from calls'))).toBe(98);

    await pg.exec(`update calls set created_at = now() - interval '40 days'`); // a new month
    expect(await book(pg, 'dose', 'd5')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('calls one person once about one thing, and keeps counting after they leave', async () => {
    const pg = await project('setup.sql');
    await pg.exec(PEOPLE);
    await book(pg, 'sos', 'a');
    expect(await book(pg, 'sos', 'a')).toBe('done');
    expect(await book(pg, 'sos', 'a', VIKRAM)).toMatch(/^[0-9a-f-]{36}$/);
    await pg.exec(`delete from auth.users where id in (${ANITA}, ${RECEIVER})`);
    expect(Number(await one(pg, 'select sum(cost) from calls'))).toBe(28);
  });

  it('can only be used by the API', async () => {
    const pg = await project('setup.sql');
    await pg.exec('set role authenticated');
    await expect(book(pg, 'sos', 'a')).rejects.toThrow(/permission denied/);
    expect(Number(await one(pg, 'select count(*) from calls'))).toBe(0);
  });
});
