import { describe, expect, it, vi } from 'vitest';
import { project, script } from './helpers/postgres';

/** The scripts in database/, run in a real Postgres. */

vi.setConfig({ testTimeout: 30_000 }); // the first test also starts Postgres

const one = async (pg: any, sql: string) => Object.values((await pg.query(sql)).rows[0] as object)[0];

describe('cron.sql', () => {
  it('makes a key that only the server can use, and calls the site with it', async () => {
    const pg = await project('schema.sql', 'cron.sql');
    await pg.exec(String(await one(pg, "select command from cron.job where jobname = 'sahay-minute'")));
    const sent = (await pg.query('select * from net.sent')).rows[0] as any;
    expect(sent.url).toBe('https://sahay-plus.vercel.app/api/cron/minute');
    const key = sent.headers.Authorization.replace('Bearer ', '');
    expect(key).toMatch(/^[0-9a-f]{64}$/);

    await pg.exec('set role service_role');
    expect(await one(pg, 'select public.cron_last_run()')).toBeNull();
    expect(await one(pg, "select public.cron_start('wrong')")).toBe(false);
    expect(await one(pg, 'select public.cron_last_run()')).toBeNull();
    expect(await one(pg, `select public.cron_start('${key}')`)).toBe(true);
    expect(await one(pg, 'select public.cron_last_run()')).toBeInstanceOf(Date);

    for (const role of ['anon', 'authenticated']) {
      await pg.exec(`set role ${role}`);
      await expect(pg.query(`select public.cron_start('${key}')`)).rejects.toThrow(/permission denied/);
      await expect(pg.query('select key from private.cron')).rejects.toThrow(/permission denied/);
    }
  });

  it('can be run again', async () => {
    const pg = await project('schema.sql', 'cron.sql', 'cron.sql');
    expect(Number(await one(pg, 'select count(*) from cron.job'))).toBe(2);
  });
});

describe('schema.sql', () => {
  it('can be run again', async () => {
    const pg = await project('schema.sql', 'push.sql');
    await pg.exec(script('schema.sql'));
  });
});
