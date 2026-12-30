/**
 * @file medicines.ts
 * @description A circle's medicines with today's doses and the days of supply
 * left.  Server-only.
 */

import { addDays, currentDoses, daysLeft } from "./schedule";
import { supabase } from "./supabase";
import { toLocalDateString } from "./utils";

export async function loadMedicines(circleId: string, now = Date.now()): Promise<any[]> {
    const { data: meds, error } = await supabase
        .from("medications")
        .select("*")
        .eq("care_relationship_id", circleId)
        .order("time")
        .order("created_at");
    if (error) throw error;
    if (!meds?.length) return [];

    const { data: logs, error: logsError } = await supabase
        .from("medication_logs")
        .select("medication_id, date, time, taken, taken_at")
        .gte("date", addDays(toLocalDateString(now), -1))
        .in("medication_id", meds.map((m) => m.id));
    if (logsError) throw logsError;

    return meds.map((m) => ({
        ...m,
        refill_days_left: daysLeft(m, now),
        doses: currentDoses(m, (logs || []).filter((l) => l.medication_id === m.id), now),
    }));
}
