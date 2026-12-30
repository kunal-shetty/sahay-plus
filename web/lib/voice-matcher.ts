/**
 * @file voice-matcher.ts
 * @description Intelligent matching engine that parses spoken speech transcripts
 * and maps them to scheduled medications for the care receiver.
 * Handles exact names, partial names, phonetic/fuzzy variations (Levenshtein distance),
 * brand synonyms, time-of-day slots, generic affirmations ("I took it"),
 * and multilingual phrases (Hindi/Hinglish).
 */

import { dosesOf, isOpen } from "@/lib/doses";
import { slotOf, type Dose } from "@/lib/schedule";
import { type Medication, type TimeOfDay } from "@/lib/types";

export interface VoiceMatchResult {
  matchedMed: Medication | null;
  confidence: "high" | "medium" | "low";
  intent: "mark_taken" | "unknown";
  feedbackMessage: string;
}

/**
 * Normalizes text for comparison by removing punctuation and lowercasing.
 */
export function cleanText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()?'"“”]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Computes Levenshtein similarity between two strings (0.0 to 1.0).
 */
export function stringSimilarity(s1: string, s2: string): number {
  const longer = s1.length >= s2.length ? s1 : s2;
  const shorter = s1.length >= s2.length ? s2 : s1;
  if (longer.length === 0) return 1.0;

  const costs: number[] = [];
  for (let i = 0; i <= longer.length; i++) {
    let lastValue = i;
    for (let j = 0; j <= shorter.length; j++) {
      if (i === 0) {
        costs[j] = j;
      } else if (j > 0) {
        let newValue = costs[j - 1];
        if (longer.charAt(i - 1) !== shorter.charAt(j - 1)) {
          newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
        }
        costs[j - 1] = lastValue;
        lastValue = newValue;
      }
    }
    if (i > 0) costs[shorter.length] = lastValue;
  }
  return (longer.length - costs[shorter.length]) / longer.length;
}

/**
 * Hindi and Marathi in Latin letters have no fixed spelling: "bhool", "bhul".
 * This brings the common ones together.
 */
const plain = (text: string) =>
  cleanText(text).replace(/a{2,}/g, "a").replace(/e{2,}|i{2,}/g, "i").replace(/o{2,}|u{2,}/g, "u").replace(/w/g, "v").replace(/jh|zh/g, "z");

/** Parts of the day in English, and in plain() Hindi and Marathi. */
const SLOTS: Record<TimeOfDay, RegExp> = {
  morning: /\b(morning|breakfast|first|subah|savera|savere|sakal\w*|nashta|nashty\w*)\b/,
  afternoon: /\b(afternoon|afternun|lunch|noon|nun|midday|dopahar|dupahar|dupar\w*)\b/,
  evening: /\b(evening|night|tonight|dinner|bedtime|last|sham|sandhyakal\w*|rat|ratri\w*)\b/,
};
const slotSaid = (text: string) =>
  (Object.keys(SLOTS) as TimeOfDay[]).find((s) => SLOTS[s].test(cleanText(text)) || SLOTS[s].test(plain(text)));

/** The dose of a medicine someone named by the part of the day, if they did. */
export function doseSaid(med: Medication, text: string): Dose | undefined {
  const slot = slotSaid(text);
  const said = dosesOf(med).filter((d) => {
    const at = slotOf(d.time);
    return (at === "night" ? "evening" : at) === slot;
  });
  return said.find(isOpen) ?? said[0];
}

/**
 * Common medical brand synonyms and generic drug equivalents.
 */
const DRUG_SYNONYMS: Record<string, string[]> = {
  paracetamol: ["dolo", "calpol", "crocin", "acetaminophen", "tylenol", "panadol", "fever"],
  acetaminophen: ["dolo", "calpol", "crocin", "paracetamol", "tylenol"],
  dolo: ["paracetamol", "crocin", "calpol", "acetaminophen"],
  metformin: ["sugar", "diabetes", "glycomet", "glucophage"],
  aspirin: ["blood thinner", "ecosprin", "disprin"],
  amlodipine: ["bp", "blood pressure", "amlong", "norvasc"],
  telmisartan: ["bp", "blood pressure", "telma"],
  atorvastatin: ["cholesterol", "atorva", "statin"],
  omeprazole: ["gas", "acidity", "omez", "pantoprazole", "pan"],
  pantoprazole: ["gas", "acidity", "pan 40", "pantocid"],
};

/**
 * Common affirmations elders say when confirming they took their pill.
 */
const AFFIRMATIONS = [
  "i took it",
  "took it",
  "taken",
  "i took",
  "done",
  "all done",
  "yes",
  "yeah",
  "yep",
  "haan",
  "hanji",
  "yes i took it",
  "i have taken it",
  "i already took it",
  "already took",
  "had it",
  "i had it",
  "swallowed it",
  "finished",
  "medicine taken",
  "took my medicine",
  "took the pill",
  "took my pill",
  "took my dose",
  "took medication",
  "dawa le li",
  "dawai le li",
  "maine le li",
  "maine le liya",
  "le liya",
  "le li",
  "kha li",
  "dawai kha li",
  "dawa kha li",
  "ho gaya",
  "le liya hai",
];

/**
 * Words that mean the dose was not taken, or that the sentence is about
 * something else (a refill, a plan). A missed "taken" can be corrected with one
 * tap; a false one hides a missed dose from the family, so these always win.
 * cleanText() turns "didn't" into "didn t".
 */
const NOT_TAKEN =
  /\b(not|never|cannot|(?:did|have|has|do|does|could|ca|wo)n ?t|forgot|forget|missed|skip|skipped|later|will take|going to take|need|needs|refill|order|buy|should i|nahi|nahin|bhool)\b/;

/** The same in plain() Hindi and Marathi: not, forgot, will take, need, finished, where, when. */
const NOT_TAKEN_INDIAN =
  /\b(nahi\w*|nhi|mat|nako|bhul\w*|visar\w*|chhut\w*|lunga|lungi|lenge|khaunga|khaungi|lena hai|leni hai|lene hai|khani hai|khana hai|ghe[iy]?in|ghenar\w*|ghya(ych\w*|yla)|chahiye|pahije|havi|mangva\w*|khat[a]?m|samp\w+|kahan|kaha hai|kuthe|kab|kadhi|kaun\w*|kont\w*|kal|udya|bad mein lu\w*)\b/;

/** "I have taken it" in plain() Hindi and Marathi. */
const TAKEN_INDIAN =
  /\b(le|kha|pi) (li|liya|liye|lia|chuk\w+)\b|\b(dava|davai|goli|goliyan) (li|khayi|khai)\b|\b(ho gay[ai]|ghet[a]?l\w+|khall\w+|zal[aie]\w*)\b/;

/**
 * Matches a spoken transcript against the patient's medications.
 */
export function matchMedicationFromTranscript(
  rawTranscript: string,
  medications: Medication[],
  nextMed?: Medication | null
): VoiceMatchResult {
  if (!rawTranscript || !rawTranscript.trim()) {
    return {
      matchedMed: null,
      confidence: "low",
      intent: "unknown",
      feedbackMessage: "No speech detected. Please try speaking again.",
    };
  }

  const cleaned = cleanText(rawTranscript);
  const indian = plain(rawTranscript);
  if (NOT_TAKEN.test(cleaned) || NOT_TAKEN_INDIAN.test(indian)) {
    return {
      matchedMed: null,
      confidence: "high",
      intent: "unknown",
      feedbackMessage: "Nothing was marked as taken.",
    };
  }
  const words = cleaned.split(" ").filter((w) => w.length > 0);
  const untakenMeds = medications.filter((m) => !m.taken);

  // 1. Direct Name & Substring Match
  for (const med of medications) {
    const medClean = cleanText(med.name);
    const medTokens = medClean.split(" ").filter((t) => t.length > 1);

    // Exact substring match (e.g. "dolo" in "i took dolo" or "dolo test 2")
    if (cleaned.includes(medClean) || medClean.includes(cleaned)) {
      return {
        matchedMed: med,
        confidence: "high",
        intent: "mark_taken",
        feedbackMessage: `Matched: ${med.name}`,
      };
    }

    // Match individual significant tokens (e.g. "dolo" matching "dolo test 2")
    for (const token of medTokens) {
      if (token.length >= 3 && (cleaned.includes(token) || words.includes(token))) {
        return {
          matchedMed: med,
          confidence: "high",
          intent: "mark_taken",
          feedbackMessage: `Matched: ${med.name}`,
        };
      }
    }
  }

  // 2. Fuzzy / Phonetic Similarity Match (Catches "dollo", "bolo", "dola" -> "dolo")
  for (const med of medications) {
    const medClean = cleanText(med.name);
    const medTokens = medClean.split(" ").filter((t) => t.length > 1);

    for (const word of words) {
      if (word.length < 3) continue;

      for (const token of medTokens) {
        if (token.length < 3) continue;

        const sim = stringSimilarity(word, token);
        if (sim >= 0.75) {
          return {
            matchedMed: med,
            confidence: "high",
            intent: "mark_taken",
            feedbackMessage: `Matched: ${med.name} (from "${word}")`,
          };
        }
      }
    }
  }

  // 3. Clinical & Brand Synonym Match (e.g. "paracetamol" <-> "dolo")
  for (const med of medications) {
    const medClean = cleanText(med.name);
    for (const [keyDrug, synonyms] of Object.entries(DRUG_SYNONYMS)) {
      const isThisMed = medClean.includes(keyDrug) || synonyms.some((s) => medClean.includes(s));
      if (isThisMed) {
        const spokenMatches =
          cleaned.includes(keyDrug) || synonyms.some((s) => cleaned.includes(s) || words.includes(s));
        if (spokenMatches) {
          return {
            matchedMed: med,
            confidence: "high",
            intent: "mark_taken",
            feedbackMessage: `Matched: ${med.name}`,
          };
        }
      }
    }
  }

  // 4. Time of Day Reference Match
  // e.g. "I took my morning pill", "subah ki dawai"
  const slot = slotSaid(rawTranscript);
  if (slot) {
    const candidate = untakenMeds.find((m) => doseSaid(m, rawTranscript)) || medications.find((m) => doseSaid(m, rawTranscript));
    if (candidate) {
      return {
        matchedMed: candidate,
        confidence: "high",
        intent: "mark_taken",
        feedbackMessage: `Matched ${slot} dose: ${candidate.name}`,
      };
    }
  }

  // 5. Generic Affirmation ("I took it", "Done", "Dawa le li")
  // Whole words only: "ha" is not in "hai".
  const isAffirmation = TAKEN_INDIAN.test(indian) || /^(ha|ho|hoy)( |$)/.test(cleaned) || AFFIRMATIONS.some((aff) => ` ${cleaned} `.includes(` ${aff} `));

  if (isAffirmation) {
    const targetMed = nextMed || untakenMeds[0] || medications[0];
    if (targetMed) {
      return {
        matchedMed: targetMed,
        confidence: "high",
        intent: "mark_taken",
        feedbackMessage: `Confirmed: ${targetMed.name}`,
      };
    }
  }

  // 6. Intent exists ("took", "had", "kha li") but medication name was uncertain
  const hasTakingVerbs = ["took", "taken", "had", "gave", "swallowed", "drank", "done"].some((v) =>
    words.includes(v)
  );

  if (hasTakingVerbs) {
    const fallbackMed = nextMed || untakenMeds[0];
    if (fallbackMed) {
      return {
        matchedMed: fallbackMed,
        confidence: "medium",
        intent: "mark_taken",
        feedbackMessage: `Did you mean ${fallbackMed.name}?`,
      };
    }
  }

  // 7. No match found
  return {
    matchedMed: null,
    confidence: "low",
    intent: "unknown",
    feedbackMessage: `Heard: "${rawTranscript}". Tap your pill below or say the name again.`,
  };
}
