/**
 * An in-memory stand-in for the server's Supabase client: just the query
 * methods the API uses, with ids, defaults and unique constraints.
 */

import { randomUUID } from 'crypto';

type Row = Record<string, any>;

export const db: Record<string, Row[]> = {};
/** access token -> user id */
export const tokens: Record<string, string> = {};
/** Tables whose next writes fail, to test retries. */
export const broken = new Set<string>();

const UNIQUE: Record<string, string[][]> = {
  medication_logs: [['medication_id', 'date', 'time']],
  notifications: [['user_id', 'dedupe_key']],
  push_devices: [['address']],
  care_members: [['care_relationship_id', 'user_id']],
  calls: [['kind', 'about', 'user_id']],
};
const DEFAULTS: Record<string, Row> = { messages: { is_read: false } };

export function resetDb(rows: Record<string, Row[]> = {}) {
  for (const k of Object.keys(db)) delete db[k];
  for (const k of Object.keys(tokens)) delete tokens[k];
  broken.clear();
  Object.assign(db, structuredClone(rows));
}

const like = (value: unknown, pattern: string) =>
  new RegExp(`^${pattern.replace(/%/g, '.*')}$`, 'is').test(String(value ?? ''));

function clash(table: string, row: Row): Row | undefined {
  return (db[table] || []).find(
    (r) =>
      r.id === row.id ||
      (UNIQUE[table] || []).some((cols) => cols.every((c) => row[c] != null && r[c] === row[c])),
  );
}

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let action: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  let payload: any;
  let options: any = {};
  let order: { col: string; up: boolean }[] = [];
  let max = Infinity;
  let first = 0;

  const run = (): { data: any; error: any } => {
    db[table] ||= [];
    if (action !== 'select' && broken.has(table)) return { data: null, error: { message: 'down' } };
    if (action === 'insert' || action === 'upsert') {
      const out: Row[] = [];
      for (const p of Array.isArray(payload) ? payload : [payload]) {
        const row = { id: randomUUID(), created_at: new Date().toISOString(), ...DEFAULTS[table], ...p };
        const old = clash(table, row);
        if (!old) {
          db[table].push(row);
          out.push(row);
        } else if (action === 'insert') {
          return { data: null, error: { code: '23505', message: 'duplicate key' } };
        } else if (!options.ignoreDuplicates) {
          out.push(Object.assign(old, p));
        }
      }
      return { data: out, error: null };
    }
    const hit = db[table].filter((r) => filters.every((f) => f(r)));
    if (action === 'update') hit.forEach((r) => Object.assign(r, payload));
    if (action === 'delete') db[table] = db[table].filter((r) => !hit.includes(r));
    const sorted = [...hit].sort((a, b) => {
      for (const { col, up } of order) {
        if (a[col] !== b[col]) return (a[col] < b[col] ? -1 : 1) * (up ? 1 : -1);
      }
      return 0;
    });
    return { data: structuredClone(sorted.slice(first, first + max)), error: null };
  };
  const one = (strict: boolean) => async () => {
    const { data, error } = run();
    if (error) return { data: null, error };
    if (strict && data.length !== 1) return { data: null, error: { message: 'not one row' } };
    return { data: data[0] ?? null, error: null };
  };

  const b: any = {
    select: () => b,
    insert: (p: any) => ((action = 'insert'), (payload = p), b),
    upsert: (p: any, o: any = {}) => ((action = 'upsert'), (payload = p), (options = o), b),
    update: (p: any) => ((action = 'update'), (payload = p), b),
    delete: () => ((action = 'delete'), b),
    eq: (c: string, v: any) => (filters.push((r) => r[c] === v), b),
    neq: (c: string, v: any) => (filters.push((r) => r[c] !== v), b),
    is: (c: string, v: any) => (filters.push((r) => (r[c] ?? null) === v), b),
    in: (c: string, v: any[]) => (filters.push((r) => v.includes(r[c])), b),
    gt: (c: string, v: any) => (filters.push((r) => r[c] > v), b),
    gte: (c: string, v: any) => (filters.push((r) => r[c] >= v), b),
    not: (c: string, _op: string, v: string) => (filters.push((r) => r[c] != null && !like(r[c], v)), b),
    order: (col: string, o: any = {}) => (order.push({ col, up: o.ascending !== false }), b),
    limit: (n: number) => ((max = n), b),
    range: (from: number, to: number) => ((first = from), (max = to + 1 - from), b),
    single: one(true),
    maybeSingle: one(false),
    then: (ok: any, fail: any) => Promise.resolve().then(run).then(ok, fail),
  };
  return b;
}

/** Database functions, by name. */
export const functions: Record<string, (args: any) => unknown> = {};

/** Accounts deleted through the admin API. */
export const deleted: string[] = [];
/** What the database does by itself when an account goes. */
export const onDelete: { run: (id: string) => void } = { run: () => {} };

export const supabase = {
  from: query,
  rpc: async (name: string, args?: any) =>
    functions[name]
      ? { data: functions[name](args), error: null }
      : { data: null, error: { message: `no function ${name}` } },
  auth: {
    admin: {
      deleteUser: async (id: string) => {
        deleted.push(id);
        db.users = db.users.filter((u) => u.id !== id);
        onDelete.run(id);
        return { data: {}, error: null };
      },
    },
    getClaims: async (token: string) =>
      tokens[token]
        ? { data: { claims: { sub: tokens[token] } }, error: null }
        : { data: null, error: { message: 'invalid JWT' } },
  },
};
