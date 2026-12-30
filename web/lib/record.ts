/**
 * @file record.ts
 * @description Everything that happens during a day of care: doses, check-ins,
 * messages, SOS and safety checks.  Each function saves the change, writes the
 * timeline and tells the right people.  Server-only.
 *
 * The web app's routes and the Android app's /api/sync both end up here, so the
 * two always behave the same.  Phones send things again when they don't hear
 * back, so every function is safe to repeat: rows use the id the phone made up,
 * and a dose that is already in the asked-for state changes nothing.
 */

import { randomUUID } from "crypto";
import { supabase } from "./supabase";
import { addDays, dayDoses, daysLeft, dosesOn, momentOf, nearestDose, WINDOW_MIN } from "./schedule";
import { APP_TIME_ZONE, toLocalDateString } from "./utils";
import type { OpenDose } from "./calls";
import { checkAnswered, langOf, sosAnswered } from "./language";
import { languages, notify, others, refreshPhones } from "./push";
import { sarvamReady } from "./sarvam";
import { translateMessage } from "./translate-message";
import {
    actorTypeOf,
    circleCaregiverIds,
    type CircleContext,
    HttpError,
    isUuid,
    logIfError,
} from "./server-auth";

const DAY_MS = 86_400_000;
const ALREADY_SAVED = "23505";
/** How late a dose is before the family is told. */
export const MISSED_AFTER_MIN = 15;
/** Rows read at a time. Supabase never returns more than 1000. */
const PAGE = 500;
const LOW_SUPPLY_DAYS = 3;

// ---- Small helpers ----

/** When it happened on the phone; now if missing, in the future or too old. */
export function happenedAt(at: unknown, now = Date.now()): Date {
    const t = typeof at === "string" ? Date.parse(at) : NaN;
    return Number.isFinite(t) && t <= now && t > now - 7 * DAY_MS ? new Date(t) : new Date(now);
}

function rowId(id: unknown): string {
    if (id === undefined || id === null) return randomUUID();
    if (!isUuid(id)) throw new HttpError(400, "Invalid id");
    return id;
}

const clock = (moment: Date) =>
    new Intl.DateTimeFormat("en-IN", { timeZone: APP_TIME_ZONE, hour: "numeric", minute: "2-digit" }).format(moment);

async function addEvent(
    who: CircleContext,
    type: string,
    note: string | null,
    at: Date,
    more: Record<string, unknown> = {},
) {
    return supabase.from("timeline_events").insert({
        care_relationship_id: who.relationship.id,
        type,
        note,
        actor_id: who.user.id,
        actor_type: actorTypeOf(who.user),
        created_at: at.toISOString(),
        ...more,
    });
}

async function medicineIn(who: CircleContext, medicationId: unknown): Promise<any> {
    if (!isUuid(medicationId)) throw new HttpError(404, "Not found");
    const { data, error } = await supabase
        .from("medications")
        .select("*")
        .eq("id", medicationId)
        .maybeSingle();
    if (error) throw error;
    if (!data || data.care_relationship_id !== who.relationship.id) throw new HttpError(404, "Not found");
    return data;
}

async function receiverName(who: CircleContext): Promise<string> {
    if (who.access === "receiver") return who.user.name;
    const { data } = await supabase
        .from("users")
        .select("name")
        .eq("id", who.relationship.care_receiver_id)
        .maybeSingle();
    return data?.name || "Your care receiver";
}

// ---- Doses ----

/** The dose someone means: the one they name, or else the planned one closest to that moment. */
function whichDose(med: any, named: { date?: unknown; time?: unknown }, at: Date): { date: string; time: string } {
    if (named.date === undefined && named.time === undefined) return nearestDose(med, at.getTime());
    const date = String(named.date), time = String(named.time);
    const due = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? momentOf(date, time) : NaN;
    // A dose is confirmed around its day. The time may be gone from the schedule: it was still taken.
    if (!(Math.abs(due - at.getTime()) < 8 * DAY_MS)) throw new HttpError(400, "That dose doesn't exist");
    return { date, time };
}

/** Days of supply left, read again because the database has just counted the dose. */
async function suppliedDays(medicationId: string): Promise<number | null> {
    const { data, error } = await supabase.from("medications").select("*").eq("id", medicationId).maybeSingle();
    logIfError("supply", { error });
    return data ? daysLeft(data) : null;
}

/**
 * Marks a dose taken, or not taken.  Not taken means one of two things: taking
 * back "taken" clears the day's record, so the dose counts as due again;
 * otherwise it is a skip on purpose, and nobody is told it was missed.
 */
export async function recordDose(
    who: CircleContext,
    medicationId: unknown,
    taken: boolean,
    opts: { at?: unknown; date?: unknown; time?: unknown; note?: string | null; undo?: boolean } = {},
) {
    const med = await medicineIn(who, medicationId);
    const at = happenedAt(opts.at);
    const { date, time } = whichDose(med, opts, at);

    const { data: before, error: readError } = await supabase
        .from("medication_logs")
        .select("*")
        .eq("medication_id", med.id)
        .eq("date", date)
        .eq("time", time)
        .maybeSingle();
    if (readError) throw readError;
    if (before && before.taken === taken) return before;
    // Taking back a dose that isn't marked: this was already done.
    if (opts.undo && !before?.taken) return before;
    // Sent late from a phone that was offline: someone confirmed the dose after this.
    if (before?.taken && !taken && Date.parse(before.taken_at) > at.getTime()) return before;

    let log: any = null;
    if (before?.taken) {
        const { error } = await supabase.from("medication_logs").delete().eq("id", before.id);
        if (error) throw error;
    } else {
        const { data, error } = await supabase
            .from("medication_logs")
            .upsert(
                {
                    medication_id: med.id,
                    date,
                    time,
                    taken,
                    taken_at: taken ? at.toISOString() : null,
                    marked_by: who.user.id,
                },
                { onConflict: "medication_id,date,time" },
            )
            .select()
            .single();
        if (error) throw error;
        log = data;
    }

    logIfError(
        "dose timeline event",
        await addEvent(who, taken ? "medication_taken" : "medication_skipped", taken ? null : opts.note || null, at, {
            medication_id: med.id,
        }),
    );

    if (toLocalDateString(at) === toLocalDateString()) {
        const name = await receiverName(who);
        const self = who.access === "receiver";
        const caregivers = await circleCaregiverIds(who.relationship.id, who.user.id);
        if (taken) {
            await notify(caregivers, {
                type: "medication_taken",
                title: `${med.name} taken`,
                body: self
                    ? `${name} took ${med.name} at ${clock(at)}.`
                    : `${who.user.name} marked ${name}'s ${med.name} as taken.`,
            });
            const left = await suppliedDays(med.id);
            if (left !== null && left <= LOW_SUPPLY_DAYS) {
                await notify(await circleCaregiverIds(who.relationship.id), {
                    type: "refill_warning",
                    title: "Refill needed soon",
                    body: left === 0
                        ? `${name} has no ${med.name} left for the next day.`
                        : `${med.name} has ${left} ${left === 1 ? "day" : "days"} of supply left for ${name}.`,
                    once: `refill:${med.id}:${toLocalDateString(at)}`,
                });
            }
        } else if (before?.taken) {
            // They were told it was taken, so they have to hear that it wasn't.
            await notify(caregivers, {
                type: "medication_taken",
                title: `${med.name} not taken`,
                body: `${who.user.name} corrected this: ${name} has not taken ${med.name} yet.`,
            });
        }
        await refreshPhones(who.relationship, who.user.id);
    }
    return log;
}

interface LateDose {
    date: string;
    time: string;
}
const doseKey = (medicationId: string, d: LateDose) => `${medicationId}:${d.date}:${d.time.slice(0, 5)}`;

/** The doses that are late enough to tell someone, last night's included, whether they are taken or not. */
function lateDoses(med: any, now: Date): LateDose[] {
    if (med.is_active === false) return [];
    const today = toLocalDateString(now);
    return [addDays(today, -1), today]
        .flatMap((date) => dosesOn(med, date).map((time) => ({ date, time })))
        .filter((d) => {
            const minutes = (now.getTime() - momentOf(d.date, d.time)) / 60_000;
            return minutes >= MISSED_AFTER_MIN && minutes < WINDOW_MIN;
        });
}

/** Tells every caregiver about a late dose, once however often this is called. */
async function tellMissed(med: any, name: string, dose: LateDose) {
    await notify(await circleCaregiverIds(med.care_relationship_id), {
        type: "medication_reminder",
        title: `${med.name} not taken yet`,
        body: `${name} has not confirmed ${med.name}${med.dosage ? ` (${med.dosage})` : ""}, due ${clock(new Date(momentOf(dose.date, dose.time)))}.`,
        once: `missed:${doseKey(med.id, dose)}`,
    });
}

/** Which of these doses have a record: taken, or skipped on purpose. */
async function recorded(medicationIds: string[], since: string): Promise<Set<string>> {
    const { data, error } = await supabase
        .from("medication_logs")
        .select("medication_id, date, time")
        .gte("date", since)
        .in("medication_id", medicationIds);
    if (error) throw error;
    return new Set((data || []).map((l: any) => doseKey(l.medication_id, l)));
}

/**
 * A phone noticed a dose that is late.  The server checks that it really is,
 * and tells every caregiver once however many phones report it.
 */
export async function reportMissed(who: CircleContext, medicationId: unknown, now = new Date()) {
    const med = await medicineIn(who, medicationId);
    const late = lateDoses(med, now);
    if (!late.length) return;
    const done = await recorded([med.id], late[0].date);
    for (const dose of late) {
        if (!done.has(doseKey(med.id, dose))) await tellMissed(med, await receiverName(who), dose);
    }
}

/**
 * The server's own look at every circle, once a minute, so a late dose is
 * noticed even when every phone is off.
 * @returns the doses that are late and still open.
 */
export async function checkLateDoses(now = new Date()): Promise<OpenDose[]> {
    const late: { med: any; dose: LateDose }[] = [];
    for (let after = "00000000-0000-0000-0000-000000000000"; ; ) {
        const { data, error } = await supabase
            .from("medications")
            .select("*")
            .eq("is_active", true)
            .gt("id", after)
            .order("id")
            .limit(PAGE);
        if (error) throw error;
        for (const med of data || []) late.push(...lateDoses(med, now).map((dose) => ({ med, dose })));
        if (!data || data.length < PAGE) break;
        after = data[data.length - 1].id;
    }

    const open: OpenDose[] = [];
    for (let i = 0; i < late.length; i += 100) {
        const some = late.slice(i, i + 100);
        const [done, circles] = await Promise.all([
            recorded([...new Set(some.map((l) => l.med.id))], addDays(toLocalDateString(now), -1)),
            supabase
                .from("care_relationships")
                .select("id, care_receiver_id")
                .in("id", [...new Set(some.map((l) => l.med.care_relationship_id))]),
        ]);
        if (circles.error) throw circles.error;
        const people = await supabase
            .from("users")
            .select("id, name")
            .in("id", (circles.data || []).map((c) => c.care_receiver_id));
        if (people.error) throw people.error;

        const nameOf = new Map((people.data || []).map((p) => [p.id, p.name]));
        const receiverOf = new Map((circles.data || []).map((c) => [c.id, c.care_receiver_id]));
        for (const { med, dose } of some) {
            if (done.has(doseKey(med.id, dose))) continue;
            const receiver = receiverOf.get(med.care_relationship_id);
            open.push({ circle: med.care_relationship_id, receiver, ...dose });
            await tellMissed(med, nameOf.get(receiver) || "Your care receiver", dose);
        }
    }
    return open;
}

/** Closes today for a circle. The server counts the doses; closing again counts them again. */
export async function closeDay(who: CircleContext, now = new Date()) {
    const date = toLocalDateString(now);
    const { data: meds, error } = await supabase
        .from("medications")
        .select("*")
        .eq("care_relationship_id", who.relationship.id);
    if (error) throw error;
    const active = (meds || []).filter((m) => m.is_active !== false);
    const { data: logs, error: logsError } = active.length
        ? await supabase
              .from("medication_logs")
              .select("medication_id, date, time, taken, taken_at")
              .eq("date", date)
              .in("medication_id", active.map((m) => m.id))
        : { data: [], error: null };
    if (logsError) throw logsError;
    const doses = active.flatMap((m) => dayDoses(m, date, (logs || []).filter((l) => l.medication_id === m.id)));
    const taken = doses.filter((d) => d.taken).length;

    const { data, error: failed } = await supabase
        .from("day_closures")
        .upsert(
            {
                care_relationship_id: who.relationship.id,
                date,
                closed_at: now.toISOString(),
                all_taken: taken === doses.length,
                total_meds: doses.length,
                taken_count: taken,
                closed_by: who.user.id,
            },
            { onConflict: "care_relationship_id,date" },
        )
        .select()
        .single();
    if (failed) throw failed;
    logIfError(
        "day closed timeline event",
        await addEvent(who, "day_closed", `Day closed with ${taken}/${doses.length} taken`, now),
    );
    return data;
}

// ---- Check-ins and messages ----

const LEVELS: Record<string, string> = { great: "great", okay: "okay", not_great: "not so good" };

export async function recordWellness(
    who: CircleContext,
    body: { id?: unknown; level?: unknown; note?: unknown; at?: unknown },
) {
    const level = body.level === "notGreat" ? "not_great" : String(body.level || "");
    if (!(level in LEVELS)) {
        throw new HttpError(400, `Invalid level. Must be one of: ${Object.keys(LEVELS).join(", ")}`);
    }
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 1000) : "";
    const at = happenedAt(body.at);
    const { data, error } = await supabase
        .from("wellness_entries")
        .insert({
            id: rowId(body.id),
            care_relationship_id: who.relationship.id,
            user_id: who.user.id,
            date: toLocalDateString(at),
            level,
            note: note || null,
            created_at: at.toISOString(),
        })
        .select()
        .single();
    if (error?.code === ALREADY_SAVED) return null;
    if (error) throw error;

    logIfError(
        "wellness timeline event",
        await addEvent(who, "wellness_logged", `Feeling ${LEVELS[level]}${note ? `: ${note}` : ""}`, at),
    );
    if (who.access === "receiver") {
        await notify(await circleCaregiverIds(who.relationship.id), {
            type: "wellness_reminder",
            title: level === "not_great" ? `${who.user.name} is not feeling good` : `${who.user.name} checked in`,
            body: `Feeling ${LEVELS[level]} today.${note ? ` "${note}"` : ""}`,
        });
    }
    return data;
}

/** A message in the languages the others read, when anyone chose a different one. */
async function translateFor(who: CircleContext, readers: string[], text: string) {
    if (!sarvamReady()) return {};
    const chosen = [...new Set((await languages(readers)).values())];
    if (chosen.every((lang) => lang === langOf(who.user.language))) return {};
    const { data } = await supabase.from("medications").select("name").eq("care_relationship_id", who.relationship.id);
    return translateMessage(text, chosen, (data || []).map((m) => m.name));
}

export async function sendMessage(
    who: CircleContext,
    body: { id?: unknown; text?: unknown; at?: unknown },
) {
    if (typeof body.text !== "string" || !body.text.trim()) {
        throw new HttpError(400, "Message text is required");
    }
    const text = body.text.trim().slice(0, 2000);
    const { data, error } = await supabase
        .from("messages")
        .insert({
            id: rowId(body.id),
            care_relationship_id: who.relationship.id,
            from_user_id: who.user.id,
            text,
            created_at: happenedAt(body.at).toISOString(),
        })
        .select()
        .single();
    if (error?.code === ALREADY_SAVED) return null;
    if (error) throw error;

    const readers = await others(who.relationship, who.user.id);
    const translations = await translateFor(who, readers, text);
    if (Object.keys(translations).length) {
        logIfError("translation", await supabase.from("messages").update({ translations }).eq("id", data.id));
    }
    const note = (s: string) => ({ title: who.user.name, body: s.length > 200 ? `${s.slice(0, 199)}…` : s });
    await notify(readers, {
        type: "message",
        ...note(text),
        in: Object.fromEntries(Object.entries(translations).map(([lang, s]) => [lang, note(s)])),
    });
    return data;
}

/** Marks every message this person received in the circle as read. */
export async function markRead(who: CircleContext) {
    const { error } = await supabase
        .from("messages")
        .update({ is_read: true })
        .eq("care_relationship_id", who.relationship.id)
        .eq("is_read", false)
        .neq("from_user_id", who.user.id);
    if (error) throw error;
}

// ---- SOS ----

export async function raiseSos(who: CircleContext, body: { id?: unknown; at?: unknown }) {
    const at = happenedAt(body.at);
    const name = await receiverName(who);
    const { error } = await addEvent(who, "help_requested", `${name} requested help`, at, {
        id: rowId(body.id),
    });
    // A repeat may mean the first try saved the event and died before telling
    // anyone, so an SOS is announced again rather than possibly never.
    if (error && error.code !== ALREADY_SAVED) throw error;
    const late = Date.now() - at.getTime() > 2 * 60_000;
    const told = await notify(await circleCaregiverIds(who.relationship.id, who.user.id), {
        type: "safety_alert",
        title: "Help requested",
        body: `${name} pressed SOS${late ? ` at ${clock(at)}` : ""}. Call them now.`,
    });
    if (told === 0 && who.access === "receiver") throw new Error("SOS reached nobody");
}

/** Ends every open SOS in the circle and tells the others. */
export async function resolveSos(who: CircleContext) {
    const { data: open, error } = await supabase
        .from("timeline_events")
        .select("id, note")
        .eq("care_relationship_id", who.relationship.id)
        .eq("type", "help_requested")
        .not("note", "ilike", "%resolved%");
    if (error) throw error;
    if (!open?.length) return;
    for (const e of open) {
        const { error: failed } = await supabase
            .from("timeline_events")
            .update({ note: `${e.note} (resolved)` })
            .eq("id", e.id);
        if (failed) throw failed;
    }
    const self = who.access === "receiver";
    await notify(await others(who.relationship, who.user.id), {
        type: "message",
        ...(self
            ? { title: `${who.user.name} is safe`, body: "They ended the SOS on their phone." }
            : { ...sosAnswered(who.user.name).en, in: sosAnswered(who.user.name) }),
    });
}

// ---- "Are you okay?" ----

/** The phone felt a hard jolt and is asking its owner. */
export async function startCheck(who: CircleContext, body: { id?: unknown; at?: unknown }) {
    const at = happenedAt(body.at);
    const { error } = await supabase.from("safety_checks").insert({
        id: rowId(body.id),
        care_relationship_id: who.relationship.id,
        status: "pending_check",
        triggered_at: at.toISOString(),
    });
    if (error?.code === ALREADY_SAVED) return;
    if (error) throw error;
    logIfError(
        "safety check timeline event",
        await addEvent(who, "safety_check_triggered", "The phone felt a hard jolt", at),
    );
}

async function checkIn(who: CircleContext, checkId: unknown) {
    if (!isUuid(checkId)) throw new HttpError(404, "Not found");
    const { data, error } = await supabase.from("safety_checks").select("*").eq("id", checkId).maybeSingle();
    if (error) throw error;
    if (!data || data.care_relationship_id !== who.relationship.id) throw new HttpError(404, "Not found");
    return data;
}

export async function endCheck(who: CircleContext, checkId: unknown) {
    const check = await checkIn(who, checkId);
    if (check.status === "idle") return;
    const { error } = await supabase
        .from("safety_checks")
        .update({ status: "idle", resolved_at: new Date().toISOString() })
        .eq("id", check.id);
    if (error) throw error;
    logIfError(
        "safety dismiss timeline event",
        await addEvent(who, "safety_check_dismissed", `${who.user.name} confirmed all is well`, new Date()),
    );
    if (check.status === "escalating") {
        await notify(await others(who.relationship, who.user.id), {
            type: "message",
            ...checkAnswered(who.user.name).en,
            in: who.access === "receiver" ? undefined : checkAnswered(who.user.name),
        });
    }
}

/** Nobody answered the check in time. */
export async function escalateCheck(who: CircleContext, checkId: unknown) {
    const check = await checkIn(who, checkId);
    if (check.status === "idle") return;
    const name = await receiverName(who);
    const told = await notify(await circleCaregiverIds(who.relationship.id, who.user.id), {
        type: "safety_alert",
        title: `${name} is not answering`,
        body: `Their phone felt a hard jolt and they did not answer "Are you okay?". Call them now.`,
    });
    if (told === 0) throw new Error("Safety alert reached nobody");
    if (check.status === "escalating") return;
    const { error } = await supabase.from("safety_checks").update({ status: "escalating" }).eq("id", check.id);
    if (error) throw error;
    logIfError(
        "safety escalation timeline event",
        await addEvent(who, "safety_check_escalated", "No answer to the safety check", new Date()),
    );
}
