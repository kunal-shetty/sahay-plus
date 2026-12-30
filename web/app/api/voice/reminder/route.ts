import { reminderFor } from "@/lib/reminder-voice";
import { langOf } from "@/lib/language";
import { speak } from "@/lib/sarvam";
import { enforceRateLimit, errorResponse, requireRowInCircle } from "@/lib/server-auth";

/**
 * GET /api/voice/reminder?medicine=… — the spoken reminder for one medicine, as
 * MP3 in the caller's language.  The phone keeps it and plays it offline.  The
 * words come from the saved medicine, never from the request.
 */
export async function GET(req: Request) {
    try {
        const id = new URL(req.url).searchParams.get("medicine") || "";
        const { user, row } = await requireRowInCircle(req, "medications", id);
        enforceRateLimit(`reminder:${user.id}`, 60, 60 * 60_000);
        const lang = langOf(user.language);
        const audio = await speak(reminderFor(row, lang).text, lang);
        return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, no-store" } });
    } catch (error) {
        return errorResponse(error, "Couldn't make the spoken reminder");
    }
}
