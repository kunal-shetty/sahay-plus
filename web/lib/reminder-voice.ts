/**
 * @file reminder-voice.ts
 * @description What a medicine's spoken reminder says, and an id that changes
 * whenever it would sound different.  Server-only.
 */

import { createHash } from "crypto";
import { foodText, reminderText, type Lang } from "./language";
import { decodeMedicationNotes } from "./medication-meta";
import { voiceId } from "./sarvam";

export function reminderFor(med: { name: string; dosage?: string | null; notes?: string | null }, lang: Lang) {
    const { meta } = decodeMedicationNotes(med.notes || undefined);
    const food = meta.foodInstruction && meta.foodInstruction !== "anytime" ? foodText[lang][meta.foodInstruction] : "";
    const text = reminderText(lang, { ...med, food });
    return { text, id: createHash("sha256").update(`${voiceId(lang)}|${text}`).digest("hex").slice(0, 16) };
}
