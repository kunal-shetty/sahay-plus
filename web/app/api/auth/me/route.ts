import { NextRequest, NextResponse } from "next/server";
import { listCircles } from "@/lib/circles";
import { isLang } from "@/lib/language";
import { errorResponse, HttpError, requireUser } from "@/lib/server-auth";
import { supabase } from "@/lib/supabase";

/**
 * GET /api/auth/me — the signed-in user's profile and every care circle
 * they belong to (active and pending).
 */
export async function GET(req: NextRequest) {
    try {
        const user = await requireUser(req);
        const circles = await listCircles(user.id);
        return NextResponse.json({ user, circles }, { status: 200 });
    } catch (error) {
        return errorResponse(error, "Could not load your account");
    }
}

/** PATCH /api/auth/me — the language this person reads and hears. */
export async function PATCH(req: NextRequest) {
    try {
        const user = await requireUser(req);
        const { language } = await req.json().catch(() => ({}));
        if (!isLang(language)) throw new HttpError(400, "Please choose English, Hindi or Marathi.");
        const { error } = await supabase.from("users").update({ language }).eq("id", user.id);
        if (error) throw error;
        return NextResponse.json({ user: { ...user, language } });
    } catch (error) {
        return errorResponse(error, "Could not save the language");
    }
}
