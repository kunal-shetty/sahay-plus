/**
 * @file auth-server.ts
 * @description Supabase Auth as an ordinary visitor sees it, for checking a
 * password or sending a reset email from the server.  Server-only.
 */

import { createClient } from "@supabase/supabase-js";

/** A new client each time, so one person's session can never leak into another request. */
export const visitorAuth = () =>
    createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false },
    }).auth;
