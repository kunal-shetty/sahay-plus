/**
 * @file schedule.ts
 * @description When a medicine is planned, and how long its supply lasts.  Only
 * sums, used by the server and the website.  Doses.java does the same on the
 * phone, so its alarms work offline: change them together.
 *
 * A dose is one planned time on one day.  It is always named by both, also when
 * it is taken after midnight.
 */

import { toLocalDateString } from "./utils";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
/** How long after its time a dose is still asked for. */
export const WINDOW_MIN = 180;

/** The columns of a medicine that say when it is taken. */
export interface Planned {
    times?: string[] | null;
    time?: string | null;
    time_of_day?: string;
    weekdays?: number[] | null;
    start_date?: string | null;
    end_date?: string | null;
    times_since?: Record<string, string> | null;
    created_at?: string;
    stock?: number | string | null;
    per_dose?: number | string;
}

export type Slot = "morning" | "afternoon" | "evening" | "night";

const SLOT_TIME: Record<string, string> = { morning: "08:00", afternoon: "13:00", evening: "19:00" };

/** The planned times of a day as "HH:MM", earliest first. */
export function timesOf(med: Planned): string[] {
    const all = (med.times || []).filter((t) => /^\d{2}:\d{2}/.test(t)).map((t) => t.slice(0, 5));
    if (all.length) return [...new Set(all)].sort();
    return [/^\d{2}:\d{2}/.test(med.time || "") ? med.time!.slice(0, 5) : SLOT_TIME[med.time_of_day || ""] || "08:00"];
}

export function slotOf(time: string): Slot {
    const hour = Number(time.slice(0, 2));
    return hour >= 21 || hour < 4 ? "night" : hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
}

/** The moment of "HH:MM" on a day, in Indian time (which has no summer time). */
export const momentOf = (date: string, time: string) => Date.parse(`${date}T${time}:00+05:30`);

/** YYYY-MM-DD, some days later. */
export const addDays = (date: string, days: number) =>
    new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** 1 = Monday to 7 = Sunday. */
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

/** Is this one of its days? */
export function plannedOn(med: Planned, date: string): boolean {
    if (med.start_date && date < med.start_date) return false;
    if (med.end_date && date > med.end_date) return false;
    return !med.weekdays?.length || med.weekdays.includes(weekdayOf(date));
}

/**
 * The times planned on a day.  A medicine, or a time, that was added after its
 * moment that day starts the next time, so nothing is late from the start.
 */
export function dosesOn(med: Planned, date: string): string[] {
    if (!plannedOn(med, date)) return [];
    const added = Date.parse(med.created_at || "") || 0;
    return timesOf(med).filter((t) => {
        const since = Math.max(added, Date.parse(med.times_since?.[t] || "") || 0);
        return since <= momentOf(date, t) + MINUTE_MS;
    });
}

/** The planned dose a moment is closest to, for callers that don't say which one they mean. */
export function nearestDose(med: Planned, at: number): { date: string; time: string } {
    const today = toLocalDateString(at);
    const near = [-1, 0, 1]
        .map((d) => addDays(today, d))
        .flatMap((date) => (plannedOn(med, date) ? timesOf(med).map((time) => ({ date, time })) : []))
        // Yesterday's or tomorrow's only just before or after midnight.
        .filter((d) => d.date === today || Math.abs(momentOf(d.date, d.time) - at) <= WINDOW_MIN * MINUTE_MS)
        .sort((a, b) => Math.abs(momentOf(a.date, a.time) - at) - Math.abs(momentOf(b.date, b.time) - at));
    return near[0] || { date: today, time: timesOf(med)[0] };
}

export interface Dose {
    date: string;
    time: string;
    taken: boolean;
    skipped: boolean;
    taken_at: string | null;
}

interface Log {
    date: string;
    time: string;
    taken: boolean;
    taken_at?: string | null;
}

/** Every dose of a day: the planned ones, and any recorded for a time that has since changed. */
export function dayDoses(med: Planned, date: string, logs: Log[]): Dose[] {
    const done = new Map(logs.filter((l) => l.date === date).map((l) => [l.time.slice(0, 5), l]));
    return [...new Set([...dosesOn(med, date), ...done.keys()])].sort().map((time) => {
        const log = done.get(time);
        return {
            date,
            time,
            taken: log?.taken === true,
            skipped: log?.taken === false,
            taken_at: log?.taken ? log.taken_at || null : null,
        };
    });
}

/** What matters now: today's doses, after any of last night's that are still open. */
export function currentDoses(med: Planned, logs: Log[], now = Date.now()): Dose[] {
    const today = toLocalDateString(now);
    const lastNight = dayDoses(med, addDays(today, -1), logs).filter(
        (d) => !d.taken && !d.skipped && now < momentOf(d.date, d.time) + WINDOW_MIN * MINUTE_MS,
    );
    return [...lastNight, ...dayDoses(med, today, logs)];
}

/** Whole days the supply still covers, or null when it isn't counted or lasts to the end. */
export function daysLeft(med: Planned, now = Date.now()): number | null {
    if (med.stock === null || med.stock === undefined) return null;
    let doses = Math.floor(Number(med.stock) / (Number(med.per_dose) || 1) + 1e-9);
    const today = toLocalDateString(now);
    // Today counts while there is still a dose to come.
    const first = dosesOn(med, today).some((t) => momentOf(today, t) > now) ? 0 : 1;
    for (let i = first; i < 366; i++) {
        const date = addDays(today, i);
        if (med.end_date && date > med.end_date) return null;
        doses -= dosesOn(med, date).filter((t) => momentOf(date, t) > now).length;
        if (doses < 0) return i - first;
    }
    return 366;
}

/** How much this many days of doses need. */
export function supplyFor(med: Planned, days: number, now = Date.now()): number {
    let doses = 0;
    for (let i = 1; i <= days; i++) if (plannedOn(med, addDays(toLocalDateString(now), i))) doses += timesOf(med).length;
    return doses * (Number(med.per_dose) || 1);
}

/** "Every day", "Mon, Wed and Fri", with the dates when there are any. */
export function daysText(med: Pick<Planned, "weekdays" | "start_date" | "end_date">, today = toLocalDateString()): string {
    const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const days = [...(med.weekdays || [])].sort().map((d) => names[d - 1]);
    const day = (d: string) =>
        new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
    return [
        days.length ? days.join(", ").replace(/, (\w+)$/, " and $1") : "Every day",
        med.start_date && med.start_date > today ? `from ${day(med.start_date)}` : "",
        med.end_date ? `until ${day(med.end_date)}` : "",
    ]
        .filter(Boolean)
        .join(" ");
}
