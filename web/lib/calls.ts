/**
 * @file calls.ts
 * @description Backup phone calls through a Sarvam voice agent, when nobody
 * reacts to a notification: an SOS after a minute, a dose after half an hour.
 * Only people who saved their own number are called.  Server-only.
 *
 * The database sets aside the most a call can cost before anyone is rung
 * (book_call), so the monthly limit holds even when a phone company is slow to
 * tell how long a call was.  Numbers and words are never logged.
 */

import { callText, langOf } from "./language";
import { notify } from "./push";
import { momentOf } from "./schedule";
import { circleCaregiverIds, HttpError, logIfError } from "./server-auth";
import { supabase } from "./supabase";
import { toLocalDateString } from "./utils";

const MIN = 60_000;
const API = "https://apps.sarvam.ai/api";
/** How long nobody may react before the first call, and before each next person. */
export const SOS_WAIT_MS = MIN;
export const DOSE_CALL_AFTER_MIN = 30;
/** An SOS older than this rings nobody any more. */
const SOS_MAX_AGE_MS = 6 * 60 * MIN;
/** When a call isn't in Sarvam's list by now, stop looking and count its full price. */
const GIVE_UP_MS = 20 * MIN;

// ---- Setup ----

interface Agent {
    org: string;
    workspace: string;
    app: string;
    version: number;
    connection: string;
    phone: string;
}

/** The voice agent, from SARVAM_CALL_AGENT (docs/DEPLOYMENT.md). */
function agent(): Agent | null {
    const raw = process.env.SARVAM_CALL_AGENT;
    if (!raw || !process.env.SARVAM_AGENT_KEY) return null;
    try {
        const a = JSON.parse(raw);
        const complete = ["org", "workspace", "app", "connection", "phone"].every((k) => typeof a[k] === "string" && a[k]);
        if (complete && Number(a.version) >= 1) return { ...a, version: Number(a.version) };
    } catch { /* said below */ }
    console.error("[calls] SARVAM_CALL_AGENT is not complete");
    return null;
}

/** Rupees a month for everyone together. 0 turns calls off. */
export function monthlyLimit(): number {
    const set = process.env.CALL_MONTHLY_LIMIT;
    const n = set?.trim() ? Number(set) : 500;
    return Number.isFinite(n) && n > 0 ? n : 0;
}
/** The part of the limit only an SOS may use. */
const SOS_SHARE = 0.4;

export const callsReady = () => monthlyLimit() > 0 && !!agent();

/** An Indian mobile number as +91 and ten digits. */
export function readPhone(value: unknown): string {
    const plain = typeof value === "string" ? value.replace(/[\s()-]/g, "") : "";
    const [, digits] = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(plain) || [];
    if (!digits) throw new HttpError(400, "Please enter an Indian mobile number with ten digits.");
    return `+91${digits}`;
}

/** Typed twice, because a wrong digit would ring a stranger. Nobody checks that the number is theirs. */
export function readOwnPhone(first: unknown, again: unknown): string {
    const phone = readPhone(first);
    if (typeof again !== "string" || readPhone(again) !== phone) throw new HttpError(400, "The two numbers are not the same.");
    return phone;
}

// ---- Money ----

/** ₹3.50 a minute for the agent and ₹0.20 per 30 seconds for the line, both rounded up, plus 18% GST. */
export function costOf(seconds: number): number {
    if (!(seconds > 0)) return 0;
    return Math.ceil((Math.ceil(seconds / 60) * 3.5 + Math.ceil(seconds / 30) * 0.2) * 118) / 100;
}
/** The agent hangs up after two minutes. One more covers a slow goodbye. */
const MAX_COST = costOf(180);

// ---- Sarvam ----

async function sarvam(path: string, body?: object): Promise<any> {
    const res = await fetch(API + path, {
        method: body ? "POST" : "GET",
        headers: { "X-API-Key": process.env.SARVAM_AGENT_KEY!, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new HttpError(502, `Sarvam answered ${res.status}`);
    return res.json();
}

interface Person {
    id: string;
    name: string;
    phone: string | null;
    language: string | null;
    consent_version: number | null;
}
interface Call {
    circle: string;
    person: Person;
    kind: "sos" | "dose";
    about: string;
    name: string;
    time?: string;
}

/** Network errors from before anything reached Sarvam. */
const NEVER_SENT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);
const LANGUAGE_NAMES = { en: "English", hi: "Hindi", mr: "Marathi" };

/** Rings one person. "failed" means it surely didn't ring, so it may be tried again. */
async function ring(call: Call): Promise<"rung" | "done" | "limit" | "failed"> {
    const a = agent()!;
    const limit = monthlyLimit();
    const { data: booked, error } = await supabase.rpc("book_call", {
        circle: call.circle, person: call.person.id, call_kind: call.kind, call_about: call.about,
        max_cost: MAX_COST, month_limit: limit, kept_for_sos: limit * SOS_SHARE,
    });
    if (error) throw error;
    if (booked === "done" || booked === "limit") return booked;

    const lang = langOf(call.person.language);
    const words = callText(lang, call);
    try {
        const { attempt_id } = await sarvam(`/outbounds/v1/orgs/${a.org}/workspaces/${a.workspace}/outbounds`, {
            app_config: {
                app_id: a.app,
                app_version: a.version,
                connection_config: { connection_id: a.connection, agent_phone_number: a.phone },
                agent_variables: { message: words },
                // The fixed sentence comes first, whatever greeting the agent has.
                app_overrides: { initial_bot_message: words, initial_language_name: LANGUAGE_NAMES[lang] },
            },
            user_config: { user_phone_number: call.person.phone },
        });
        logIfError("call", await supabase.from("calls").update({ attempt_id: attempt_id || null }).eq("id", booked));
        return "rung";
    } catch (e) {
        console.error("[calls] not placed:", e instanceof Error ? e.message : "unknown");
        // Without an answer the phone may be ringing already: keep the money aside and don't ring twice.
        if (!(e instanceof HttpError) && !NEVER_SENT.has((e as any)?.cause?.code)) return "rung";
        logIfError("call", await supabase.from("calls").delete().eq("id", booked));
        return "failed";
    }
}

/** Once a month, so nobody counts on calls that won't come. */
async function tellLimit(circle: string, kind: Call["kind"]) {
    await notify(await circleCaregiverIds(circle), {
        type: "message",
        title: "Backup calls are paused",
        body: kind === "sos"
            ? "This month's money for calls is used up. Sahay+ can't ring anyone, not even for an SOS. Notifications still come."
            : "This month's money for calls about missed doses is used up. SOS calls still work, and notifications still come.",
        once: `calls:${kind}:${toLocalDateString().slice(0, 7)}`,
    });
}

const people = async (ids: string[]): Promise<Map<string, Person>> => {
    const { data, error } = await supabase.from("users").select("id, name, phone, language, consent_version").in("id", ids);
    if (error) throw error;
    return new Map((data || []).map((p: any) => [p.id, p]));
};
const callable = (p?: Person): p is Person => !!p?.phone && !!p.consent_version;

// ---- SOS ----

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The next person to ring about an open SOS, and when. */
async function nextSos(skip: Set<string>): Promise<{ at: number; call: Call } | null> {
    const { data: open, error } = await supabase
        .from("timeline_events")
        .select("id, care_relationship_id, actor_id, created_at")
        .eq("type", "help_requested")
        .not("note", "ilike", "%resolved%")
        .gte("created_at", new Date(Date.now() - SOS_MAX_AGE_MS).toISOString());
    if (error) throw error;
    if (!open?.length) return null;

    const circleIds = [...new Set(open.map((e) => e.care_relationship_id))];
    const [circles, members, calls] = await Promise.all([
        supabase.from("care_relationships").select("id, caregiver_id, care_receiver_id").in("id", circleIds),
        supabase.from("care_members").select("care_relationship_id, user_id, created_at").eq("status", "active")
            .in("care_relationship_id", circleIds).order("created_at"),
        supabase.from("calls").select("about, user_id, created_at").eq("kind", "sos").in("about", open.map((e) => e.id)),
    ]);
    for (const r of [circles, members, calls]) if (r.error) throw r.error;
    const who = await people([
        ...new Set([...(circles.data || []).map((c) => c.care_receiver_id), ...(members.data || []).map((m) => m.user_id)]),
    ]);

    let next: { at: number; call: Call } | null = null;
    for (const event of open) {
        const circle = (circles.data || []).find((c) => c.id === event.care_relationship_id);
        if (!circle) continue;
        const rung = (calls.data || []).filter((c) => c.about === event.id);
        // The main caregiver first, then whoever has been in the circle longest.
        const person = (members.data || [])
            .filter((m) => m.care_relationship_id === circle.id)
            .map((m) => m.user_id)
            .sort((a, b) => Number(b === circle.caregiver_id) - Number(a === circle.caregiver_id))
            .filter((id) => id !== event.actor_id && !rung.some((c) => c.user_id === id) && !skip.has(`${event.id}:${id}`))
            .map((id) => who.get(id))
            .find(callable);
        if (!person) continue;
        const at = Math.max(Date.parse(event.created_at), ...rung.map((c) => Date.parse(c.created_at))) + SOS_WAIT_MS;
        if (!next || at < next.at) {
            const name = who.get(circle.care_receiver_id)?.name || "Your care receiver";
            next = { at, call: { circle: circle.id, person, kind: "sos", about: event.id, name } };
        }
    }
    return next;
}

/**
 * Rings caregivers about open SOS alerts, one a minute, until someone reacts.
 * It waits for the exact moment, because the server's check only runs once a minute.
 * @param until - Stop waiting then; the next check goes on.
 */
export async function callForSos(until: number): Promise<void> {
    if (!callsReady()) return;
    const skip = new Set<string>();
    for (;;) {
        const next = await nextSos(skip);
        if (!next || next.at > until) return;
        const wait = next.at - Date.now();
        if (wait > 0) {
            await sleep(wait);
            continue; // someone may have reacted meanwhile
        }
        const result = await ring(next.call);
        if (result === "limit") await tellLimit(next.call.circle, "sos");
        if (result !== "rung") skip.add(`${next.call.about}:${next.call.person.id}`);
    }
}

// ---- Doses ----

export interface OpenDose {
    circle: string;
    receiver: string;
    date: string;
    time: string;
}

/** Rings the care receiver about doses that are still open, once for each time of day. */
export async function callForDoses(open: OpenDose[], now = Date.now()): Promise<void> {
    if (!callsReady()) return;
    const late = new Map(
        open
            .filter((d) => now - momentOf(d.date, d.time) >= DOSE_CALL_AFTER_MIN * MIN)
            .map((d) => [`${d.circle}:${d.date}:${d.time}`, d]),
    );
    if (!late.size) return;
    const who = await people([...new Set([...late.values()].map((d) => d.receiver))]);
    for (const [about, d] of late) {
        const person = who.get(d.receiver);
        if (!callable(person)) continue;
        const result = await ring({ circle: d.circle, person, kind: "dose", about, name: person.name, time: d.time });
        if (result === "limit") await tellLimit(d.circle, "dose");
    }
}

// ---- Afterwards ----

/** Looks up how calls ended, and swaps the money set aside for what they cost. */
export async function settleCalls(now = Date.now()): Promise<void> {
    const a = agent();
    if (!a) return;
    const { data: open, error } = await supabase
        .from("calls")
        .select("id, attempt_id, created_at")
        .eq("status", "calling")
        .order("created_at")
        .limit(20);
    if (error) throw error;
    for (const call of open || []) {
        const age = now - Date.parse(call.created_at);
        if (age < MIN) continue;
        const save = async (change: { status: string; cost?: number }) =>
            logIfError("call", await supabase.from("calls").update(change).eq("id", call.id));
        const item = call.attempt_id ? await attempt(a, call.attempt_id, Date.parse(call.created_at), now) : null;
        const status = item?.connectivity_status;
        if (status === "no_answer" || status === "busy") await save({ status: "missed", cost: 0 });
        else if (status === "failed") await save({ status: "failed", cost: 0 });
        else if (status === "connected" && Number(item.duration_in_seconds) > 0 && item.end_datetime) {
            await save({
                status: item.ended_by === "VOICEMAIL" ? "missed" : "answered",
                cost: costOf(Number(item.duration_in_seconds)),
            });
        } else if (age > GIVE_UP_MS) await save({ status: "failed" }); // its full price stays counted
    }
}

/** Sarvam's record of one call. It also holds the number, so it stays in here. */
async function attempt(a: Agent, id: string, placed: number, now: number): Promise<any> {
    const query = new URLSearchParams({
        start_datetime: new Date(placed - 5 * MIN).toISOString(),
        end_datetime: new Date(now).toISOString(),
        filter_conditions: JSON.stringify([{ field: "attempt_id", operator: "equals", value: id }]),
    });
    try {
        const page = await sarvam(`/analytics/v1/${a.org}/${a.workspace}/${a.app}/attempts?${query}`);
        return (page.items || []).find((i: any) => i.attempt_id === id) || null;
    } catch (e) {
        console.error("[calls] not looked up:", e instanceof Error ? e.message : "unknown");
        return null;
    }
}
