import { NextRequest, NextResponse } from "next/server";
import { exportAccount } from "@/lib/account";
import { enforceRateLimit, errorResponse, requireUser } from "@/lib/server-auth";

/** GET /api/auth/export — everything Sahay+ keeps about you, as a file. */
export async function GET(req: NextRequest) {
    try {
        const user = await requireUser(req);
        enforceRateLimit(`export:${user.id}`, 10, 60 * 60_000);
        return new NextResponse(JSON.stringify(await exportAccount(user), null, 2), {
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Content-Disposition": 'attachment; filename="sahay-data.json"',
                "Cache-Control": "no-store",
            },
        });
    } catch (error) {
        return errorResponse(error, "Could not collect your data");
    }
}
