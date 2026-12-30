/**
 * @file route.ts
 * @description Says whether the live app works. The check after each deploy
 * (.github/workflows/live.yml) reads it. Public, so it holds nothing private.
 */

import { NextResponse } from "next/server";
import { firebaseReady, vapidPublicKey } from "@/lib/push";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/** The scheduler runs every minute. This long without it means it has stopped. */
const STOPPED_AFTER_MS = 5 * 60_000;

/** GET /api/health — 200 when the API can read the database, otherwise 503. */
export async function GET() {
    const [read, lastRun] = await Promise.all([
        supabase.from("users").select("id").limit(1),
        supabase.rpc("cron_last_run"),
    ]);
    if (read.error) console.error("[health]", read.error.message);
    const ranAt = lastRun.error ? NaN : Date.parse(String(lastRun.data));
    return NextResponse.json(
        {
            ok: !read.error,
            commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
            late_doses_checked: Date.now() - ranAt < STOPPED_AFTER_MS,
            push: { android: firebaseReady(), web: !!vapidPublicKey() },
        },
        { status: read.error ? 503 : 200, headers: { "Cache-Control": "no-store" } },
    );
}
