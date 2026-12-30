import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, functions, resetDb } from './helpers/fake-supabase';
import { POST as minute } from '@/app/api/cron/minute/route';
import { GET as health } from '@/app/api/health/route';

vi.mock('@/lib/supabase', () => import('./helpers/fake-supabase'));

/** The server's own check for late doses, with no phone involved. */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const RECEIVER = id(1), PRIMARY = id(2), PENDING = id(3), CIRCLE = id(10), PILL = id(20);

const at = (indianTime: string) => vi.setSystemTime(new Date(`2026-12-24T${indianTime}:00+05:30`));
const run = async (key = 'right') => {
  const res = await minute(new Request('http://x/api/cron/minute', { method: 'POST', headers: { Authorization: `Bearer ${key}` } }) as any);
  return { status: res.status, ...(await res.json()) };
};
const told = () => (db.notifications || []).map((n) => [n.user_id, n.title]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  resetDb({
    users: [{ id: RECEIVER, name: 'Ramesh' }, { id: PRIMARY, name: 'Anita' }],
    care_relationships: [{ id: CIRCLE, caregiver_id: PRIMARY, care_receiver_id: RECEIVER }],
    care_members: [
      { id: id(30), care_relationship_id: CIRCLE, user_id: PRIMARY, status: 'active' },
      { id: id(31), care_relationship_id: CIRCLE, user_id: PENDING, status: 'pending' },
    ],
    medications: [{
      id: PILL, care_relationship_id: CIRCLE, name: 'Amlodipine', dosage: '5mg', time_of_day: 'morning', time: '08:00:00',
      is_active: true, created_at: '2026-11-01T00:00:00Z',
    }],
  });
  functions.cron_start = ({ key }) => key === 'right';
});
afterEach(() => {
  vi.useRealTimers();
  for (const name of Object.keys(functions)) delete functions[name];
});

describe('late doses, checked by the server', () => {
  it('tells caregivers at 15 minutes, and only once', async () => {
    at('08:14');
    expect(await run()).toEqual({ status: 200, late: 0 });
    expect(told()).toEqual([]);
    at('08:15');
    expect(await run()).toEqual({ status: 200, late: 1 });
    at('08:16');
    await run();
    expect(told()).toEqual([[PRIMARY, 'Amlodipine not taken yet']]);
    expect(db.notifications[0].body).toMatch(/^Ramesh has not confirmed Amlodipine \(5mg\), due 8:00/);
  });

  it('says nothing about a dose that is taken, skipped, removed, or hours old', async () => {
    at('08:20');
    for (const taken of [true, false]) {
      db.medication_logs = [{ id: id(90), medication_id: PILL, date: '2026-12-24', time: '08:00:00', taken }];
      expect((await run()).late).toBe(0);
    }
    db.medication_logs = [];
    db.medications[0].is_active = false;
    expect((await run()).late).toBe(0);
    db.medications[0].is_active = true;
    at('11:00');
    expect((await run()).late).toBe(0);
    expect(told()).toEqual([]);
  });

  it('refuses callers without the key', async () => {
    at('08:20');
    expect((await run('wrong')).status).toBe(401);
    expect((await run('')).status).toBe(401);
    expect(told()).toEqual([]);
  });
});

describe('health', () => {
  const read = async () => (await health()).json();
  it('says whether the late dose check is running', async () => {
    at('08:20');
    expect(await read()).toMatchObject({ ok: true, late_doses_checked: false }); // cron.sql has not been run
    functions.cron_last_run = () => null;
    expect((await read()).late_doses_checked).toBe(false);
    functions.cron_last_run = () => '2026-12-24T02:49:00Z';
    expect((await read()).late_doses_checked).toBe(true);
    functions.cron_last_run = () => '2026-12-24T02:40:00Z';
    expect((await read()).late_doses_checked).toBe(false);
  });
});
