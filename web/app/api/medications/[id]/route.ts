import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { refreshPhones } from "@/lib/push";
import { daysLeft } from "@/lib/schedule";
import { SCHEDULE_FIELDS, scheduleColumns, SUPPLY_FIELDS } from "@/lib/schedule-input";
import { errorResponse, HttpError, requireRowInCircle } from "@/lib/server-auth";

type Params = { params: Promise<{ id: string }> };

/** Columns a client may change, and whether changing them needs the primary. */
const EDITABLE: Record<string, { primaryOnly: boolean }> = {
    name: { primaryOnly: true },
    dosage: { primaryOnly: true },
    ...Object.fromEntries(SCHEDULE_FIELDS.map((f) => [f, { primaryOnly: true }])),
    notes: { primaryOnly: true },
    simple_explanation: { primaryOnly: true },
    is_active: { primaryOnly: true },
    // Day-to-day upkeep any caregiver can do:
    ...Object.fromEntries(SUPPLY_FIELDS.map((f) => [f, { primaryOnly: false }])),
    pharmacist_note: { primaryOnly: false },
};

/** GET /api/medications/:id */
export async function GET(req: NextRequest, { params }: Params) {
    try {
        const { id } = await params;
        const { row } = await requireRowInCircle(req, "medications", id);
        return NextResponse.json({ medication: { ...row, refill_days_left: daysLeft(row) } }, { status: 200 });
    } catch (error) {
        return errorResponse(error, "Failed to fetch medication");
    }
}

/**
 * PATCH /api/medications/:id — only the columns in EDITABLE are accepted;
 * anything else (ids, care_relationship_id, timestamps) is rejected.
 */
export async function PATCH(req: NextRequest, { params }: Params) {
    try {
        const { id } = await params;
        const body = await req.json().catch(() => ({}));

        const unknown = Object.keys(body).filter((k) => !(k in EDITABLE));
        if (unknown.length) {
            throw new HttpError(400, `These fields can't be changed: ${unknown.join(", ")}`);
        }
        const updates: Record<string, any> = {};
        for (const key of Object.keys(EDITABLE)) {
            if (body[key] !== undefined) updates[key] = body[key];
        }
        if (Object.keys(updates).length === 0) {
            throw new HttpError(400, "Nothing to update");
        }

        const needsPrimary = Object.keys(updates).some((k) => EDITABLE[k].primaryOnly);
        const { user, relationship, row } = await requireRowInCircle(req, "medications", id, {
            manage: needsPrimary,
            caregiverOnly: true,
        });

        for (const f of [...SCHEDULE_FIELDS, ...SUPPLY_FIELDS]) delete updates[f];
        Object.assign(updates, scheduleColumns(body, row));

        const { data, error } = await supabase
            .from("medications")
            .update({ ...updates, updated_at: new Date().toISOString() })
            .eq("id", id)
            .select()
            .single();
        if (error) throw error;
        await refreshPhones(relationship, user.id);

        return NextResponse.json(
            { message: "Medication updated", medication: { ...data, refill_days_left: daysLeft(data) } },
            { status: 200 },
        );
    } catch (error) {
        return errorResponse(error, "Failed to update medication");
    }
}

/** DELETE /api/medications/:id — primary caregiver only. */
export async function DELETE(req: NextRequest, { params }: Params) {
    try {
        const { id } = await params;
        const { user, relationship } = await requireRowInCircle(req, "medications", id, { manage: true });

        const { error } = await supabase.from("medications").delete().eq("id", id);
        if (error) throw error;
        await refreshPhones(relationship, user.id);

        return NextResponse.json({ message: "Medication removed", id }, { status: 200 });
    } catch (error) {
        return errorResponse(error, "Failed to remove medication");
    }
}
