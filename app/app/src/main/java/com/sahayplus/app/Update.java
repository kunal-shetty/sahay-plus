package com.sahayplus.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Log;

import org.json.JSONObject;

/** Is there a newer Sahay+ on the website? There's no store to say so. web/public/app.json names the newest one. */
final class Update {
    private static final long EVERY = 12 * 60 * Day.MINUTE;
    private static SharedPreferences phone(Context c) { return c.getSharedPreferences("phone", Context.MODE_PRIVATE); }

    /** The newer version's name, or "". */
    static String ready(Context c) { return phone(c).getInt("newest", 0) > BuildConfig.VERSION_CODE ? phone(c).getString("newest_name", "") : ""; }
    /** Asks twice a day at most, and tells the person once for each version. Not for the main thread. */
    static void check(Context c) {
        long now = System.currentTimeMillis();
        if (Math.abs(now - phone(c).getLong("update_asked", 0)) < EVERY) return;
        try {
            JSONObject o = Api.json("GET", "/app.json", null);
            int code = o.optInt("code");
            String name = Json.str(o, "version");
            phone(c).edit().putLong("update_asked", now).putInt("newest", Json.str(o, "url").isEmpty() ? 0 : code).putString("newest_name", name).apply();
            if (!ready(c).isEmpty()) Api.onMain(() -> Notes.update(c, code, name));
        } catch (Api.Failure e) { Log.d("Update", "Asking again later: " + e.getMessage()); }
    }
    static Intent page() { return new Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.API_URL + "/get-app")); }

    private Update() {}
}
