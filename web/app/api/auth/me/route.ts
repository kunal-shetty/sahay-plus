import { NextRequest, NextResponse } from "next/server";
import { deleteAccount } from "@/lib/account";
import { visitorAuth } from "@/lib/auth-server";
import { callsReady, readOwnPhone } from "@/lib/calls";
import { listCircles } from "@/lib/circles";
import { CONSENT_VERSION } from "@/lib/consent";
import { isLang } from "@/lib/language";
import { enforceRateLimit, errorResponse, HttpError, requireUser } from "@/lib/server-auth";
import { supabase } from "@/lib/supabase";

/**
 * GET /api/auth/me — the signed-in user's profile and every care circle
 * they belong to (active and pending).
 */
export async function GET(req: NextRequest) {
    try {
        const user = await requireUser(req);
        const circles = await listCircles(user.id);
        return NextResponse.json({ user, circles, calls: callsReady() }, { status: 200 });
    } catch (error) {
        return errorResponse(error, "Could not load your account");
    }
}

/**
 * PATCH /api/auth/me — the language this person reads and hears, what they
 * agreed to, and the number for backup calls: { language?, consent?, phone?, phone_again? }
 * (consent is the version shown, lib/consent.ts; the number comes twice, and an
 * empty one means no calls).
 */
export async function PATCH(req: NextRequest) {
    try {
        const user = await requireUser(req);
        const { language, consent, phone, phone_again } = await req.json().catch(() => ({}));
        const change: Record<string, unknown> = {};
        if (language !== undefined) {
            if (!isLang(language)) throw new HttpError(400, "Please choose English, Hindi or Marathi.");
            change.language = language;
        }
        if (consent !== undefined) {
            if (consent !== CONSENT_VERSION) throw new HttpError(400, "Please update Sahay+ and read this again.");
            change.consent_version = consent;
            change.consent_at = new Date().toISOString();
        }
        if (phone !== undefined) change.phone = phone === null || phone === "" ? null : readOwnPhone(phone, phone_again);
        if (Object.keys(change).length === 0) throw new HttpError(400, "Nothing to change.");
        const { error } = await supabase.from("users").update(change).eq("id", user.id);
        if (error) throw error;
        return NextResponse.json({ user: { ...user, ...change } });
    } catch (error) {
        return errorResponse(error, "Could not save that");
    }
}

/**
 * DELETE /api/auth/me — { password }.  Deletes the account for good.  The
 * password is asked again, so a borrowed phone can't do it.
 */
export async function DELETE(req: NextRequest) {
    try {
        const user = await requireUser(req);
        enforceRateLimit(`delete:${user.id}`, 5, 15 * 60_000);
        const { password } = await req.json().catch(() => ({}));
        const { data, error } = await visitorAuth().signInWithPassword({ email: user.email, password: String(password || "") });
        if (error && (!error.status || error.status >= 500)) throw error;
        if (error?.status === 429) throw new HttpError(429, "Too many attempts. Please wait a few minutes.");
        if (data?.user?.id !== user.id) throw new HttpError(403, "That password isn't right.");
        await deleteAccount(user);
        return NextResponse.json({ ok: true });
    } catch (error) {
        return errorResponse(error, "Could not delete your account");
    }
}
