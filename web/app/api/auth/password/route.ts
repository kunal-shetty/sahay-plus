/**
 * @file route.ts
 * @description "I forgot my password", for the web and the Android app.
 */

import { NextRequest, NextResponse } from "next/server";
import { visitorAuth } from "@/lib/auth-server";
import { clientIp, enforceRateLimit, errorResponse, HttpError } from "@/lib/server-auth";

/**
 * POST /api/auth/password — { email }.  Sends a link to /reset-password.
 * The answer is the same whether or not there is an account with that email.
 */
export async function POST(req: NextRequest) {
    try {
        const body = await req.json().catch(() => ({}));
        const email = String(body.email || "").trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Please enter a valid email address.");
        enforceRateLimit(`reset:${clientIp(req)}`, 10, 60 * 60_000);
        enforceRateLimit(`reset:${email}`, 3, 60 * 60_000);

        // Supabase only follows addresses on its own list (Auth > URL Configuration).
        const { error } = await visitorAuth().resetPasswordForEmail(email, {
            redirectTo: `${req.nextUrl.origin}/reset-password`,
        });
        if (error) console.error("[password] no email sent:", error.message);
        return NextResponse.json({ ok: true });
    } catch (error) {
        return errorResponse(error, "Could not send the email");
    }
}
