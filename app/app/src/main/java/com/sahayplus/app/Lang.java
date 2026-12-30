package com.sahayplus.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.util.Log;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * The language someone chose, on this phone and in their account. A receiver's whole app follows it. A caregiver's app
 * stays in English, and the choice is for the messages they read. Medicine names and doses are never translated.
 */
final class Lang {
    static final String[] IDS = {"en", "hi", "mr"}, NAMES = {"English", "हिन्दी", "मराठी"};
    private static final List<String> KNOWN = Arrays.asList(IDS);
    /** NEW is set until the server knows. */
    private static final String CHOSEN = "language", NEW = "language_new";
    private static volatile String ui = "en";
    private static Context app;
    private static volatile Context words;

    static void start(Context c) { app = c; refresh(); }
    /** What the app is in right now. */
    static String ui() { return ui; }
    static String s(int id, Object... with) { return words.getString(id, with); }
    /** In the language they chose, even where a caregiver's app stays in English. */
    static String mine(int id) { return in(app, chosen()).getString(id); }
    static Context wrap(Context c) { return in(c, ui); }
    private static Context in(Context c, String lang) {
        Configuration conf = new Configuration(c.getResources().getConfiguration());
        conf.setLocale(Locale.forLanguageTag(lang + "-IN"));
        return c.createConfigurationContext(conf);
    }

    /** Kept when someone signs out, so it's outside Api.prefs(). */
    private static SharedPreferences phone() { return app.getSharedPreferences("phone", Context.MODE_PRIVATE); }
    static String chosen() {
        String system = Locale.getDefault().getLanguage();
        return phone().getString(CHOSEN, KNOWN.contains(system) ? system : "en");
    }
    static String name() { return NAMES[KNOWN.indexOf(chosen())]; }
    static void choose(String id) {
        phone().edit().putString(CHOSEN, id).putBoolean(NEW, true).apply();
        refresh();
        Api.onChange.run();
        if (Api.loggedIn()) Api.get(Api.HOME, o -> {}, e -> Log.d("Lang", "The server hears about it later: " + e.getMessage()));
    }
    /** Follows a change of language or of person. */
    static void refresh() {
        String now = Api.loggedIn() && Api.home() != null && !Api.receiver() ? "en" : chosen();
        if (now.equals(ui) && words != null) return;
        ui = now;
        words = wrap(app);
        Notes.channels(app);
    }

    /** Tells the server about a choice it doesn't know yet. Not for the main thread. */
    static void tell() throws Api.Failure {
        if (!phone().getBoolean(NEW, false)) return;
        String id = chosen();
        try { Api.json("PATCH", "/api/auth/me", Json.of("language", id)); }
        catch (Api.Failure e) {
            if (e.status == 0 || e.status == 401) throw e;
            Log.w("Lang", "Not saved yet: " + e.getMessage());
            return;
        }
        if (id.equals(chosen())) phone().edit().putBoolean(NEW, false).apply();
    }
    /** Takes over the account's language, chosen on another phone, unless this phone has a newer choice. */
    static void adopt(String id) {
        if (KNOWN.contains(id) && !phone().getBoolean(NEW, false)) phone().edit().putString(CHOSEN, id).apply();
        refresh();
    }

    // ---- The server explains problems in English ----
    static String problem(int status, String message, String path) {
        if (ui.equals("en")) return message;
        switch (status) {
            case 401: return s(path.equals("/api/auth/session") ? R.string.wrong_password : R.string.please_sign_in);
            case 403: return s(path.equals("/api/auth/me") ? R.string.password_wrong : R.string.went_wrong);
            case 409: return path.equals("/api/auth/register") ? s(R.string.account_exists) : s(R.string.went_wrong);
            case 429: return s(R.string.too_many);
            default: return s(R.string.went_wrong);
        }
    }
    static String refusal(String message) { return ui.equals("en") ? message : s(R.string.refused); }

    private Lang() {}
}
