/**
 * @file prescription.ts
 * @description Turns what is written on a prescription into drafts for the
 * medicine form.  Sarvam only copies the words; the times come from the fixed
 * rules below.  Anything unclear stays empty, so a person has to fill it in.
 */

import type { FoodInstruction } from "./types";
import { addDays } from "./schedule";

export interface Draft {
    name: string;
    dosage: string;
    /** Empty when the prescription doesn't say it clearly. */
    times: string[];
    /** False when it isn't every day: the caregiver has to choose the days. */
    everyDay: boolean;
    perDose: number;
    endDate: string | null;
    food?: FoodInstruction;
    /** The line as it was read, to compare with the paper. */
    written: string;
    /** What the caregiver should look at. */
    check: string[];
}

/** What Sarvam is asked to copy, for each medicine. */
const FIELDS = {
    name: "Medicine name exactly as written, without the strength. Do not correct or complete it.",
    strength: "Strength as written, such as 500 mg or 5 ml",
    dose: "Amount for one dose as written, such as 1 tablet or 10 ml",
    frequency: "How often, exactly as written, such as 1-0-1, BD, TDS, HS or once a week",
    food: "Relation to food exactly as written, such as AC, PC, before food or after food",
    duration: "For how long, exactly as written, such as 5 days or 1 month",
};
type Field = keyof typeof FIELDS;

export const PRESCRIPTION_SCHEMA = {
    type: "object",
    properties: {
        medicines: {
            type: "array",
            description: "One item for every medicine on the prescription, in order",
            items: {
                type: "object",
                properties: Object.fromEntries(
                    Object.entries(FIELDS).map(([name, description]) => [name, { type: "string", description }]),
                ),
            },
        },
    },
};
export const PRESCRIPTION_RULES =
    "Copy only what is written. Never guess, correct, translate or add anything. Leave a field empty when it is missing or can't be read.";

const MAX_LINES = 30;
/** Below this Sarvam itself isn't sure what it read. */
const SURE = 0.8;

const MORNING = "08:00", AFTERNOON = "14:00", EVENING = "18:00", NIGHT = "20:00", BEDTIME = "22:00";

interface Plan {
    times: string[];
    everyDay: boolean;
    perDose: number;
    check?: string;
}
const plan = (times: string[], perDose = 1): Plan => ({ times, everyDay: true, perDose });
const ask = (check: string, everyDay = true): Plan => ({ times: [], everyDay, perDose: 1, check });

function amount(s: string): number {
    if (/^[x✓✔]$/i.test(s)) return /x/i.test(s) ? 0 : 1;
    if (s === "½" || s === "1/2") return 0.5;
    if (/^\d½$/.test(s)) return Number(s[0]) + 0.5;
    return Number(s);
}

/** "1-0-1", "BD" or "every 8 hours" as times of a day. */
export function planFrom(written: string): Plan {
    const s = written.trim().toLowerCase().replace(/[–—−]/g, "-").replace(/(?<=\b[a-z])\.(?=[a-z]?)/g, "").replace(/\s+/g, " ")
        .replace(/\b(?:x|for)\s?\d+\s?(?:days?|weeks?|months?)\b/g, "").trim(); // how long is a field of its own
    if (!s) return ask("The prescription doesn't say how often. Choose the times.");

    if (/\b(sos|prn|as needed|if needed|when needed|as required|if required|when required)\b/.test(s)) {
        return ask("Only when needed. It may not need a daily reminder.");
    }
    if (/\b(alternate|every other|eod|qod)\b/.test(s)) {
        return ask("Every other day. Sahay+ can only repeat on weekdays, so choose the days with care.", false);
    }
    if (/\b(week|weekly|month|monthly|fortnight|mon|tues?|wed(?:nes)?|thur?s?|fri|sat(?:ur)?|sun)(day)?s?\b/.test(s)) {
        return ask("Not every day. Choose the days and the time.", false);
    }

    const parts = /^(\d½|\d*\.?\d+(?:\/\d)?|[½x✓✔])((?:\s?-\s?(?:\d½|\d*\.?\d+(?:\/\d)?|[½x✓✔])){2,3})(?!\S*\d)/.exec(s);
    if (parts) {
        const amounts = [parts[1], ...parts[2].split("-").slice(1)].map((p) => amount(p.trim()));
        const at = amounts.length === 3 ? [MORNING, AFTERNOON, NIGHT] : [MORNING, AFTERNOON, EVENING, BEDTIME];
        const taken = amounts.filter((n) => n !== 0);
        if (!taken.length || taken.some((n) => !(n > 0 && n <= 10))) return ask("How often isn't clear. Choose the times.");
        if (new Set(taken).size > 1) {
            return ask("The amount changes during the day. Add it once for each amount.");
        }
        return plan(at.filter((_, i) => amounts[i] !== 0), taken[0]);
    }

    const hours = Number(/^(?:q|every )\s?(\d{1,2})\s?(?:h|hrs?|hours?|hourly)\b/.exec(s)?.[1] || /^(\d{1,2})\s?(?:hourly|hrly)\b/.exec(s)?.[1]);
    if (hours === 6) return plan(["00:00", "06:00", "12:00", "18:00"]);
    if (hours === 8) return plan(["06:00", "14:00", "22:00"]);
    if (hours === 12) return plan([MORNING, NIGHT]);
    if (hours === 24) return plan([MORNING]);
    if (hours) return ask("How often isn't clear. Choose the times.");

    const found = [
        { is: /\b(qid|qds|four times)\b/, times: [MORNING, AFTERNOON, EVENING, BEDTIME] },
        { is: /\b(tds|tid|thrice|three times)\b/, times: [MORNING, AFTERNOON, NIGHT] },
        { is: /\b(bd|bid|bds|twice|two times)\b/, times: [MORNING, NIGHT] },
        { is: /\b(hs|bed ?time)\b/, times: [BEDTIME] },
    ].filter((f) => f.is.test(s));
    if (found.length === 1) return plan(found[0].times);
    if (found.length > 1) return ask("How often isn't clear. Choose the times.");

    const named = [
        /\b(morning|mane)\b/.test(s) && MORNING,
        /\b(afternoon|noon)\b/.test(s) && AFTERNOON,
        /\bevening\b/.test(s) && EVENING,
        /\b(night|nocte)\b/.test(s) && NIGHT,
    ].filter((t): t is string => !!t);
    if (named.length) return plan(named);
    if (/\b(od|qd|once|daily|every day)\b/.test(s)) return plan([MORNING]);
    return ask("How often isn't clear. Choose the times.");
}

export function foodFrom(written: string): FoodInstruction | undefined {
    const s = written.toLowerCase().replace(/\./g, "");
    if (/\b(ac|before|empty stomach)\b/.test(s)) return "before_meal";
    if (/\b(pc|after)\b/.test(s)) return "after_meal";
    if (/\bwith\b/.test(s) && !/without/.test(s)) return "with_meal";
    return undefined;
}

/** The number of days, or null when it isn't said. "5/7" is five days. */
export function daysFrom(written: string): number | null {
    const s = written.toLowerCase();
    const [, n, unit] = /(\d{1,3})\s?(\/7|\/52|\/12|days?|d\b|weeks?|wks?|months?)/.exec(s) || [];
    if (!n) return null;
    const each = /^(\/52|w)/.test(unit) ? 7 : /^(\/12|m)/.test(unit) ? 30 : 1;
    const days = Number(n) * each;
    return days > 0 && days <= 730 ? days : null;
}

const LABELS: Record<Field, string> = {
    name: "name", strength: "strength", dose: "amount", frequency: "times", food: "food instruction", duration: "duration",
};

/**
 * One draft for each medicine that was read.
 * @param result - Sarvam's answer, in the shape of PRESCRIPTION_SCHEMA.
 * @param notes  - The same shape, with a confidence for every value.
 */
export function draftsFrom(result: any, notes: any, today: string): Draft[] {
    const lines = Array.isArray(result?.medicines) ? result.medicines.slice(0, MAX_LINES) : [];
    return lines.flatMap((line: any, i: number): Draft[] => {
        const say = (f: Field) => (typeof line?.[f] === "string" || typeof line?.[f] === "number" ? String(line[f]).trim().slice(0, 100) : "");
        const name = say("name");
        if (!name) return [];

        const schedule = planFrom(say("frequency"));
        const days = daysFrom(say("duration"));
        const unsure = (Object.keys(FIELDS) as Field[]).filter((f) => {
            const sure = notes?.medicines?.[i]?.[f]?.confidence;
            return say(f) && typeof sure === "number" && sure < SURE;
        });
        const check = [
            unsure.length ? `Hard to read: ${unsure.map((f) => LABELS[f]).join(", ")}.` : "",
            schedule.check || "",
            say("strength") || say("dose") ? "" : "The prescription doesn't say how much to take.",
        ].filter(Boolean);
        return [{
            name,
            dosage: [say("dose"), say("strength")].filter(Boolean).join(", ").slice(0, 50),
            times: schedule.times,
            everyDay: schedule.everyDay,
            perDose: schedule.perDose,
            endDate: days ? addDays(today, days - 1) : null,
            food: foodFrom(say("food")),
            written: (Object.keys(FIELDS) as Field[]).map(say).filter(Boolean).join(" · "),
            check,
        }];
    });
}
