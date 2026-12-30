import { describe, expect, it, vi } from 'vitest';
import { one, project, script } from './helpers/postgres';

/** database/schedules.sql, run in a real Postgres. */

vi.setConfig({ testTimeout: 30_000 }); // the first test also starts Postgres

/** One family in a project from before schedules.sql: a medicine a day, and doses by day. */
const FAMILY = `
  insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'r@x.com'), ('00000000-0000-4000-8000-000000000002', 'c@x.com');
  insert into care_relationships (id, caregiver_id, care_receiver_id) values
    ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001');
  insert into medications (id, care_relationship_id, name, time_of_day, time, refill_days_left) values
    ('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000010', 'Amlodipine', 'morning', '08:30', 12),
    ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000010', 'Metformin', 'evening', null, null);
  insert into medication_logs (medication_id, date, taken) values
    ('00000000-0000-4000-8000-000000000020', '2026-12-01', true), ('00000000-0000-4000-8000-000000000020', '2026-12-02', false),
    ('00000000-0000-4000-8000-000000000021', '2026-12-01', true);
`;
const PILL = "'00000000-0000-4000-8000-000000000020'";

describe('schedules.sql', () => {
  /** schema.sql as it was before schedules.sql. */
  async function before() {
    const pg = await project();
    const now = script('schema.sql');
    const start = now.indexOf('-- SCHEDULES, ONE RECORD');
    await pg.exec(now.slice(0, start) + now.slice(now.indexOf('-- DONE')));
    await pg.exec('create unique index med_logs_med_date_uniq on medication_logs (medication_id, date)');
    await pg.exec(FAMILY);
    return pg;
  }
  const meds = async (pg: any) => (await pg.query(
    'select name, times::text, weekdays::text, stock::float, per_dose::float from medications order by name')).rows;
  const logs = async (pg: any) => (await pg.query('select date::text, time::text, taken from medication_logs order by date, time')).rows;

  it('keeps every medicine and dose, and can be run again', async () => {
    const pg = await before();
    for (let i = 0; i < 2; i++) {
      await pg.exec(script('schedules.sql'));
      expect(await meds(pg)).toEqual([
        { name: 'Amlodipine', times: '{08:30:00}', weekdays: '{}', stock: 12, per_dose: 1 },
        { name: 'Metformin', times: '{19:00:00}', weekdays: '{}', stock: null, per_dose: 1 },
      ]);
      expect(await logs(pg)).toEqual([
        { date: '2026-12-01', time: '08:30:00', taken: true },
        { date: '2026-12-01', time: '19:00:00', taken: true },
        { date: '2026-12-02', time: '08:30:00', taken: false },
      ]);
    }
    await pg.exec(`update medications set stock = null where id = ${PILL}`);
    await pg.exec(script('schedules.sql'));
    expect((await meds(pg))[0].stock).toBeNull(); // the old number does not come back
  });

  it('counts supply once per dose, and gives it back when undone', async () => {
    const pg = await project('schema.sql');
    await pg.exec(FAMILY);
    const left = () => one(pg, `select stock::float from medications where id = ${PILL}`);
    const dose = (time: string, taken: boolean) => pg.exec(
      `insert into medication_logs (medication_id, date, time, taken) values (${PILL}, '2026-12-24', '${time}', ${taken})
       on conflict (medication_id, date, time) do update set taken = excluded.taken`);
    await pg.exec(`update medications set stock = 3, per_dose = 0.5, times = '{08:00,20:00}' where id = ${PILL}`);
    await dose('08:00', true);
    await dose('08:00', true);
    expect(await left()).toBe(2.5);
    await dose('20:00', true);
    expect(await left()).toBe(2);
    await dose('20:00', false);
    expect(await left()).toBe(2.5);
    await pg.exec(`delete from medication_logs where date = '2026-12-24'`);
    expect(await left()).toBe(3);
    await pg.exec(`update medications set stock = 0.2 where id = ${PILL}`);
    await dose('08:00', true);
    expect(await left()).toBe(0);
    await pg.exec(`delete from medications where id = ${PILL}`); // its doses go with it
    expect(Number(await one(pg, 'select count(*) from medication_logs'))).toBe(1);
  });

  it('refuses a schedule that makes no sense', async () => {
    const pg = await project('schema.sql');
    await pg.exec(FAMILY);
    for (const bad of ["weekdays = '{8}'", "start_date = '2026-12-02', end_date = '2026-12-01'", 'stock = -1', 'per_dose = 0'])
      await expect(pg.exec(`update medications set ${bad}`), bad).rejects.toThrow(/medications_schedule_ck/);
  });

  it('is the same in all three files', () => {
    const block = script('schedules.sql').replace(/\r/g, '').split(/^-- [<>]{3} schedules.*$/m)[1].trim();
    for (const f of ['schema.sql', 'full-reset.sql']) expect(script(f).replace(/\r/g, '')).toContain(block);
  });
});
