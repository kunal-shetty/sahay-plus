import { NextRequest, NextResponse } from "next/server";
import { callsReady } from "@/lib/calls";
import { loadHome } from "@/lib/home";
import { langOf } from "@/lib/language";
import { errorResponse, requireUser } from "@/lib/server-auth";
import { toLocalDateString } from "@/lib/utils";

/** GET /api/home — today, for the Android app (lib/home.ts). */
export async function GET(req: NextRequest) {
    try {
        const user = await requireUser(req);
        return NextResponse.json({
            user: { id: user.id, name: user.name, role: user.role, care_code: user.care_code, language: langOf(user.language), consent: !!user.consent_version, phone: user.phone || "" },
            calls: callsReady(),
            // Before they agree there is nothing to show, only the question.
            ...(user.consent_version ? await loadHome(user.id, langOf(user.language)) : { date: toLocalDateString(), circles: [] }),
        });
    } catch (error) {
        return errorResponse(error, "Could not load today");
    }
}
