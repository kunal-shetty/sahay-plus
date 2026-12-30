/**
 * @file route.ts
 * @description What the server checks every minute, called by the scheduler in
 * the database (database/cron.sql): late doses, and the backup calls.  It works
 * when every phone is switched off.
 */

import { NextRequest, NextResponse } from "next/server";
import { callForDoses, callForSos, settleCalls } from "@/lib/calls";
import { checkLateDoses } from "@/lib/record";
import { errorResponse, HttpError } from "@/lib/server-auth";
import { supabase } from "@/lib/supabase";

export const maxDuration = 120;

/** How long to wait for an SOS that is nearly due for a call. The next run starts after a minute. */
const WAIT_MS = 58_000;

/** POST /api/cron/minute — only with the key that database/cron.sql made. */
export async function POST(req: NextRequest) {
    const started = Date.now();
    try {
        const key = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
        if (!key) throw new HttpError(401, "Not allowed");
        const { data: allowed, error } = await supabase.rpc("cron_start", { key });
        if (error) throw error;
        if (allowed !== true) throw new HttpError(401, "Not allowed");

        // Side by side: trouble with one must never hold up another.
        const [late, ...calls] = await Promise.allSettled([
            checkLateDoses().then(async (open) => {
                await callForDoses(open).catch((e) => console.error("[calls] doses:", e));
                return open.length;
            }),
            callForSos(started + WAIT_MS),
            settleCalls(),
        ]);
        for (const c of calls) if (c.status === "rejected") console.error("[calls]", c.reason);
        if (late.status === "rejected") throw late.reason;
        return NextResponse.json({ late: late.value });
    } catch (error) {
        return errorResponse(error, "The check did not finish");
    }
}
