import { describe, expect, it, vi } from 'vitest';
import { currentDoses, daysLeft, daysText, dosesOn, momentOf, nearestDose, plannedOn, slotOf, supplyFor, type Planned } from '@/lib/schedule';
import { scheduleColumns } from '@/lib/schedule-input';

vi.mock('@/lib/supabase', () => import('./helpers/fake-supabase'));

const med = (more: Planned = {}): Planned => ({ times: ['08:00:00', '20:00:00'], created_at: '2026-11-01T00:00:00Z', ...more });
const at = (date: string, time: string) => momentOf(date, time);
const THU = '2026-12-24', FRI = '2026-12-25';

describe('which doses are planned', () => {
  it('follows weekdays and dates', () => {
    const m = med({ weekdays: [1, 4], start_date: '2026-12-21', end_date: '2026-12-28' });
    const days = ['2026-12-17', '2026-12-21', THU, FRI, '2026-12-28', '2026-12-31'];
    expect(days.filter((d) => plannedOn(m, d))).toEqual(['2026-12-21', THU, '2026-12-28']);
    expect(dosesOn(m, THU)).toEqual(['08:00', '20:00']);
  });

  it('starts a medicine, or a time, that was added after its moment the next time', () => {
    expect(dosesOn(med({ created_at: '2026-12-24T04:00:00Z' }), THU)).toEqual(['20:00']); // 09:30
    const since = med({ times_since: { '08:00': '2026-12-24T04:00:00Z' } });
    expect([dosesOn(since, THU), dosesOn(since, FRI)]).toEqual([['20:00'], ['08:00', '20:00']]);
  });

  it('reads a medicine from before schedules', () => {
    expect(dosesOn({ time: '09:15:00', time_of_day: 'morning' }, THU)).toEqual(['09:15']);
    expect(dosesOn({ time: null, time_of_day: 'evening' }, THU)).toEqual(['19:00']);
  });

  it('keeps last night on the list while it is still open', () => {
    const night = med({ times: ['23:30'] });
    expect(currentDoses(night, [], at(FRI, '01:00')).map((d) => d.date)).toEqual([THU, FRI]);
    expect(currentDoses(night, [], at(FRI, '02:30')).map((d) => d.date)).toEqual([FRI]);
    expect(currentDoses(night, [{ date: THU, time: '23:30:00', taken: true }], at(FRI, '01:00')).map((d) => d.date)).toEqual([FRI]);
  });

  it('shows a recorded dose whose time was changed later', () => {
    expect(currentDoses(med(), [{ date: THU, time: '07:00:00', taken: true, taken_at: 'x' }], at(THU, '09:00')).map((d) => [d.time, d.taken]))
      .toEqual([['07:00', true], ['08:00', false], ['20:00', false]]);
  });

  it('finds the dose closest to a moment', () => {
    expect(nearestDose(med(), at(THU, '13:00'))).toEqual({ date: THU, time: '08:00' });
    expect(nearestDose(med({ times: ['23:30'] }), at(FRI, '00:20'))).toEqual({ date: THU, time: '23:30' });
    expect(nearestDose(med({ times: ['08:00'] }), at(FRI, '00:20'))).toEqual({ date: FRI, time: '08:00' });
  });

  it('knows the part of the day', () => {
    expect(['04:00', '12:00', '17:00', '21:00', '03:59'].map(slotOf)).toEqual(['morning', 'afternoon', 'evening', 'night', 'night']);
  });
});

describe('supply', () => {
  it('counts days from the schedule', () => {
    expect(daysLeft(med({ stock: 6 }), at(THU, '07:00'))).toBe(3);
    expect(daysLeft(med({ stock: 5 }), at(THU, '09:00'))).toBe(3); // tonight and two more days
    expect(daysLeft(med({ stock: 4 }), at(THU, '21:00'))).toBe(2);
    expect(daysLeft(med({ stock: '3', per_dose: '0.5' }), at(THU, '07:00'))).toBe(3);
    expect(daysLeft(med({ stock: 2, times: ['08:00'], weekdays: [1] }), at(THU, '09:00'))).toBe(17); // the third Monday is the 11th
    expect(daysLeft(med({ stock: 0 }), at(THU, '21:00'))).toBe(0);
  });

  it('has nothing to say when it is not counted, or lasts to the end', () => {
    expect(daysLeft(med({ stock: null }))).toBeNull();
    expect(daysLeft(med({ stock: 4, end_date: FRI }), at(THU, '07:00'))).toBeNull();
    expect(daysLeft(med({ stock: 3, end_date: FRI }), at(THU, '07:00'))).toBe(1);
  });

  it('turns days into an amount and back', () => {
    const m = med({ weekdays: [1, 3, 5], per_dose: 2 });
    const now = at(THU, '21:00');
    expect(supplyFor(m, 7, now)).toBe(12);
    expect(daysLeft(med({ stock: supplyFor(med(), 30, now) }), now)).toBe(30);
  });
});

describe('what a caregiver may save', () => {
  const now = new Date('2026-12-24T04:00:00Z'); // 09:30

  it('sorts times, drops doubles, and fills the old columns', () => {
    expect(scheduleColumns({ times: ['20:00', '8:00', '08:00'], weekdays: [7, 1] }, null, now))
      .toEqual({ times: ['08:00', '20:00'], time: '08:00', time_of_day: 'morning', weekdays: [1, 7] });
    expect(scheduleColumns({ time_of_day: 'evening' }, null, now)).toMatchObject({ times: ['19:00'] });
    expect(scheduleColumns({ time: '21:15', time_of_day: 'evening' }, null, now)).toMatchObject({ times: ['21:15'] });
    expect(scheduleColumns({ times: ['08:00'], weekdays: [1, 2, 3, 4, 5, 6, 7] }, null, now).weekdays).toEqual([]);
  });

  it('a new time that has passed today starts tomorrow, and the others stay due', () => {
    const old = med({ times: ['08:00'] });
    const next = { ...old, ...scheduleColumns({ times: ['07:00', '08:00', '20:00'] }, old, now) };
    expect(dosesOn(next, THU)).toEqual(['08:00', '20:00']);
    expect(dosesOn(next, FRI)).toEqual(['07:00', '08:00', '20:00']);
    // Saving something else the same day must not bring it back.
    const again = { ...next, ...scheduleColumns({ weekdays: [] }, next, new Date('2026-12-24T05:00:00Z')) };
    expect(dosesOn(again, THU)).toEqual(['08:00', '20:00']);
  });

  it('adding today to the weekdays does not make the morning late', () => {
    const old = med({ weekdays: [1] });
    expect(dosesOn({ ...old, ...scheduleColumns({ weekdays: [1, 4] }, old, now) }, THU)).toEqual(['20:00']);
  });

  it('leaves the schedule alone when only the supply changes', () => {
    expect(scheduleColumns({ stock: '12.5' }, med(), now)).toEqual({ stock: 12.5 });
    expect(scheduleColumns({ refill_days_left: 10 }, med(), now)).toEqual({ stock: 20 });
    expect(scheduleColumns({ stock: null }, med(), now)).toEqual({ stock: null });
  });

  it('refuses nonsense', () => {
    const bad: any[] = [{}, { times: [] }, { times: ['25:00'] }, { times: ['now'] }, { times: ['08:00'], weekdays: [0] },
      { times: ['08:00'], start_date: '2026-02-30' }, { times: ['08:00'], start_date: '2026-12-02', end_date: '2026-12-01' },
      { times: ['08:00'], stock: -1 }, { times: ['08:00'], stock: 'many' }, { times: ['08:00'], per_dose: 0 },
      { times: Array.from({ length: 13 }, (_, i) => `${i}:00`) }];
    for (const b of bad) expect(() => scheduleColumns(b, null, now), JSON.stringify(b)).toThrow();
  });

  it('says it in words', () => {
    expect(daysText({ weekdays: [] }, THU)).toBe('Every day');
    expect(daysText({ weekdays: [5, 1, 3], end_date: '2027-01-02' }, THU)).toBe('Mon, Wed and Fri until 2 Jan');
  });
});
