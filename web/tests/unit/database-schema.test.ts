import { describe, expect, it, vi } from 'vitest';
import { one, project, script } from './helpers/postgres';

/** The full scripts and the demo data, run in a real Postgres. */

vi.setConfig({ testTimeout: 30_000 }); // the first test also starts Postgres

describe('schema.sql', () => {
  it('can be run again', async () => {
    const pg = await project('schema.sql', 'push.sql');
    await pg.exec(script('schema.sql'));
  });

  it('full-reset.sql makes the same tables', async () => {
    const a = await project('schema.sql'), b = await project('schema.sql', 'full-reset.sql');
    const columns = `select table_name, column_name, data_type, is_nullable from information_schema.columns
                     where table_schema = 'public' order by 1, 2`;
    expect((await b.query(columns)).rows).toEqual((await a.query(columns)).rows);
  });

  it('still takes the demo data', async () => {
    const pg = await project('schema.sql');
    await pg.exec(`
      alter table auth.users add encrypted_password text, add email_confirmed_at timestamptz;
      insert into auth.users (id, email) values ('4b3d2d00-e4fa-437b-8abd-16cde56cb5f7', 'h@x.com'),
        ('a145aa99-d6a4-4981-9582-f481d3226236', 'k@x.com'), ('73be6466-d69a-4184-bcd4-7160cd5d331e', 's@x.com');
    `);
    await pg.exec(script('seed-oct15-nov1.sql'));
    await pg.exec(script('seed-nov2.sql'));
    expect(Number(await one(pg, 'select count(*) from medication_logs where time is not null'))).toBeGreaterThan(80);
    expect(await one(pg, 'select encrypted_password from auth.users limit 1')).toBeNull(); // no password in the repo
  });
});
