/**
 * A real Postgres in memory, with the parts of Supabase our scripts lean on,
 * so the files in database/ can be run for real without a project.
 */

import { readFileSync } from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const SUPABASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema extensions; create schema auth; create schema cron; create schema net;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create table cron.job (jobname text primary key, schedule text, command text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as
    $$ insert into cron.job values (n, s, c) on conflict (jobname) do update set schedule = s, command = c returning 1::bigint $$;
  create table net.sent (url text, headers jsonb);
  create function net.http_post(url text, body jsonb, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
    returns bigint language sql as $$ insert into net.sent values (url, headers) returning 1::bigint $$;
`;

/** The text of a script in database/. */
export const script = (name: string) =>
  readFileSync(path.resolve(import.meta.dirname, '../../../../database', name), 'utf8')
    .replace(/^create extension if not exists pg_(cron|net).*$/gm, '')
    .replace('pgcrypto with schema extensions', 'pgcrypto');

/** Starting Postgres takes seconds, so it starts once per test file and every project is a copy. */
let empty: Promise<PGlite> | undefined;
async function start(): Promise<PGlite> {
  const pg = await PGlite.create({ extensions: { citext, pgcrypto } });
  // Supabase keeps pgcrypto in "extensions"; schema.sql alone would put it in public.
  await pg.exec(`${SUPABASE} create extension pgcrypto with schema extensions;`);
  return pg;
}

/** A new project after these scripts. */
export async function project(...scripts: string[]): Promise<PGlite> {
  const pg = (await (await (empty ||= start())).clone()) as PGlite;
  await pg.exec('set search_path = public, extensions');
  for (const s of scripts) await pg.exec(script(s));
  return pg;
}

/** The first value of the first row. */
export const one = async (pg: PGlite, sql: string): Promise<any> => Object.values((await pg.query(sql)).rows[0] as object)[0];
