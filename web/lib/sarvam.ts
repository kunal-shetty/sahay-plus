/**
 * @file sarvam.ts
 * @description Speech, translation and understanding with Sarvam AI.
 * Server-only.  Sarvam's error text can quote what someone said, so only the
 * status is logged.
 */

import { HttpError } from "./server-auth";
import type { Lang } from "./language";

const URL_BASE = "https://api.sarvam.ai";
const VOICE_MODEL = "bulbul:v4-flash";
const VOICES: Record<Lang, string> = {
    en: "simran_enhi_companion",
    hi: "simran_enhi_companion",
    mr: "ritu_mr_narration",
};
const CODES: Record<Lang, string> = { en: "en-IN", hi: "hi-IN", mr: "mr-IN" };

export const sarvamReady = () => !!process.env.SARVAM_API_KEY;
/** Changes when a reminder would sound different, so phones fetch it again. */
export const voiceId = (lang: Lang) => `${VOICE_MODEL}/${VOICES[lang]}`;

/** @param body - Null to only ask for something. */
async function call(path: string, body: FormData | object | null, timeoutMs: number): Promise<Response> {
    const key = process.env.SARVAM_API_KEY;
    if (!key) throw new HttpError(503, "This is not set up yet: SARVAM_API_KEY is missing.");
    const form = body instanceof FormData;
    let response: Response;
    try {
        response = await fetch(URL_BASE + path, {
            method: body ? "POST" : "GET",
            headers: { "api-subscription-key": key, ...(form || !body ? {} : { "Content-Type": "application/json" }) },
            body: form ? body : body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch {
        throw new HttpError(504, "That took too long. Please try again.");
    }
    if (!response.ok) {
        console.error("[sarvam]", path.replace(/job\/[^/]{12,}/, "job/…"), "answered", response.status);
        throw new HttpError(502, "That didn't work. Please try again.");
    }
    return response;
}

/**
 * Speech to text, in Latin letters whatever the language: "maine dolo le li".
 * That is what lib/voice-matcher.ts reads.
 * @param terms - Words to listen for, such as the medicine names.
 */
export async function transcribe(audio: File, terms: string[] = []): Promise<string> {
    const form = new FormData();
    form.append("file", audio);
    form.append("model", "saaras:v4");
    form.append("mode", "translit");
    form.append("language_code", "unknown");
    const words = [...new Set(terms.map((t) => t.trim().slice(0, 64)).filter(Boolean))].slice(0, 50);
    if (words.length) form.append("keyterms", JSON.stringify(words));
    const data = await (await call("/speech-to-text", form, 15_000)).json();
    return String(data.transcript || "").trim();
}

/** Text to speech, as MP3. */
export async function speak(text: string, lang: Lang): Promise<ArrayBuffer> {
    const response = await call(
        "/text-to-speech/stream",
        {
            text,
            language_code: CODES[lang],
            model: VOICE_MODEL,
            speaker: VOICES[lang],
            pace: 0.9, // a little slower, for older ears
            output_audio_codec: "mp3",
        },
        20_000,
    );
    return response.arrayBuffer();
}

/** @returns the translation, or null when the text already is in that language. */
export async function translate(text: string, to: Lang): Promise<string | null> {
    const response = await call(
        "/translate",
        {
            input: text,
            source_language_code: "auto",
            target_language_code: CODES[to],
            model: "mayura:v1",
            mode: "modern-colloquial",
        },
        5_000,
    );
    const data = await response.json();
    return data.source_language_code === CODES[to] ? null : String(data.translated_text || "").trim() || null;
}

/** An answer in a fixed shape from Sarvam's language model. */
export async function answer(system: string, user: string, name: string, schema: object): Promise<any> {
    const response = await call(
        "/v2/chat/completions",
        {
            model: "sarvam-105b",
            messages: [
                { role: "system", content: system },
                { role: "user", content: user },
            ],
            // It may think first, and that counts towards max_tokens
            reasoning_effort: "low",
            temperature: 0,
            max_tokens: 1000,
            response_format: { type: "json_schema", json_schema: { name, schema, strict: true } },
        },
        12_000,
    );
    const data = await response.json();
    try {
        return JSON.parse(data.choices?.[0]?.message?.content || "{}");
    } catch {
        return {};
    }
}

const SCAN_LIMIT_MS = 50_000;
const SCAN_EVERY_MS = 2_000;

/**
 * Copies the fields of `schema` out of a photo.  Unlike voice and translation,
 * Sarvam keeps the photo and the answer for a while (docs/PRIVACY.md).
 * @returns the values, and the same shape again with a confidence for each.
 */
export async function readDocument(photo: File, schema: object, rules: string): Promise<{ result: any; annotations: any }> {
    const until = Date.now() + SCAN_LIMIT_MS;
    const form = new FormData();
    form.append("file", photo, photo.type === "image/png" ? "page.png" : "page.jpg");
    form.append("schema", JSON.stringify(schema));
    form.append("instructions", rules);
    form.append("language", "en-IN"); // doctors write medicines in English
    const { job_id } = await (await call("/doc-ai/v1/job/extract", form, 20_000)).json();
    const job = `/doc-ai/v1/job/${encodeURIComponent(String(job_id))}`;
    for (;;) {
        const { status } = await (await call(`${job}/status`, null, 10_000)).json();
        if (status === "completed" || status === "partially_completed") break;
        if (status === "failed" || status === "rejected") {
            throw new HttpError(422, "That photo couldn't be read. Try again in good light, with the whole page in the picture.");
        }
        if (Date.now() + SCAN_EVERY_MS > until) throw new HttpError(504, "That took too long. Please try again.");
        await new Promise((done) => setTimeout(done, SCAN_EVERY_MS));
    }
    return (await call(`${job}/results`, null, 10_000)).json();
}
