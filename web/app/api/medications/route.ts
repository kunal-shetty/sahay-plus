/**
 * @file route.ts
 * @description List and add medications for a care circle.
 */

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { refreshPhones } from "@/lib/push";
import { loadMedicines } from "@/lib/medicines";
import { daysLeft } from "@/lib/schedule";
import { scheduleColumns } from "@/lib/schedule-input";
import { errorResponse, HttpError, requireCircle } from "@/lib/server-auth";

/**
 * GET /api/medications?care_relationship_id=…
 * Each one comes with `doses`, what is planned and recorded today (and last
 * night, while still open), and `refill_days_left`, worked out from the supply.
 */
export async function GET(req: NextRequest) {
    try {
        const crId = new URL(req.url).searchParams.get("care_relationship_id");
        await requireCircle(req, crId);

        const medications = await loadMedicines(crId!);
        return NextResponse.json({ medications }, { status: 200 });
    } catch (error) {
        return errorResponse(error, "Failed to fetch medications");
    }
}

/** POST /api/medications — primary caregiver only. */
export async function POST(req: NextRequest) {
    try {
        const body = await req.json().catch(() => ({}));
        const {
            care_relationship_id,
            name,
            dosage,
            notes,
            simple_explanation,
            pharmacist_note,
        } = body;

        const { user, relationship } = await requireCircle(req, care_relationship_id, { manage: true });

        if (!name || !dosage) throw new HttpError(400, "Missing required fields: name, dosage");

        const { data, error } = await supabase
            .from("medications")
            .insert({
                care_relationship_id,
                name: String(name).slice(0, 100),
                dosage: String(dosage).slice(0, 50),
                ...scheduleColumns(body, null),
                notes: notes || null,
                simple_explanation: simple_explanation || null,
                pharmacist_note: pharmacist_note || null,
                is_active: true,
            })
            .select()
            .single();
        if (error) throw error;
        await refreshPhones(relationship, user.id);

        return NextResponse.json(
            { message: "Medication added", medication: { ...data, refill_days_left: daysLeft(data) } },
            { status: 201 },
        );
    } catch (error) {
        return errorResponse(error, "Failed to add medication");
    }
}
