import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allDoses, doseNow, isOpen, scheduleFromRow, whenText, withDose, withRow } from '@/lib/doses';
import { doseSaid } from '@/lib/voice-matcher';
import type { Medication } from '@/lib/types';

const row = {
  times: ['08:00', '20:00'],
  time_of_day: 'morning',
  weekdays: [],
  created_at: '2026-12-01T00:00:00Z',
  stock: 20,
  per_dose: 1,
};
const make = (r: any = row): Medication => ({ id: 'm1', name: 'Metformin', dosage: '500mg', lastUpdated: '', ...scheduleFromRow(r) });
const state = (m: Medication) => m.doses!.map((d) => [d.time, d.taken]);

describe('Doses on the website', () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-30T20:10:00+05:30') }));
  afterEach(() => void vi.useRealTimers());

  it('marks one dose and leaves the other open', () => {
    const med = withDose(make(), { date: '2026-12-30', time: '20:00:00' }, true, '2026-12-30T14:40:00Z');
    expect(state(med)).toEqual([['08:00', false], ['20:00', true]]);
    expect(med.taken).toBe(false);
    expect(withDose(med, { date: '2026-12-30', time: '08:00' }, true).taken).toBe(true);
  });

  it('takes the dose closest to now when nobody says which', () => {
    expect(doseNow(make())).toEqual({ date: '2026-12-30', time: '20:00' });
    expect(doseSaid(make(), 'I took my morning Metformin')?.time).toBe('08:00');
    expect(doseSaid(make(), 'I took Metformin')).toBeUndefined();
  });

  it('keeps what was recorded when the schedule changes', () => {
    const taken = withDose(make(), { date: '2026-12-30', time: '08:00' }, true);
    const med = withRow(taken, { ...row, times: ['08:00', '14:00', '20:00'], stock: 6 });
    expect(state(med)).toEqual([['08:00', true], ['14:00', false], ['20:00', false]]);
    expect(med.refillDaysLeft).toBe(2);
  });

  it('has nothing to take on a day off, and is not "all taken"', () => {
    const med = make({ ...row, weekdays: [1, 5] }); // 30 December 2026 is a Wednesday
    expect(allDoses([med]).filter((d) => isOpen(d.dose))).toEqual([]);
    expect(med.taken).toBe(false);
    expect(whenText(med)).toBe('8:00 AM and 8:00 PM, Mon and Fri');
  });
});
