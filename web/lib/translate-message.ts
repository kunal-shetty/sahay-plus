/**
 * @file translate-message.ts
 * @description A message in the other languages of the circle.  Medicine
 * names, doses and links come out exactly as they went in; when that can't be
 * made sure of there is no translation, and people read the original.
 * Server-only.
 */

import type { Lang } from "./language";
import { sarvamReady, translate } from "./sarvam";

/** Mayura takes 1000 characters. */
const LONGEST = 1000;
const LINK = "https?:\\/\\/\\S+";
const DOSE = "\\d+(?:[.,/]\\d+)*\\s?(?:mg|mcg|ml|gm?|iu|units?)\\b";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const numbers = (s: string) => (s.match(/\d+/g) || []).sort().join(" ");

/** Swaps what must not change for {1}, {2}… */
export function protect(text: string, names: string[]): { text: string; kept: string[] } {
    const kept: string[] = [];
    const words = names.map((n) => n.trim()).filter((n) => n.length > 1).sort((a, b) => b.length - a.length).map(escape);
    const pattern = new RegExp([LINK, ...words.map((w) => `(?<![\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}])`), DOSE].join("|"), "giu");
    return { text: text.replace(pattern, (m) => `{${kept.push(m)}}`), kept };
}

/** Puts them back. Null when one was lost, doubled, or a number changed. */
export function restore(translated: string, from: { text: string; kept: string[] }): string | null {
    if (numbers(translated) !== numbers(from.text)) return null;
    for (let i = 1; i <= from.kept.length; i++) if (translated.split(`{${i}}`).length !== 2) return null;
    return translated.replace(/\{(\d+)\}/g, (all, n) => from.kept[Number(n) - 1] ?? all);
}

/** Never fails: a language that can't be done now is left out. */
export async function translateMessage(text: string, to: Lang[], names: string[]): Promise<Partial<Record<Lang, string>>> {
    const out: Partial<Record<Lang, string>> = {};
    if (!sarvamReady() || text.length > LONGEST || text.includes("{")) return out;
    const from = protect(text, names);
    if (!/\p{L}/u.test(from.text)) return out; // nothing left to translate
    await Promise.all(
        to.map(async (lang) => {
            try {
                const result = await translate(from.text, lang);
                const back = result && restore(result, from);
                if (back && back !== text) out[lang] = back;
            } catch {
                // Already logged. The original is still there to read.
            }
        }),
    );
    return out;
}
