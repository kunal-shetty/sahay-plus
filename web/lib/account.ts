/**
 * @file account.ts
 * @description Taking your data with you, and deleting your account.  Server-only.
 */

import { langOf, newMainCaregiver, noCaregiver } from "./language";
import { notify } from "./push";
import type { AppUser } from "./server-auth";
import { supabase } from "./supabase";

const PAGE = 1000; // the most Supabase gives at once

/** Every row where `column` is one of `ids`. A failed read must not look like "nothing saved". */
async function every(table: string, column: string, ids: string[]): Promise<any[]> {
    const all: any[] = [];
    while (ids.length) {
        const { data, error } = await supabase
            .from(table)
            .select("*")
            .in(column, ids)
            .order("id")
            .range(all.length, all.length + PAGE - 1);
        if (error) throw error;
        all.push(...(data || []));
        if (!data || data.length < PAGE) break;
    }
    return all;
}

/** What belongs to a care receiver: everything in their circle. */
const CIRCLE_TABLES = [
    "medications",
    "wellness_entries",
    "contextual_notes",
    "timeline_events",
    "day_closures",
    "messages",
    "emergency_contacts",
    "pharmacist_contacts",
    "handovers",
    "safety_checks",
];
/** What a caregiver made themselves. The rest belongs to the person they look after. */
const OWN_TABLES: [table: string, column: string][] = [
    ["care_members", "user_id"],
    ["messages", "from_user_id"],
    ["contextual_notes", "created_by"],
    ["handovers", "from_caregiver_id"],
];

/** Everything Sahay+ keeps about this person. */
export async function exportAccount(user: AppUser) {
    const [account] = await every("users", "id", [user.id]);
    const notifications = await every("notifications", "user_id", [user.id]);
    const devices = (await every("push_devices", "user_id", [user.id])).map((d) => ({ kind: d.kind, updated_at: d.updated_at }));
    const calls = await every("calls", "user_id", [user.id]);
    const out: Record<string, unknown> = { exported_at: new Date().toISOString(), account, devices, notifications, calls };

    if (user.role === "care_receiver") {
        const circles = await every("care_relationships", "care_receiver_id", [user.id]);
        const ids = circles.map((c) => c.id);
        out.care_circle = circles;
        const members = await every("care_members", "care_relationship_id", ids);
        const people = await every("users", "id", members.map((m) => m.user_id));
        const name = new Map(people.map((p) => [p.id, p.name]));
        out.caregivers = members.map((m) => ({ id: m.user_id, name: name.get(m.user_id), role: m.member_role, status: m.status }));
        const tables = await Promise.all(CIRCLE_TABLES.map((t) => every(t, "care_relationship_id", ids)));
        CIRCLE_TABLES.forEach((t, i) => (out[t] = tables[i]));
        out.medication_logs = await every("medication_logs", "medication_id", tables[0].map((m) => m.id));
    } else {
        const tables = await Promise.all(OWN_TABLES.map(([t, c]) => every(t, c, [user.id])));
        OWN_TABLES.forEach(([t], i) => (out[t] = tables[i]));
    }
    return out;
}

/**
 * Deletes the account and everything that belongs to it.  A care receiver's
 * whole circle goes.  A main caregiver's circles stay: the database hands each
 * to the next caregiver (tg_hand_over_circles), and they and the receiver hear.
 */
export async function deleteAccount(user: AppUser): Promise<void> {
    const receiver = user.role === "care_receiver";
    const circles = await every("care_relationships", receiver ? "care_receiver_id" : "caregiver_id", [user.id]);
    const ids = circles.map((c) => c.id);
    const members = receiver ? await every("care_members", "care_relationship_id", ids) : [];

    const { error } = await supabase.auth.admin.deleteUser(user.id);
    if (error) throw error;

    // It is gone. Trouble with telling people must not look like a failed delete.
    try {
        if (receiver) {
            await notify(members.filter((m) => m.status === "active").map((m) => m.user_id), {
                type: "message",
                title: `${user.name} deleted their account`,
                body: "Their medicines and history are gone, and you won't get alerts about them.",
            });
            return;
        }
        for (const circle of await every("care_relationships", "id", ids)) {
            const people = await every("users", "id", [circle.care_receiver_id, circle.caregiver_id].filter(Boolean));
            const theirs = people.find((p) => p.id === circle.care_receiver_id);
            const heir = people.find((p) => p.id === circle.caregiver_id);
            const words = heir ? newMainCaregiver(heir.name) : noCaregiver(user.name);
            if (theirs) await notify([theirs.id], { type: "safety_alert", ...words[langOf(theirs.language)], in: words });
            if (heir)
                await notify([heir.id], {
                    type: "message",
                    title: "You're the main caregiver now",
                    body: `${user.name} left. You now manage ${theirs?.name || "their"}'s medicines and care team.`,
                });
        }
    } catch (e) {
        console.error("[account] deleted, but not everyone was told:", e);
    }
}
