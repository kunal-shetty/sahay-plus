import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { db, resetDb, tokens } from './helpers/fake-supabase';
import { POST as scan } from '@/app/api/medications/scan/route';
import { daysFrom, draftsFrom, foodFrom, planFrom } from '@/lib/prescription';

vi.mock('@/lib/supabase', () => import('./helpers/fake-supabase'));

/** Reading a prescription: the fixed rules, and the route, which must save nothing. */

describe('how often', () => {
  it.each([
    ['1-0-1', ['08:00', '20:00'], 1], ['1 - 1 - 1', ['08:00', '14:00', '20:00'], 1], ['0-0-1', ['20:00'], 1],
    ['½-0-½', ['08:00', '20:00'], 0.5], ['1/2-0-1/2', ['08:00', '20:00'], 0.5], ['2–0–2', ['08:00', '20:00'], 2],
    ['1-1-1-1', ['08:00', '14:00', '18:00', '22:00'], 1], ['✓-x-✓', ['08:00', '20:00'], 1], ['1-0-1 x 5 days', ['08:00', '20:00'], 1],
    ['BD', ['08:00', '20:00'], 1], ['b.i.d.', ['08:00', '20:00'], 1], ['T.D.S.', ['08:00', '14:00', '20:00'], 1], ['1 tab TDS', ['08:00', '14:00', '20:00'], 1],
    ['QID', ['08:00', '14:00', '18:00', '22:00'], 1], ['HS', ['22:00'], 1], ['OD', ['08:00'], 1], ['once daily at night', ['20:00'], 1],
    ['every 8 hours', ['06:00', '14:00', '22:00'], 1], ['q12h', ['08:00', '20:00'], 1], ['morning and night', ['08:00', '20:00'], 1],
  ])('reads %s', (written, times, perDose) => {
    expect(planFrom(written)).toEqual({ times, everyDay: true, perDose });
  });

  it.each(['', 'SOS', '1-0-1 SOS', 'PRN', 'as needed', '1-0-2', '0-0-0', '1-0-1-1-1', '12-10-2026', '1-?-1', 'BD TDS', 'q5h', 'as directed', 'before dinner'])(
    'leaves the times empty for "%s", and says so', (written) => {
      expect(planFrom(written)).toMatchObject({ times: [], check: expect.any(String) });
    });

  it.each(['once a week', 'weekly', 'every Wednesday', 'Saturdays', 'alternate days', 'EOD', 'twice a week', 'once a month'])(
    'asks for the days when it is not every day: %s', (written) => {
      expect(planFrom(written)).toMatchObject({ times: [], everyDay: false, check: expect.any(String) });
    });
});

it('reads food and duration, or leaves them out', () => {
  expect(['AC', 'before food', 'empty stomach', 'P.C.', 'after meals', 'with milk', '', 'without food'].map(foodFrom))
    .toEqual(['before_meal', 'before_meal', 'before_meal', 'after_meal', 'after_meal', 'with_meal', undefined, undefined]);
  expect(['5 days', '5/7', 'x 10d', '2 weeks', '2/52', '1 month', '', 'to continue', '0 days', '900 days'].map(daysFrom))
    .toEqual([5, 5, 10, 14, 14, 30, null, null, null, null]);
});

it('points at what was hard to read', () => {
  const [d, ...more] = draftsFrom(
    { medicines: [{ name: 'Dolo', strength: '650 mg', dose: '1 tablet', frequency: '1-0-1', food: 'PC', duration: '5 days' }, { name: null, frequency: 'BD' }, 'nonsense'] },
    { medicines: [{ name: { confidence: 0.55 }, strength: { confidence: 0.99 } }] },
    '2026-12-30',
  );
  expect(more).toEqual([]);
  expect(d).toEqual({
    name: 'Dolo', dosage: '1 tablet, 650 mg', times: ['08:00', '20:00'], everyDay: true, perDose: 1, endDate: '2027-01-03',
    food: 'after_meal', written: 'Dolo · 650 mg · 1 tablet · 1-0-1 · PC · 5 days', check: ['Hard to read: name.'],
  });
  expect(draftsFrom(null, null, '2026-12-30')).toEqual([]);
});

describe('the route', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const [ANITA, VIKRAM, CIRCLE] = [2, 3, 10].map(id);
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
  let status: string;
  let sent: [string, any][];
  const send = (as: string, bytes: Uint8Array<ArrayBuffer> = JPEG) => {
    const form = new FormData();
    form.append('care_relationship_id', CIRCLE);
    form.append('photo', new File([bytes], 'secret-name.jpg', { type: 'image/jpeg' }));
    return scan(new NextRequest('http://localhost/api/medications/scan', { method: 'POST', headers: { Authorization: `Bearer ${as}` }, body: form }));
  };
  beforeEach(() => {
    vi.stubEnv('SARVAM_API_KEY', 'test');
    status = 'completed';
    sent = [];
    const person = (uid: string) => ({ id: uid, name: 'x', role: 'caregiver', consent_version: 1 });
    resetDb({
      users: [person(ANITA), person(VIKRAM)],
      care_relationships: [{ id: CIRCLE, caregiver_id: ANITA, care_receiver_id: id(1) }],
      care_members: [
        { id: 'a', care_relationship_id: CIRCLE, user_id: ANITA, member_role: 'primary', status: 'active' },
        { id: 'b', care_relationship_id: CIRCLE, user_id: VIKRAM, member_role: 'member', status: 'active' },
      ],
    });
    tokens[ANITA] = ANITA;
    tokens[VIKRAM] = VIKRAM;
    vi.stubGlobal('fetch', async (url: string, init: any) => {
      sent.push([url, init]);
      if (url.endsWith('/extract')) return Response.json({ job_id: 'job-1', status: 'pending' });
      if (url.endsWith('/status')) return Response.json({ status });
      return Response.json({ result: { medicines: [{ name: 'Dolo', strength: '650 mg', frequency: 'BD' }] }, annotations: {} });
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('answers with drafts and saves nothing', async () => {
    const before = JSON.stringify(db);
    const res = await send(ANITA);
    expect(res.status).toBe(200);
    expect((await res.json()).medicines).toMatchObject([{ name: 'Dolo', dosage: '650 mg', times: ['08:00', '20:00'] }]);
    const { medications = [], ...rest } = db;
    expect(medications).toEqual([]);
    expect(JSON.stringify(rest)).toBe(before);
    expect(sent[0][1].body.get('file').name).toBe('page.jpg');
  });

  it('is only for the main caregiver, and only for photos', async () => {
    expect((await send(VIKRAM)).status).toBe(403);
    expect((await send('nobody')).status).toBe(401);
    expect((await send(ANITA, new TextEncoder().encode('<svg>')))).toMatchObject({ status: 415 });
    expect(sent).toEqual([]);
  });

  it('says when the photo cannot be read', async () => {
    status = 'failed';
    expect((await send(ANITA)).status).toBe(422);
  });
});
