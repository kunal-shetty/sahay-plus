/**
 * @file demo.ts
 * @description The example family.  Answers what the API would, from memory, so
 * the demo needs no account, no database and no network.  Everyone in it is
 * made up, the phone numbers can't be dialled, and a refresh starts it again.
 */

import { CONSENT_VERSION } from "./consent";
import { DEMO_USER } from "./demo-mode";
import { encodeMedicationNotes } from "./medication-meta";
import { addDays, currentDoses, daysLeft, dosesOn, momentOf, slotOf, timesOf } from "./schedule";
import { toLocalDateString } from "./utils";

const RECEIVER = "demo-shanta";
const BROTHER = "demo-rohan";
const CIRCLE = "demo-circle";
const names: Record<string, string> = { [DEMO_USER]: "Meera Kulkarni", [RECEIVER]: "Shanta Kulkarni", [BROTHER]: "Rohan Kulkarni", "demo-neha": "Neha Joshi" };
const DAYS = 28;

type Row = Record<string, any>;

function makeFamily(now: number) {
    const today = toLocalDateString(now);
    const iso = (date: string, time: string, minutesLater = 0) => new Date(momentOf(date, time) + minutesLater * 60_000).toISOString();
    const added = iso(addDays(today, -DAYS), "00:00");
    const medicine = (id: string, name: string, dosage: string, times: string[], stock: number, about: string, food: "after_meal" | "with_meal" | undefined, more: Row = {}): Row => ({
        id, name, dosage, times, stock,
        care_relationship_id: CIRCLE,
        time_of_day: slotOf(times[0]),
        weekdays: [],
        start_date: null,
        end_date: null,
        per_dose: 1,
        simple_explanation: about,
        notes: encodeMedicationNotes(undefined, { foodInstruction: food }),
        pharmacist_note: null,
        created_at: added,
        updated_at: added,
        ...more,
    });
    const medicines = [
        medicine("demo-m1", "Metformin", "500 mg", ["08:00", "20:00"], 46, "For blood sugar", "with_meal"),
        medicine("demo-m2", "Amlodipine", "5 mg", ["09:00"], 3, "For blood pressure", "after_meal"),
        medicine("demo-m3", "Calcium", "1 tablet", ["14:00"], 24, "For strong bones", "after_meal"),
        medicine("demo-m4", "Atorvastatin", "10 mg", ["21:00"], 19, "For cholesterol", undefined),
        medicine("demo-m5", "Vitamin D3", "1 capsule", ["10:00"], 6, "Once a week, on Sundays", "after_meal", { weekdays: [7] }),
    ];

    // Four mostly good weeks. Today, the latest dose is still open, so there is something to do.
    const logs: Row[] = [];
    for (let back = DAYS - 1; back >= 0; back--) {
        const date = addDays(today, -back);
        medicines.forEach((m, i) =>
            dosesOn(m, date).forEach((time, j) => {
                const n = back * 7 + i * 3 + j;
                if (momentOf(date, time) > now || (back > 0 && n % 23 === 5)) return;
                logs.push({ id: `demo-l${logs.length}`, medication_id: m.id, date, time, taken: true, taken_at: iso(date, time, n % 11 === 0 ? 24 : n % 9) });
            }),
        );
    }
    const latest = logs.filter((l) => l.date === today).sort((a, b) => b.time.localeCompare(a.time))[0];
    if (latest) logs.splice(logs.indexOf(latest), 1);
    for (const l of logs) if (Date.parse(l.taken_at) > now) l.taken_at = new Date(now).toISOString();
    logs.forEach((l) => (l.created_at = l.taken_at));

    const past = (daysAgo: number, time: string) => {
        const at = momentOf(addDays(today, -daysAgo), time);
        return new Date(Math.min(at, now - 60_000)).toISOString();
    };
    const levels = ["great", "okay", "great", "great", "okay", "not_great", "great"];
    const wellness: Row[] = Array.from({ length: 21 }, (_, i) => i + (now > momentOf(today, "08:20") ? 0 : 1)).map((back) => ({
        id: `demo-w${back}`,
        date: addDays(today, -back),
        level: levels[back % 7],
        note: back === 5 ? "Knees hurt a little after the walk" : null,
        created_at: past(back, "08:20"),
    }));

    const message = (id: number, from: string, text: string, at: string, translation: string | null = null): Row => ({
        id: `demo-t${id}`, care_relationship_id: CIRCLE, from_user_id: from, text, translation, is_read: true, created_at: at,
        from_name: names[from], from_role: from === RECEIVER ? "care_receiver" : "caregiver",
    });
    const event = (type: string, at: string, more: Row = {}): Row => ({ id: `demo-e-${type}-${at}`, type, note: null, medication_id: null, actor_type: "care_receiver", created_at: at, ...more });
    return {
        language: "en",
        medicines,
        logs,
        wellness,
        messages: [
            message(1, DEMO_USER, "Good morning Aai! Did you sleep well?", past(1, "07:40")),
            message(2, RECEIVER, "हो, छान झोप झाली. आता फिरायला जाते.", past(1, "07:55"), "Yes, I slept well. Going for a walk now."),
            message(3, BROTHER, "I will bring the new Amlodipine strip on Saturday.", past(1, "18:10")),
            message(4, RECEIVER, "नाश्ता झाला, औषध घेतले.", past(0, "08:25"), "Had breakfast, took the medicine."),
        ],
        events: [
            ...logs.slice(-24).map((l) => event("medication_taken", l.taken_at, { id: `demo-e-${l.id}`, medication_id: l.medication_id })),
            ...wellness.slice(0, 6).map((w) => event("wellness_logged", w.created_at, { note: w.note })),
            event("refill_noted", past(6, "17:30"), { medication_id: "demo-m1", actor_type: "caregiver" }),
            event("dose_changed", past(12, "11:00"), { medication_id: "demo-m4", actor_type: "caregiver", note: "Dose changed by the doctor from 20 mg to 10 mg" }),
        ],
        notes: [
            { id: "demo-n1", text: "Blood pressure at the clinic was 132 over 84.", linked_type: "day", linked_medication_id: null, created_at: past(2, "12:15") },
            { id: "demo-n2", text: "Prefers to take Metformin with curd rice.", linked_type: "medication", linked_medication_id: "demo-m1", created_at: past(4, "20:40") },
        ] as Row[],
        contacts: [
            { id: "demo-c1", name: "Meera Kulkarni", relationship: "Daughter", phone: "00000 00001", is_primary: true },
            { id: "demo-c2", name: "Rohan Kulkarni", relationship: "Son", phone: "00000 00002", is_primary: false },
            { id: "demo-c3", name: "Dr. Example", relationship: "Family doctor", phone: "00000 00003", is_primary: false },
        ] as Row[],
        members: [
            { user_id: DEMO_USER, member_role: "primary", status: "active", joined_at: added },
            { user_id: BROTHER, member_role: "member", status: "active", joined_at: added },
            { user_id: "demo-neha", member_role: "member", status: "pending", joined_at: past(0, "07:30") },
        ] as Row[],
        closures: [] as Row[],
        handover: null as Row | null,
    };
}

let family: ReturnType<typeof makeFamily> | null = null;
/** Starts the example again. */
export const resetDemo = () => (family = null);

class Refusal extends Error {}
const NOT_HERE = "This part is not in the example.";
let count = 0;
const newId = () => `demo-new${++count}`;

function answer(method: string, path: string, body: Row): Row {
    const f = (family ??= makeFamily(Date.now()));
    const now = new Date().toISOString();
    const [area, id, action] = path.replace(/^\/api\//, "").split("/");
    const log = (type: string, more: Row = {}) => {
        const e = { id: newId(), type, note: null, medication_id: null, actor_type: "caregiver", created_at: now, ...more };
        f.events.push(e);
        return e;
    };
    const drop = (list: Row[], key = "id", value = id) => {
        const i = list.findIndex((r) => r[key] === value);
        if (i >= 0) list.splice(i, 1);
        return { message: "Removed" };
    };
    const show = (m: Row) => ({ ...m, doses: currentDoses(m, f.logs.filter((l) => l.medication_id === m.id) as any), refill_days_left: daysLeft(m) });
    const newest = (list: Row[]) => [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));

    switch (`${method} ${area}`) {
        case "GET auth":
            if (id === "export") return { example: true, medicines: f.medicines, logs: f.logs };
            return {
                user: { id: DEMO_USER, email: "meera@example.com", name: names[DEMO_USER], role: "caregiver", care_code: null, language: f.language, consent_version: CONSENT_VERSION },
                circles: [{ id: CIRCLE, access: "primary", status: "active", care_receiver: { id: RECEIVER, name: names[RECEIVER], nickname: null }, primary_caregiver_id: DEMO_USER }],
                calls: false,
            };
        case "PATCH auth":
            if (body.language) f.language = body.language;
            return { user: {} };
        case "GET medications":
            return id === "scan" ? { ready: false } : { medications: f.medicines.map(show) };
        case "GET medication-logs":
            return { logs: newest(f.logs) };
        case "POST medications": {
            if (id === "scan") throw new Refusal(NOT_HERE);
            const m = f.medicines.find((x) => x.id === id);
            if (!id) {
                const made: Row = { weekdays: [], per_dose: 1, stock: null, ...body, id: newId(), created_at: now, updated_at: now };
                made.times = timesOf(made);
                made.time_of_day = slotOf(made.times[0]);
                f.medicines.push(made);
                log("medication_added", { medication_id: made.id });
                return { medication: show(made) };
            }
            if (!m) throw new Refusal("That medicine is not there any more.");
            const { date, time } = body;
            const old = f.logs.find((l) => l.medication_id === id && l.date === date && l.time === time);
            const use = (n: number) => { if (m.stock !== null) m.stock = Math.max(0, Number(m.stock) - n * Number(m.per_dose)); };
            if (old) f.logs.splice(f.logs.indexOf(old), 1);
            if (old?.taken) use(-1);
            if (action === "skip" && old?.taken) return { log: null }; // it is due again
            const row = { id: newId(), medication_id: id, date, time, taken: action === "take", taken_at: action === "take" ? now : null, created_at: now };
            f.logs.push(row);
            if (row.taken) use(1);
            log(row.taken ? "medication_taken" : "medication_skipped", { medication_id: id });
            return { log: row };
        }
        case "PATCH medications": {
            const m = f.medicines.find((x) => x.id === id);
            if (!m) throw new Refusal("That medicine is not there any more.");
            Object.assign(m, body, { id, updated_at: now });
            m.time_of_day = slotOf(timesOf(m)[0]);
            return { medication: show(m) };
        }
        case "DELETE medications":
            return drop(f.medicines);
        case "GET timeline":
            return { events: newest(f.events).slice(0, 50), total: f.events.length };
        case "POST timeline":
            return { event: log(body.type, { note: body.note ?? null, medication_id: body.medication_id ?? null }) };
        case "PATCH timeline":
            for (const e of f.events) if (e.type === "help_requested") e.note = "resolved";
            return { event: null };
        case "GET notes":
            return { notes: newest(f.notes) };
        case "POST notes": {
            const note = { linked_medication_id: null, ...body, id: newId(), created_at: now };
            f.notes.push(note);
            return { note };
        }
        case "DELETE notes":
            return drop(f.notes);
        case "GET wellness":
            return { entries: f.wellness };
        case "POST wellness": {
            const date = toLocalDateString();
            drop(f.wellness, "date", date);
            const entry = { id: newId(), date, level: body.level, note: body.note || null, created_at: now };
            f.wellness.unshift(entry);
            return { entry };
        }
        case "GET day":
            return { closures: f.closures };
        case "POST day": {
            const doses = f.medicines.map(show).flatMap((m) => m.doses);
            const taken = doses.filter((d: Row) => d.taken).length;
            const closure = { id: newId(), date: toLocalDateString(), closed_at: now, all_taken: taken === doses.length, total_meds: doses.length, taken_count: taken };
            f.closures.unshift(closure);
            return { closure };
        }
        case "GET messages":
            return { messages: newest(f.messages), total: f.messages.length };
        case "POST messages": {
            const data = { id: newId(), from_user_id: DEMO_USER, text: body.text, translation: null, is_read: false, created_at: now, from_name: names[DEMO_USER], from_role: "caregiver" };
            f.messages.push(data as any);
            return { data };
        }
        case "PATCH messages":
            return { data: null };
        case "GET emergency-contacts":
            return { contacts: f.contacts };
        case "POST emergency-contacts": {
            const contact = { ...body, id: newId() };
            f.contacts.push(contact);
            return { contact };
        }
        case "DELETE emergency-contacts":
            return drop(f.contacts);
        case "GET handover":
            return { handover: f.handover };
        case "POST handover":
            f.handover = id === "start" ? { ...body, id: newId(), is_active: true } : null;
            return { handover: f.handover };
        case "GET notifications":
            return { notifications: [], total: 0 };
        case "GET care-relationships":
            if (action === "members") return { members: f.members.map((m) => ({ ...m, name: names[m.user_id] })) };
            return {
                relationship: { id: CIRCLE, care_receiver_id: RECEIVER, caregiver_id: DEMO_USER },
                access: "primary",
                care_receiver: { id: RECEIVER, name: names[RECEIVER], nickname: null, care_code: "SAMPLE" },
                primary_caregiver: { id: DEMO_USER, name: names[DEMO_USER] },
            };
        case "PATCH care-relationships": {
            const member = f.members.find((m) => m.user_id === path.split("/")[5]);
            if (body.action === "make_primary") throw new Refusal(NOT_HERE);
            if (member && body.action === "approve") member.status = "active";
            return { message: "Saved", relationship: null };
        }
        case "DELETE care-relationships":
            if (path.endsWith(DEMO_USER)) throw new Refusal(NOT_HERE);
            return drop(f.members, "user_id", path.split("/")[5]);
        default:
            throw new Refusal(NOT_HERE);
    }
}

/** Stands in for fetch() while the example is open.  Nothing leaves the browser. */
export function demoFetch(input: string, init: RequestInit = {}): Response {
    let body: Row = {};
    try {
        if (typeof init.body === "string") body = JSON.parse(init.body);
        // A copy, so the screen can't change the family by accident
        return Response.json(structuredClone(answer((init.method || "GET").toUpperCase(), input.split("?")[0], body)));
    } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        return Response.json({ error: error.message }, { status: 400 });
    }
}
