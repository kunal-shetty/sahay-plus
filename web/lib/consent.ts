/**
 * @file consent.ts
 * @description What people agree to before Sahay+ keeps anything about their
 * health, in their own language.  The Android app shows the same words
 * (consent_* in res/values*).  Raise the version when the meaning changes.
 */

import type { Lang } from "./language";

export const CONSENT_VERSION = 1;

interface Words {
    title: string;
    intro: string;
    points: { title: string; text: string }[];
    agree: string;
    leave: string;
}

export const consentText: Record<Lang, Words> = {
    en: {
        title: "Your information",
        intro: "Please read this first. Nothing about anyone's health is saved until you agree.",
        points: [
            {
                title: "What Sahay+ keeps",
                text: "Your name, email and phone number if you add it, medicines and when they were taken, how someone feels, notes, messages, contacts and SOS alerts. An SOS includes the place only if you allow it.",
            },
            { title: "Who sees it", text: "The person taking the medicines and the caregivers in their care circle. We don't sell it or use it for ads." },
            {
                title: "Companies that help",
                text: "Supabase stores it, Vercel runs the website and Google delivers notifications. Sarvam AI turns speech into text and text into speech, translates messages, makes backup phone calls and reads photos of prescriptions. It may keep those photos for up to 45 days.",
            },
            { title: "You can change your mind", text: "Download your data or delete your account at any time in Settings." },
            { title: "Not a doctor", text: "Sahay+ reminds and informs. It gives no medical advice. In an emergency, call 112." },
        ],
        agree: "I agree",
        leave: "Not now, sign out",
    },
    hi: {
        title: "आपकी जानकारी",
        intro: "कृपया पहले इसे पढ़ें। आपकी सहमति से पहले किसी की सेहत की कोई जानकारी सेव नहीं होती।",
        points: [
            {
                title: "Sahay+ क्या रखता है",
                text: "आपका नाम, ईमेल और फ़ोन नंबर (अगर आप दें), दवाएँ और वे कब ली गईं, तबीयत कैसी है, नोट, संदेश, संपर्क और SOS। SOS के साथ जगह तभी जाती है जब आप इजाज़त दें।",
            },
            { title: "इसे कौन देखता है", text: "दवा लेने वाले व्यक्ति और उनकी देखभाल करने वाले लोग। हम इसे बेचते नहीं और विज्ञापन के लिए इस्तेमाल नहीं करते।" },
            {
                title: "मदद करने वाली कंपनियाँ",
                text: "Supabase जानकारी रखता है, Vercel वेबसाइट चलाता है और Google सूचनाएँ पहुँचाता है। Sarvam AI आवाज़ को लिखाई में और लिखाई को आवाज़ में बदलता है, संदेशों का अनुवाद करता है, ज़रूरत पड़ने पर फ़ोन करता है और दवा की पर्ची की फ़ोटो पढ़ता है। वह ये फ़ोटो 45 दिन तक रख सकता है।",
            },
            { title: "आप अपना मन बदल सकते हैं", text: "सेटिंग्स में कभी भी अपनी जानकारी डाउनलोड करें या खाता हटाएँ।" },
            { title: "यह डॉक्टर नहीं है", text: "Sahay+ याद दिलाता है और खबर देता है। यह इलाज की सलाह नहीं देता। आपात स्थिति में 112 पर कॉल करें।" },
        ],
        agree: "मैं सहमत हूँ",
        leave: "अभी नहीं, साइन आउट करें",
    },
    mr: {
        title: "तुमची माहिती",
        intro: "कृपया आधी हे वाचा. तुम्ही संमती देईपर्यंत कोणाच्याही आरोग्याची माहिती सेव्ह होत नाही.",
        points: [
            {
                title: "Sahay+ काय ठेवते",
                text: "तुमचे नाव, ईमेल आणि फोन नंबर (तुम्ही दिल्यास), औषधे आणि ती कधी घेतली, तब्येत कशी आहे, नोंदी, संदेश, संपर्क आणि SOS. तुम्ही परवानगी दिली तरच SOS सोबत ठिकाण पाठवले जाते.",
            },
            { title: "हे कोण पाहते", text: "औषधे घेणारी व्यक्ती आणि त्यांची काळजी घेणारे लोक. आम्ही ही माहिती विकत नाही आणि जाहिरातींसाठी वापरत नाही." },
            {
                title: "मदत करणाऱ्या कंपन्या",
                text: "Supabase माहिती साठवते, Vercel वेबसाइट चालवते आणि Google सूचना पोहोचवते. Sarvam AI आवाजाचे लिखाणात आणि लिखाणाचे आवाजात रूपांतर करते, संदेशांचे भाषांतर करते, गरज पडल्यास फोन करते आणि औषधाच्या चिठ्ठीचा फोटो वाचते. ते हे फोटो 45 दिवसांपर्यंत ठेवू शकते.",
            },
            { title: "तुम्ही निर्णय बदलू शकता", text: "सेटिंग्जमध्ये कधीही तुमची माहिती डाउनलोड करा किंवा खाते हटवा." },
            { title: "हे डॉक्टर नाही", text: "Sahay+ आठवण करून देते आणि माहिती देते. ते वैद्यकीय सल्ला देत नाही. आणीबाणीत 112 वर कॉल करा." },
        ],
        agree: "मी सहमत आहे",
        leave: "आत्ता नाही, साइन आउट करा",
    },
};
