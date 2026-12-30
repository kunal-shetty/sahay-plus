/**
 * @file route.ts
 * @description What the server checks every minute, called by the scheduler in
 * the database (database/cron.sql). It works when every phone is switched off.
 */

import { NextRequest, NextResponse } from "next/server";
import { checkLateDoses } from "@/lib/record";
import { errorResponse, HttpError } from "@/lib/server-auth";
import { supabase } from "@/lib/supabase";

export const maxDuration = 60;

/** POST /api/cron/minute — only with the key that database/cron.sql made. */
export async function POST(req: NextRequest) {
    try {
        const key = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
        if (!key) throw new HttpError(401, "Not allowed");
        const { data: allowed, error } = await supabase.rpc("cron_start", { key });
        if (error) throw error;
        if (allowed !== true) throw new HttpError(401, "Not allowed");

        return NextResponse.json({ late: await checkLateDoses() });
    } catch (error) {
        return errorResponse(error, "The check did not finish");
    }
}
