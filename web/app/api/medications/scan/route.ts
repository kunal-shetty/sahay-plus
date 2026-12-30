import { NextRequest, NextResponse } from "next/server";
import { draftsFrom, PRESCRIPTION_RULES, PRESCRIPTION_SCHEMA } from "@/lib/prescription";
import { readDocument, sarvamReady } from "@/lib/sarvam";
import { enforceRateLimit, errorResponse, HttpError, requireCircle } from "@/lib/server-auth";
import { toLocalDateString } from "@/lib/utils";

export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024; // Vercel takes 4.5 MB

/** JPEG or PNG, by what is in the file and not by what it is called. */
function kindOf(b: Uint8Array): string | null {
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
    if ([0x89, 0x50, 0x4e, 0x47].every((n, i) => b[i] === n)) return "image/png";
    return null;
}

/** GET /api/medications/scan — whether prescriptions can be read here. */
export async function GET() {
    return NextResponse.json({ ready: sarvamReady() });
}

/**
 * POST /api/medications/scan — a photo of a prescription (form: photo,
 * care_relationship_id) comes back as drafts.  Primary caregiver only.
 * Nothing is saved: each medicine is added by a person, through the form.
 */
export async function POST(req: NextRequest) {
    try {
        const form = await req.formData().catch(() => null);
        const { user } = await requireCircle(req, form?.get("care_relationship_id") as string | null, { manage: true });
        const photo = form?.get("photo");
        if (!(photo instanceof File) || photo.size === 0) throw new HttpError(400, "Choose a photo of the prescription.");
        if (photo.size > MAX_BYTES) throw new HttpError(413, "That photo is too big. Try a smaller one.");
        const bytes = new Uint8Array(await photo.arrayBuffer());
        const type = kindOf(bytes);
        if (!type) throw new HttpError(415, "Please use a JPEG or PNG photo.");
        enforceRateLimit(`scan:${user.id}`, 10, 60 * 60_000);

        const { result, annotations } = await readDocument(new File([bytes], "page", { type }), PRESCRIPTION_SCHEMA, PRESCRIPTION_RULES);
        return NextResponse.json({ medicines: draftsFrom(result, annotations, toLocalDateString()) });
    } catch (error) {
        return errorResponse(error, "That photo couldn't be read. Please try again.");
    }
}
