package com.sahayplus.app;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import org.json.JSONObject;

/** What Sahay+ keeps and who sees it, in the person's own language. Nothing about health is saved before "I agree". */
public class ConsentScreen extends Screen {
    /** The version of this text. The same as CONSENT_VERSION in web/lib/consent.ts, which has the same words. */
    static final int VERSION = 1;
    private static final int[] TITLES = {R.string.consent_title_1, R.string.consent_title_2, R.string.consent_title_3, R.string.consent_title_4, R.string.consent_title_5};
    private static final int[] TEXTS = {R.string.consent_text_1, R.string.consent_text_2, R.string.consent_text_3, R.string.consent_text_4, R.string.consent_text_5};

    public ConsentScreen() { super(R.layout.screen_consent); }
    /** Signed in, but hasn't agreed. A copy saved by an older app doesn't say, so it doesn't ask. */
    static boolean needed() { return Api.loggedIn() && !Json.obj(Api.home(), "user").optBoolean("consent", true); }

    @Override boolean corners() { return true; }
    @Override void ready() {
        tap(R.id.out, Api::signOut);
        View go = find(R.id.go);
        tap(R.id.go, () -> {
            go.setEnabled(false);
            MainActivity host = host();
            Api.run(() -> {
                Api.json("PATCH", "/api/auth/me", Json.of("consent", VERSION, "language", Lang.chosen()));
                return Api.fetch(Api.HOME);
            }, (JSONObject o) -> { if (!host.isDestroyed()) host.go(host::begin); }, oops(go));
        });
    }
    @Override void draw() {
        ViewGroup languages = find(R.id.languages), points = find(R.id.points);
        Ui.languages(languages);
        this.<TextView>find(R.id.title).setText(Lang.mine(R.string.consent_title));
        this.<TextView>find(R.id.text).setText(Lang.mine(R.string.consent_intro));
        this.<TextView>find(R.id.go).setText(Lang.mine(R.string.consent_agree));
        this.<TextView>find(R.id.out).setText(Lang.mine(R.string.consent_leave));
        points.removeAllViews();
        for (int i = 0; i < TITLES.length; i++) {
            View v = LayoutInflater.from(requireContext()).inflate(R.layout.point, points, false);
            v.<TextView>findViewById(R.id.title).setText(Lang.mine(TITLES[i]));
            v.<TextView>findViewById(R.id.text).setText(Lang.mine(TEXTS[i]));
            points.addView(v);
        }
    }
}
