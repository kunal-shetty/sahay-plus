/**
 * @file language.ts
 * @description The languages people can choose, and the few sentences the
 * server itself says to a care receiver.  Medicine names and doses are never
 * translated.
 */

import type { FoodInstruction } from "./types";

export type Lang = "en" | "hi" | "mr";

export const LANGUAGES: { id: Lang; name: string }[] = [
    { id: "en", name: "English" },
    { id: "hi", name: "हिन्दी" },
    { id: "mr", name: "मराठी" },
];

export const isLang = (value: unknown): value is Lang => LANGUAGES.some((l) => l.id === value);
export const langOf = (value: unknown): Lang => (isLang(value) ? value : "en");

export const foodText: Record<Lang, Record<FoodInstruction, string>> = {
    en: { before_meal: "Before meal", with_meal: "With food", after_meal: "After meal", anytime: "Any time" },
    hi: { before_meal: "खाने से पहले", with_meal: "खाने के साथ", after_meal: "खाने के बाद", anytime: "कभी भी" },
    mr: { before_meal: "जेवणाआधी", with_meal: "जेवणासोबत", after_meal: "जेवणानंतर", anytime: "कधीही" },
};

/** A caregiver answered the receiver's SOS. */
export const sosAnswered = (name: string): Record<Lang, { title: string; body: string }> => ({
    en: { title: "Your alert was answered", body: `${name} has seen your SOS.` },
    hi: { title: "आपके SOS का जवाब मिला", body: `${name} ने आपका SOS देख लिया है।` },
    mr: { title: "तुमच्या SOS ला उत्तर मिळाले", body: `${name} यांनी तुमचा SOS पाहिला आहे.` },
});

/** Someone else answered the receiver's safety check. */
export const checkAnswered = (name: string): Record<Lang, { title: string; body: string }> => ({
    en: { title: "All is well", body: `${name} answered the safety check.` },
    hi: { title: "सब ठीक है", body: `${name} ने सुरक्षा जाँच का जवाब दे दिया है।` },
    mr: { title: "सर्व ठीक आहे", body: `${name} यांनी सुरक्षा तपासणीला उत्तर दिले आहे.` },
});

/** What the phone says out loud when a dose is due. */
export function reminderText(lang: Lang, med: { name: string; dosage?: string | null; food?: string }): string {
    const dose = med.dosage?.trim();
    const parts = {
        en: [`It's time for your medicine, ${med.name}.`, dose && `Dose: ${dose}.`, med.food && `${med.food}.`],
        hi: [`${med.name} लेने का समय हो गया है।`, dose && `मात्रा: ${dose}।`, med.food && `${med.food}।`],
        mr: [`${med.name} घेण्याची वेळ झाली आहे.`, dose && `मात्रा: ${dose}.`, med.food && `${med.food}.`],
    }[lang];
    return parts.filter(Boolean).join(" ");
}
