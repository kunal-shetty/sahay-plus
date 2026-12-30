/**
 * @file schedule-input.ts
 * @description Checks the schedule and supply a caregiver sends, and turns them
 * into columns.  Server-only.
 */

import { addDays, dosesOn, plannedOn, supplyFor, timesOf, type Planned } from "./schedule";
import { HttpError } from "./server-auth";
import { toLocalDateString } from "./utils";

/** What the API accepts next to the plain text fields. */
export const SCHEDULE_FIELDS = ["times", "time", "time_of_day", "weekdays", "start_date", "end_date"] as const;
export const SUPPLY_FIELDS = ["stock", "per_dose", "refill_days_left"] as const;

const MAX_TIMES = 12;
const MAX_AMOUNT = 100_000;

function clockTime(value: unknown): string {
    const [, h, m] = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(value)) || [];
    if (!h || Number(h) > 23 || Number(m) > 59) throw new HttpError(400, "Times must look like 08:30");
    return `${h.padStart(2, "0")}:${m}`;
}

function day(value: unknown, name: string): string | null {
    if (value === null || value === "") return null;
    const s = String(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)) || addDays(s, 0) !== s) {
        throw new HttpError(400, `${name} must be a date`);
    }
    return s;
}

function amount(value: unknown, name: string, least: number): number {
    const n = typeof value === "string" && value.trim() ? Number(value) : value;
    if (typeof n !== "number" || !Number.isFinite(n) || n < least || n > MAX_AMOUNT) {
        throw new HttpError(400, `${name} is not a valid amount`);
    }
    return Math.round(n * 100) / 100;
}

/**
 * The columns to save for a schedule and supply.
 * @param old - The medicine as it is now, or null for a new one.
 */
export function scheduleColumns(body: any, old: Planned | null, now = new Date()): Record<string, unknown> {
    const out: Record<string, any> = {};
    const has = (key: string) => body[key] !== undefined;

    // An older app sends one time, or only a part of the day.
    if (has("times")) {
        if (!Array.isArray(body.times) || !body.times.length) throw new HttpError(400, "Choose at least one time");
        out.times = [...new Set((body.times as unknown[]).map(clockTime))].sort();
        if (out.times.length > MAX_TIMES) throw new HttpError(400, `A medicine can have ${MAX_TIMES} times a day`);
    } else if (body.time) {
        out.times = [clockTime(body.time)];
    } else if (!old || (has("time_of_day") && body.time_of_day !== old.time_of_day)) {
        if (!["morning", "afternoon", "evening"].includes(body.time_of_day)) {
            throw new HttpError(400, "Choose when it is taken");
        }
        out.times = timesOf({ time_of_day: body.time_of_day });
    }
    if (out.times) {
        const hour = Number(out.times[0].slice(0, 2));
        out.time = out.times[0];
        out.time_of_day = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
    }
    if (has("weekdays")) {
        const days = body.weekdays === null ? [] : body.weekdays;
        if (!Array.isArray(days) || days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
            throw new HttpError(400, "Weekdays must be 1 (Monday) to 7 (Sunday)");
        }
        const chosen = [...new Set<number>(days)].sort();
        out.weekdays = chosen.length === 7 ? [] : chosen;
    }
    if (has("start_date")) out.start_date = day(body.start_date, "The first day");
    if (has("end_date")) out.end_date = day(body.end_date, "The last day");

    const next: Planned = { ...old, ...out };
    if (next.start_date && next.end_date && next.end_date < next.start_date) {
        throw new HttpError(400, "The last day is before the first day");
    }
    // Remember when a time became part of today, so it isn't late from the start.
    if (old && (out.times || has("weekdays") || has("start_date") || has("end_date"))) {
        const today = toLocalDateString(now);
        const before = plannedOn(old, today) ? timesOf(old) : [];
        const stillWaiting = new Set(before.filter((t) => !dosesOn(old, today).includes(t)));
        const since: Record<string, string> = {};
        for (const t of timesOf(next)) {
            if (!before.includes(t)) since[t] = now.toISOString();
            else if (stillWaiting.has(t) && old.times_since?.[t]) since[t] = old.times_since[t];
        }
        out.times_since = since;
    }

    if (has("per_dose")) out.per_dose = amount(body.per_dose, "The amount in one dose", 0.01);
    if (has("stock")) out.stock = body.stock === null ? null : amount(body.stock, "The amount left", 0);
    else if (has("refill_days_left")) {
        // "Enough for 30 days", counted out in doses.
        const days = body.refill_days_left;
        if (days !== null && (!Number.isInteger(days) || days < 0 || days > 3650)) {
            throw new HttpError(400, "refill_days_left must be a whole number of days");
        }
        out.stock = days === null ? null : Math.min(MAX_AMOUNT, supplyFor({ ...next, ...out }, days, now.getTime()));
    }
    return out;
}
