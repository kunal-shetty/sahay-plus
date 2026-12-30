/**
 * @file doses.ts
 * @description The doses of the medicines on screen.  A medicine can have
 * several a day, so pages count and mark doses, not medicines.
 */

import { dayDoses, daysLeft, daysText, nearestDose, slotOf, timesOf, type Dose, type Planned, type Slot } from "./schedule";
import { formatTime12h, type Medication, type TimeOfDay } from "./types";
import { toLocalDateString } from "./utils";

export const slotLabels: Record<Slot, string> = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
  night: "Night",
};

export interface DoseItem {
  med: Medication;
  dose: Dose;
  /** Different for every planned dose. */
  key: string;
}

export const isOpen = (d: Dose) => !d.taken && !d.skipped;

export const planOf = (med: Medication): Planned => med.plan ?? { time: med.time, time_of_day: med.timeOfDay };

/** What is planned for a medicine now: today, and last night's while still open. */
export const dosesOf = (med: Medication): Dose[] =>
  med.doses ?? dayDoses(planOf(med), toLocalDateString(), []).map((d) => ({ ...d, taken: med.taken }));

/** Every dose of the day, in order of time. */
export function allDoses(meds: Medication[]): DoseItem[] {
  return meds
    .flatMap((med) => dosesOf(med).map((dose) => ({ med, dose, key: `${med.id}:${dose.date}:${dose.time}` })))
    .sort((a, b) => `${a.dose.date}${a.dose.time}`.localeCompare(`${b.dose.date}${b.dose.time}`));
}

/** The dose "it" means when nobody says which: the closest to now, as on the server. */
export const doseNow = (med: Medication) => nearestDose(planOf(med), Date.now());

const done = (doses: Dose[]) => doses.length > 0 && !doses.some(isOpen);

/** The medicine after one of its doses is marked. */
export function withDose(med: Medication, which: { date: string; time: string }, taken: boolean, at?: string): Medication {
  const time = which.time.slice(0, 5);
  const doses = dosesOf(med).map((d) =>
    d.date === which.date && d.time === time ? { ...d, taken, skipped: !taken, taken_at: taken ? at || null : null } : d,
  );
  return { ...med, doses, taken: done(doses), lastTaken: taken ? at || med.lastTaken : med.lastTaken };
}

const planFromRow = (row: any): Planned => ({
  times: row.times,
  time: row.time,
  time_of_day: row.time_of_day,
  weekdays: row.weekdays || [],
  start_date: row.start_date ?? null,
  end_date: row.end_date ?? null,
  times_since: row.times_since || {},
  created_at: row.created_at,
  stock: row.stock ?? null,
  per_dose: Number(row.per_dose ?? 1),
});

/** The schedule and supply of a medicine as the API sends it. */
export function scheduleFromRow(row: any) {
  const plan = planFromRow(row);
  const doses: Dose[] = row.doses ?? dayDoses(plan, toLocalDateString(), []);
  return {
    timeOfDay: row.time_of_day as TimeOfDay,
    time: timesOf(plan)[0],
    plan,
    doses,
    taken: done(doses),
  };
}

/** The medicine after its row changed. What was recorded today stays. */
export function withRow(med: Medication, row: any): Medication {
  const plan = planFromRow(row);
  const today = toLocalDateString();
  const now = dosesOf(med);
  const doses = [
    ...now.filter((d) => d.date < today && isOpen(d)),
    ...dayDoses(plan, today, now.filter((d) => !isOpen(d))),
  ];
  return {
    ...med,
    timeOfDay: row.time_of_day as TimeOfDay,
    time: timesOf(plan)[0],
    plan,
    doses,
    taken: done(doses),
    refillDaysLeft: daysLeft(plan) ?? undefined,
  };
}

/** "8:00 AM and 8:00 PM", then the days unless it is every day. */
export function whenText(med: Medication): string {
  const plan = planOf(med);
  const days = daysText(plan);
  const times = timesOf(plan).map(formatTime12h).join(", ").replace(/, ([^,]+)$/, " and $1");
  return days === "Every day" ? times : `${times}, ${days}`;
}

/** The parts of the day a medicine is taken in. */
export const slotsOf = (med: Medication): Slot[] => [...new Set(timesOf(planOf(med)).map(slotOf))];
