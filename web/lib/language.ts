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

/** The main caregiver left or was replaced, and someone else is it now. */
export const newMainCaregiver = (name: string): Record<Lang, { title: string; body: string }> => ({
    en: { title: "New main caregiver", body: `${name} now manages your medicines.` },
    hi: { title: "नए मुख्य देखभाल करने वाले", body: `अब आपकी दवाएँ ${name} सँभालेंगे।` },
    mr: { title: "नवीन मुख्य काळजीवाहक", body: `आता तुमच्या औषधांची काळजी ${name} घेतील.` },
});

/** The last caregiver left. Nobody would get an SOS, so this must be plain. */
export const noCaregiver = (name: string): Record<Lang, { title: string; body: string }> => ({
    en: { title: "You have no caregiver now", body: `${name} left. No one gets your SOS until someone enters your care code. Your reminders still ring.` },
    hi: { title: "अब आपके साथ कोई देखभाल करने वाला नहीं है", body: `${name} चले गए हैं। जब तक कोई आपका केयर कोड नहीं डालता, आपका SOS किसी को नहीं मिलेगा। दवा के अलार्म बजते रहेंगे।` },
    mr: { title: "आता तुमच्यासोबत कोणीही काळजीवाहक नाही", body: `${name} यांनी Sahay+ सोडले आहे. कोणी तुमचा केअर कोड टाकेपर्यंत तुमचा SOS कोणालाही मिळणार नाही. औषधांचे अलार्म वाजत राहतील.` },
});

/**
 * All that a backup call says.  It rings a number, and anyone may pick up, so it
 * names no medicine.  It never says that help is coming.
 */
export function callText(lang: Lang, call: { kind: "sos" | "dose"; name: string; time?: string }): string {
    const { name } = call;
    if (call.kind === "sos") {
        return {
            en: `Hello. This is an automated call from Sahay Plus. ${name} pressed SOS, and no one has responded yet. Please call ${name} now. Then open Sahay Plus to answer the alert.`,
            hi: `नमस्ते। यह Sahay Plus की ओर से एक ऑटोमैटिक कॉल है। ${name} ने SOS दबाया है और अभी तक किसी ने जवाब नहीं दिया है। कृपया ${name} को अभी फ़ोन करें। फिर Sahay Plus खोलकर अलर्ट का जवाब दें।`,
            mr: `नमस्कार. हा Sahay Plus कडून आलेला ऑटोमॅटिक कॉल आहे. ${name} यांनी SOS दाबले आहे आणि अजून कोणीही उत्तर दिलेले नाही. कृपया ${name} यांना आत्ता फोन करा. मग Sahay Plus उघडून अलर्टला उत्तर द्या.`,
        }[lang];
    }
    const [h, m] = (call.time || "0:00").split(":").map(Number);
    const clock = `${h % 12 || 12}:${String(m).padStart(2, "0")}`;
    const part = h < 4 ? 3 : h < 12 ? 0 : h < 16 ? 1 : h < 20 ? 2 : 3;
    return {
        en: `Hello ${name}. This is an automated call from Sahay Plus. Your ${clock} ${h < 12 ? "AM" : "PM"} medicine is not marked yet. Please open Sahay Plus and check. If you have already taken it, just mark it as taken.`,
        hi: `नमस्ते ${name}। यह Sahay Plus की ओर से एक ऑटोमैटिक कॉल है। आपकी ${["सुबह", "दोपहर", "शाम", "रात"][part]} ${clock} बजे की दवा पर अभी निशान नहीं लगा है। कृपया Sahay Plus खोलकर देखें। अगर आप दवा ले चुके हैं, तो बस "दवा ले ली" दबा दें।`,
        mr: `नमस्कार ${name}. हा Sahay Plus कडून आलेला ऑटोमॅटिक कॉल आहे. तुमच्या ${["सकाळी", "दुपारी", "संध्याकाळी", "रात्री"][part]} ${clock} वाजताच्या औषधाची नोंद अजून झालेली नाही. कृपया Sahay Plus उघडून पाहा. औषध आधीच घेतले असेल, तर फक्त "औषध घेतले" दाबा.`,
    }[lang];
}
