import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { db, functions, resetDb, tokens } from './helpers/fake-supabase';
import { PATCH as patchMe } from '@/app/api/auth/me/route';
import { callForDoses, callForSos, costOf, readPhone, settleCalls } from '@/lib/calls';
import { callText } from '@/lib/language';
import { checkLateDoses } from '@/lib/record';

vi.mock('@/lib/supabase', () => import('./helpers/fake-supabase'));

/** Backup calls. Nothing here reaches Sarvam: fetch is replaced. */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [RECEIVER, ANITA, VIKRAM, MEERA, CIRCLE, SOS, PILL] = [1, 2, 3, 4, 10, 50, 20].map(id);
const phone = (n: number) => `+91${String(n).repeat(10)}`;
const T0 = Date.parse('2026-12-24T03:00:00Z'); // 08:30 in India
const MIN = 60_000;

let calls: any[];
let answer: () => any;
let attempts: any[];
const rung = () => calls.map((c) => c.user_config.user_phone_number);
const notes = () => (db.notifications || []).map((n) => [n.user_id, n.title]);

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  vi.stubEnv('SARVAM_AGENT_KEY', 'test');
  vi.stubEnv('SARVAM_CALL_AGENT', JSON.stringify({ org: 'o', workspace: 'w', app: 'a', version: 1, connection: 'c', phone: 'line' }));
  calls = [];
  attempts = [];
  answer = () => Response.json({ attempt_id: `at-${calls.length}` });
  vi.stubGlobal('fetch', async (url: string, init: any) => {
    if (url.includes('/attempts')) return Response.json({ items: attempts });
    calls.push({ url, ...JSON.parse(init.body) });
    return answer();
  });
  const person = (uid: string, name: string, n: number, more = {}) => ({ id: uid, name, phone: phone(n), language: 'en', consent_version: 1, role: 'caregiver', ...more });
  resetDb({
    users: [person(RECEIVER, 'Ramesh', 6, { language: 'hi', role: 'care_receiver' }), person(ANITA, 'Anita', 7), person(VIKRAM, 'Vikram', 8, { language: 'mr' }), person(MEERA, 'Meera', 9, { phone: null })],
    care_relationships: [{ id: CIRCLE, caregiver_id: ANITA, care_receiver_id: RECEIVER }],
    care_members: [[MEERA, 'active'], [VIKRAM, 'active'], [ANITA, 'active']].map(([user_id, status], i) => ({ id: id(30 + i), care_relationship_id: CIRCLE, user_id, status, created_at: `2026-01-0${i + 1}` })),
    timeline_events: [{ id: SOS, care_relationship_id: CIRCLE, type: 'help_requested', note: 'Ramesh requested help', actor_id: RECEIVER, created_at: new Date(T0).toISOString() }],
    medications: [{ id: PILL, care_relationship_id: CIRCLE, name: 'Amlodipine', dosage: '5mg', time: '08:00:00', times: ['08:00:00'], is_active: true, created_at: '2026-11-01T00:00:00Z' }],
    calls: [],
  });
  functions.book_call = (a) => {
    if (db.calls.some((c) => c.kind === a.call_kind && c.about === a.call_about && c.user_id === a.person)) return 'done';
    const spent = db.calls.reduce((n, c) => n + c.cost, 0);
    if (spent + a.max_cost > a.month_limit - (a.call_kind === 'sos' ? 0 : a.kept_for_sos)) return 'limit';
    const row = { id: id(900 + db.calls.length), care_relationship_id: a.circle, user_id: a.person, kind: a.call_kind, about: a.call_about, status: 'calling', cost: a.max_cost, created_at: new Date().toISOString() };
    db.calls.push(row);
    return row.id;
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  delete functions.book_call;
});

/** Lets time pass while the server waits. */
async function sos(fromMin: number) {
  vi.setSystemTime(T0 + fromMin * MIN);
  const done = callForSos(Date.now() + 58_000);
  await vi.advanceTimersByTimeAsync(58_000);
  await done;
}

describe('an SOS nobody answers', () => {
  it('rings the main caregiver after exactly a minute, then the others, one a minute, once each', async () => {
    await sos(0);
    expect(calls).toEqual([]);
    await sos(0.7); // the check at 42 s waits until 60 s
    expect(rung()).toEqual([phone(7)]);
    expect(Date.parse(db.calls[0].created_at) - T0).toBe(MIN);
    await sos(1.7);
    expect(rung()).toEqual([phone(7), phone(8)]);
    await sos(10);
    expect(calls).toHaveLength(2); // Meera gave no number
    expect(calls[0].app_config.agent_variables.message).toContain('Please call Ramesh now');
    expect(calls[1].app_config.app_overrides).toEqual({ initial_bot_message: callText('mr', { kind: 'sos', name: 'Ramesh' }), initial_language_name: 'Marathi' });
  });

  it('rings nobody once someone reacts, even while it is waiting', async () => {
    vi.setSystemTime(T0 + 30_000);
    const done = callForSos(Date.now() + 58_000);
    await vi.advanceTimersByTimeAsync(20_000);
    db.timeline_events[0].note += ' (resolved)';
    await vi.advanceTimersByTimeAsync(38_000);
    await done;
    expect(calls).toEqual([]);
  });

  it('goes to the next person at once when a call cannot be placed, and tries the first again later', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    answer = () => (calls.length === 1 ? new Response('', { status: 500 }) : Response.json({ attempt_id: 'x' }));
    await sos(1);
    expect(rung()).toEqual([phone(7), phone(8)]);
    await sos(2);
    expect(rung()).toEqual([phone(7), phone(8), phone(7)]);
  });

  it('does not ring twice when Sarvam never answered', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    answer = () => { throw new DOMException('slow', 'TimeoutError'); };
    await sos(1);
    await sos(3);
    await sos(5);
    expect(rung()).toEqual([phone(7), phone(8)]);
  });

  it('leaves old ones alone, and does nothing when calls are off', async () => {
    await sos(7 * 60);
    vi.stubEnv('CALL_MONTHLY_LIMIT', '0');
    await sos(1);
    vi.unstubAllEnvs();
    await sos(1);
    expect(calls).toEqual([]);
  });

  it('says so, once, when the money is used up', async () => {
    db.calls = [{ id: 'old', kind: 'dose', about: 'x', user_id: 'x', cost: 495, status: 'answered', created_at: new Date(T0 - 60 * MIN).toISOString() }];
    await sos(1);
    await sos(2);
    expect(calls).toEqual([]);
    expect(notes()).toEqual([[MEERA, 'Backup calls are paused'], [VIKRAM, 'Backup calls are paused'], [ANITA, 'Backup calls are paused']]);
  });
});

describe('a dose that stays open', () => {
  const doses = async (min: number) => {
    vi.setSystemTime(T0 + min * MIN);
    await callForDoses(await checkLateDoses(new Date()));
  };

  it('rings the receiver at 30 minutes, once for all medicines of that time, without naming them', async () => {
    db.medications.push({ ...db.medications[0], id: id(21), name: 'Metformin' });
    await doses(-1);
    expect(calls).toEqual([]);
    await doses(0);
    await doses(1);
    expect(rung()).toEqual([phone(6)]);
    const said = calls[0].app_config.agent_variables.message;
    expect(said).toBe(callText('hi', { kind: 'dose', name: 'Ramesh', time: '08:00' }));
    expect(said).not.toMatch(/Amlodipine|Metformin/);
  });

  it('stays quiet when it is marked, or when they gave no number', async () => {
    db.medication_logs = [{ id: 'l', medication_id: PILL, date: '2026-12-24', time: '08:00:00', taken: true }];
    await doses(1);
    db.medication_logs = [];
    db.users[0].phone = null;
    await doses(2);
    expect(calls).toEqual([]);
  });

  it('stops before the part kept for SOS', async () => {
    db.calls = [{ id: 'old', kind: 'dose', about: 'x', user_id: 'x', cost: 290, status: 'answered', created_at: new Date(T0 - 60 * MIN).toISOString() }];
    await doses(1);
    expect(calls).toEqual([]);
    expect(notes()).toContainEqual([ANITA, 'Backup calls are paused']);
    await sos(2);
    expect(rung()).toEqual([phone(7)]);
  });
});

describe('what calls cost', () => {
  it('counts started minutes and half minutes, with tax', () => {
    expect([0, 20, 45, 61, 120].map(costOf)).toEqual([0, 4.37, 4.61, 8.97, 9.21]);
  });

  it('is put right when the call has ended', async () => {
    const row = (n: number, minutes: number) => ({ id: `c${n}`, attempt_id: `at-${n}`, kind: 'sos', about: String(n), status: 'calling', cost: 13.81, created_at: new Date(T0 - minutes * MIN).toISOString() });
    db.calls = [row(1, 3), row(2, 3), row(3, 3), row(4, 30), row(5, 0)];
    attempts = [
      { attempt_id: 'at-1', connectivity_status: 'connected', duration_in_seconds: 45, end_datetime: 'x' },
      { attempt_id: 'at-2', connectivity_status: 'no_answer' },
      { attempt_id: 'at-3', connectivity_status: 'connected' }, // still talking
      { attempt_id: 'at-5', connectivity_status: 'connected', duration_in_seconds: 45, end_datetime: 'x' },
    ];
    await settleCalls();
    expect(db.calls.map((c) => [c.status, c.cost])).toEqual([['answered', 4.61], ['missed', 0], ['calling', 13.81], ['failed', 13.81], ['calling', 13.81]]);
  });
});

it('saves only a real Indian mobile number, and an empty one stops calls', async () => {
  tokens[ANITA] = ANITA;
  const save = (value: unknown, again: unknown = value) => patchMe(new NextRequest('http://localhost/api/auth/me', { method: 'PATCH', headers: { Authorization: `Bearer ${ANITA}` }, body: JSON.stringify({ phone: value, phone_again: again }) }));
  expect((await save('088888 88888')).status).toBe(200);
  expect(db.users[1].phone).toBe(phone(8));
  // A wrong digit would ring a stranger, so it comes twice
  for (const again of ['8888888889', '', null]) expect((await save('8888888888', again)).status).toBe(400);
  expect((await save('8888888887', '+91 88888 88888')).status).toBe(400);
  expect(db.users[1].phone).toBe(phone(8));
  for (const bad of ['12345', '+14155550100', 5, '08888888888; drop']) expect((await save(bad)).status).toBe(400);
  expect((await save('')).status).toBe(200);
  expect(db.users[1].phone).toBeNull();
  expect(() => readPhone('112')).toThrow();
});

it('never says that help is coming', () => {
  for (const lang of ['en', 'hi', 'mr'] as const) expect(callText(lang, { kind: 'sos', name: 'R' })).not.toMatch(/on the way|coming|आ रह|येत आह/i);
});
