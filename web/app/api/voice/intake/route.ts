import { NextResponse } from "next/server";
import { loadMedicines } from "@/lib/medicines";
import { enforceRateLimit, errorResponse, requireCircle } from "@/lib/server-auth";
import { transcribe } from "@/lib/transcribe";
import type { Dose } from "@/lib/schedule";
import type { Medication } from "@/lib/types";
import { doseSaid, matchMedicationFromTranscript } from "@/lib/voice-matcher";

/**
 * POST /api/voice/intake — "I took it", said to the Android app.
 * A form with `file` (the recording), `circle` and `next` (the medicine on
 * screen, which "it" means).  Only says which medicine was meant, and which
 * dose if they said "morning" or "night"; the phone records it itself, so it can
 * be undone like any other.
 */
export async function POST(req: Request) {
    try {
        const form = await req.formData();
        const circleId = String(form.get("circle") || "");
        const { user } = await requireCircle(req, circleId);
        enforceRateLimit(`transcribe:${user.id}`, 30, 10 * 60_000);

        const today = (await loadMedicines(circleId)).filter((m) => m.is_active !== false && m.doses.length);
        const text = await transcribe(form, today.map((m) => m.name));
        const medicines: Medication[] = today.map((m) => {
            const open = m.doses.find((d: Dose) => !d.taken && !d.skipped);
            return {
                id: m.id,
                name: m.name,
                dosage: m.dosage || "",
                timeOfDay: m.time_of_day,
                time: (open || m.doses[0]).time,
                taken: !open,
                doses: m.doses,
                lastUpdated: m.updated_at,
            };
        });
        const next = medicines.find((m) => m.id === form.get("next")) || null;
        const match = matchMedicationFromTranscript(text, medicines, next);
        const found = match.intent === "mark_taken" ? match.matchedMed : null;
        const said = found && doseSaid(found, text);
        return NextResponse.json({
            text,
            medicine: found ? { id: found.id, name: found.name, date: said?.date, time: said?.time } : null,
        });
    } catch (error) {
        return errorResponse(error, "Couldn't hear that. Try again.");
    }
}
