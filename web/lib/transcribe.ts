/**
 * @file transcribe.ts
 * @description Checks a recording and turns it into text.  Server-only.
 */

import * as sarvam from "./sarvam";
import { HttpError } from "./server-auth";

/** A spoken command is far smaller. */
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

/** Turns the "file" of a form into text. `terms` are words to listen for. */
export async function transcribe(formData: FormData, terms: string[] = []): Promise<string> {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
        throw new HttpError(400, "No audio file provided");
    }
    if (file.size > MAX_AUDIO_BYTES) {
        throw new HttpError(413, "That recording is too long. Please keep it under 30 seconds.");
    }
    if (file.type && !file.type.startsWith("audio/") && !file.type.startsWith("video/webm")) {
        throw new HttpError(400, "Please send an audio recording.");
    }
    return sarvam.transcribe(file, terms);
}
