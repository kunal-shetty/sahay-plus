/**
 * @file home.ts
 * @description Everything the Android app needs for today in one answer, for
 * each person the user looks after (or for the receiver's own circle).  The
 * phone keeps it, so the day and its alarms work offline.  Server-only.
 */

import { supabase } from "./supabase";
import { listCircles, type CircleSummary } from "./circles";
import { decodeMedicationNotes } from "./medication-meta";
import { addDays, daysLeft, timesOf } from "./schedule";
import { foodText, type Lang } from "./language";
import { reminderFor } from "./reminder-voice";
import { sarvamReady } from "./sarvam";
import { toLocalDateString } from "./utils";

/** Unwraps a Supabase answer; a failed read must not look like an empty day. */
function rows(result: { data: unknown; error: unknown }): any[] {
    if (result.error) throw result.error;
    return (result.data as any[]) || [];
}

export async function loadHome(userId: string, lang: Lang = "en") {
    const circles = await listCircles(userId);
    const date = toLocalDateString();
    return {
        date,
        circles: await Promise.all(
            circles.map((c) => (c.status === "active" ? loadCircle(userId, c, date, lang) : summary(c))),
        ),
    };
}

const summary = (c: CircleSummary) => ({
    id: c.id,
    access: c.access,
    status: c.status,
    receiver: { id: c.care_receiver.id, name: c.care_receiver.name },
});

async function loadCircle(userId: string, c: CircleSummary, date: string, lang: Lang) {
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const inCircle = (table: string, columns: string) =>
        supabase.from(table).select(columns).eq("care_relationship_id", c.id);

    const [meds, wellness, events, help, checks, contacts, unread, members] = await Promise.all([
        inCircle("medications", "*").order("created_at").then(rows),
        inCircle("wellness_entries", "level, note, created_at")
            .eq("date", date)
            .order("created_at", { ascending: false })
            .limit(1)
            .then(rows),
        inCircle("timeline_events", "id, type, note, medication_id, actor_id, created_at")
            .order("created_at", { ascending: false })
            .limit(20)
            .then(rows),
        inCircle("timeline_events", "id, note, created_at")
            .eq("type", "help_requested")
            .gte("created_at", dayAgo)
            .order("created_at", { ascending: false })
            .limit(20)
            .then(rows),
        inCircle("safety_checks", "id, status, triggered_at")
            .in("status", ["pending_check", "escalating"])
            .gte("triggered_at", dayAgo)
            .order("triggered_at", { ascending: false })
            .limit(1)
            .then(rows),
        inCircle("emergency_contacts", "id, name, relationship, phone, is_primary").then(rows),
        inCircle("messages", "id").eq("is_read", false).neq("from_user_id", userId).limit(99).then(rows),
        inCircle("care_members", "user_id, status").then(rows),
    ]);

    const active = meds.filter((m) => m.is_active !== false);
    const logs = active.length
        ? rows(
              await supabase
                  .from("medication_logs")
                  .select("medication_id, date, time, taken, taken_at")
                  .gte("date", addDays(date, -1)) // last night's may still be open
                  .in("medication_id", active.map((m) => m.id)),
          )
        : [];
    const medName = new Map(meds.map((m) => [m.id, m.name]));

    const peopleIds = [
        ...new Set([c.primary_caregiver_id, ...events.map((e) => e.actor_id)].filter(Boolean)),
    ];
    const people = new Map(
        rows(await supabase.from("users").select("id, name").in("id", peopleIds)).map((p) => [p.id, p.name]),
    );
    const sos = help.find((e) => !/resolved/i.test(e.note || ""));

    return {
        ...summary(c),
        primary: { id: c.primary_caregiver_id, name: people.get(c.primary_caregiver_id) || (c.primary_caregiver_id ? "Caregiver" : "") },
        medicines: active
            .map((m) => {
                const { cleanNotes, meta } = decodeMedicationNotes(m.notes || undefined);
                return {
                    id: m.id,
                    name: m.name,
                    dosage: m.dosage || "",
                    // The phone works out its own doses from these, so it can do so offline.
                    times: timesOf(m),
                    weekdays: m.weekdays || [],
                    start: m.start_date || null,
                    end: m.end_date || null,
                    since: m.times_since || {},
                    food: meta.foodInstruction ? foodText[lang][meta.foodInstruction] || "" : "",
                    // Which spoken reminder to keep on the phone. Only the receiver's phone rings.
                    voice: sarvamReady() && c.access === "receiver" ? reminderFor(m, lang).id : null,
                    about: m.simple_explanation || meta.simpleExplanation || cleanNotes || "",
                    refill: daysLeft(m),
                    stock: m.stock === null || m.stock === undefined ? null : Number(m.stock),
                    per_dose: Number(m.per_dose ?? 1),
                    added: m.created_at,
                };
            })
            .sort((a, b) => a.times[0].localeCompare(b.times[0])),
        logs: logs.map((l) => ({
            medicine: l.medication_id,
            date: l.date,
            time: l.time.slice(0, 5),
            taken: l.taken === true,
            taken_at: l.taken ? l.taken_at : null,
        })),
        wellness: wellness[0]
            ? { level: wellness[0].level, note: wellness[0].note, at: wellness[0].created_at }
            : null,
        sos: sos ? { id: sos.id, at: sos.created_at } : null,
        check: checks[0]
            ? { id: checks[0].id, status: checks[0].status, at: checks[0].triggered_at }
            : null,
        contacts: contacts.sort((a, b) => Number(b.is_primary) - Number(a.is_primary)),
        unread: unread.length,
        waiting: c.access === "primary" ? members.filter((m) => m.status === "pending").length : 0,
        recent: events.map((e) => ({
            id: e.id,
            type: e.type,
            note: e.note,
            medicine: medName.get(e.medication_id) || "",
            by: people.get(e.actor_id) || "",
            at: e.created_at,
        })),
    };
}
