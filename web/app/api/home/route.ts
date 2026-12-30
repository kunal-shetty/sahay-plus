import { NextRequest, NextResponse } from "next/server";
import { loadHome } from "@/lib/home";
import { langOf } from "@/lib/language";
import { errorResponse, requireUser } from "@/lib/server-auth";

/** GET /api/home — today, for the Android app (lib/home.ts). */
export async function GET(req: NextRequest) {
    try {
        const user = await requireUser(req);
        return NextResponse.json({
            user: { id: user.id, name: user.name, role: user.role, care_code: user.care_code, language: langOf(user.language) },
            ...(await loadHome(user.id, langOf(user.language))),
        });
    } catch (error) {
        return errorResponse(error, "Could not load today");
    }
}
