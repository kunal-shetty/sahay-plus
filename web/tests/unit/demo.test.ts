import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { demoFetch, resetDemo } from '@/lib/demo';

const get = async (path: string) => (await demoFetch(`/api${path}`)).json();
const send = (method: string, path: string, body: object = {}) => demoFetch(`/api${path}`, { method, body: JSON.stringify(body) });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2027-01-05T09:30:00+05:30') });
  resetDemo();
});
afterEach(() => vi.useRealTimers());

it('has one late dose, one low supply and nothing from the future', async () => {
  const { medications } = await get('/medications');
  const open = medications.flatMap((m: any) => m.doses).filter((d: any) => !d.taken && d.time < '09:15');
  expect(open).toHaveLength(1);
  expect(medications.filter((m: any) => m.refill_days_left !== null && m.refill_days_left <= 3).map((m: any) => m.name)).toEqual(['Amlodipine']);
  const all = [...(await get('/medication-logs')).logs, ...(await get('/timeline')).events, ...(await get('/messages')).messages, ...(await get('/wellness')).entries];
  for (const row of all) expect(Date.parse(row.created_at)).toBeLessThanOrEqual(Date.now());
});

it('works at any hour of the day', async () => {
  for (const time of ['00:05', '07:59', '12:00', '23:58']) {
    vi.setSystemTime(new Date(`2027-01-05T${time}:00+05:30`));
    resetDemo();
    expect((await get('/medications')).medications).toHaveLength(5);
    for (const l of (await get('/medication-logs')).logs) expect(Date.parse(l.taken_at)).toBeLessThanOrEqual(Date.now());
  }
});

it('counts a dose, its supply and taking it back like the real one', async () => {
  const dose = { date: '2027-01-05', time: '09:00' };
  const amlodipine = async () => (await get('/medications')).medications.find((m: any) => m.name === 'Amlodipine');
  await send('POST', '/medications/demo-m2/take', dose);
  expect(await amlodipine()).toMatchObject({ stock: 2, doses: [{ taken: true }] });
  await send('POST', '/medications/demo-m2/take', dose); // twice is once
  expect((await amlodipine()).stock).toBe(2);
  await send('POST', '/medications/demo-m2/skip', dose);
  expect(await amlodipine()).toMatchObject({ stock: 3, doses: [{ taken: false, skipped: false }] });
});

it('has only numbers that cannot be dialled, and refuses what it does not have', async () => {
  for (const c of (await get('/emergency-contacts')).contacts) expect(c.phone).toMatch(/^00000 /);
  for (const [method, path] of [['POST', '/medications/scan'], ['DELETE', '/auth/me'], ['POST', '/voice/transcribe'], ['POST', '/push']]) {
    const res = await send(method, path);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('This part is not in the example.');
  }
});
