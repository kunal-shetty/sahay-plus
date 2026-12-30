import { NextRequest, NextResponse } from "next/server";
import { closeDay } from "@/lib/record";
import { errorResponse, requireCircle } from "@/lib/server-auth";

/**
 * POST /api/day/close — { care_relationship_id } closes today for the circle.
 * The server counts the doses itself. Closing again the same day updates it.
 */
export async function POST(req: NextRequest) {
    try {
        const body = await req.json().catch(() => ({}));
        const who = await requireCircle(req, body.care_relationship_id, { caregiverOnly: true });
        return NextResponse.json(
            { message: "Day closed successfully", closure: await closeDay(who) },
            { status: 201 },
        );
    } catch (error) {
        return errorResponse(error, "Failed to close day");
    }
}
