package com.sahayplus.app;

import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.widget.TextView;

import androidx.activity.EdgeToEdge;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import org.json.JSONObject;

/** The medicine alarm, over the lock screen. One dose at a time; it closes when none is due. */
public class AlarmActivity extends AppCompatActivity {
    static final String TEST = "test";
    private final Runnable again = this::draw;
    private final Speech speech = new Speech();
    private String made = "", said = "";

    @Override protected void attachBaseContext(Context c) { made = Lang.ui(); super.attachBaseContext(Lang.wrap(c)); }

    @Override protected void onCreate(Bundle saved) {
        EdgeToEdge.enable(this, MainActivity.BARS, MainActivity.BARS);
        super.onCreate(saved);
        if (Build.VERSION.SDK_INT < 27) older();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setContentView(R.layout.activity_alarm);
        Ui.show(findViewById(R.id.art), !Ui.large(findViewById(R.id.art))); // the medicine matters more
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.root), (v, in) -> {
            Insets b = in.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(b.left, b.top, b.right, b.bottom);
            return in;
        });
    }
    @SuppressWarnings("deprecation")
    private void older() { getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON); }
    @Override protected void onNewIntent(@NonNull Intent i) { super.onNewIntent(i); setIntent(i); draw(); }
    @Override protected void onStart() { super.onStart(); draw(); }
    @Override protected void onStop() { super.onStop(); Api.main.removeCallbacks(again); speech.stop(this); }

    /** The same screen for a medicine and for a test, which has one button. */
    private void look(boolean test) {
        for (int id : new int[]{R.id.time, R.id.snooze, R.id.dismiss, R.id.hear}) Ui.show(findViewById(id), !test);
        ((TextView) findViewById(R.id.label)).setText(test ? R.string.health_test_works : R.string.medicine_time);
        ((TextView) findViewById(R.id.took)).setText(test ? R.string.health_heard : R.string.took);
        if (!test) return;
        ((TextView) findViewById(R.id.name)).setText(R.string.health_test_title);
        Ui.show(findViewById(R.id.dosage), false);
        Ui.show(findViewById(R.id.about), false);
        View heard = findViewById(R.id.took);
        heard.setOnClickListener(v -> { Alarms.heard(this); finish(); });
    }
    /** Also every few seconds, in case it was taken on a caregiver's phone. */
    private void draw() {
        Api.main.removeCallbacks(again);
        JSONObject m = Alarms.due();
        boolean test = getIntent().getBooleanExtra(TEST, false);
        if (m == null && !test) { finish(); return; }
        if (!made.equals(Lang.ui())) { recreate(); return; }
        look(m == null);
        if (m == null) return; // only a test
        if (test) { Notes.endTest(this); getIntent().removeExtra(TEST); } // a real one goes first
        String dose = Json.str(m, "key");
        ((TextView) findViewById(R.id.time)).setText(Day.clock(Json.str(m, "time")));
        ((TextView) findViewById(R.id.name)).setText(Json.str(m, "name"));
        Ui.text(findViewById(R.id.dosage), Ui.join(Json.str(m, "dosage"), Json.str(m, "food")));
        Ui.text(findViewById(R.id.about), Json.str(m, "about"));
        findViewById(R.id.took).setOnClickListener(v -> { Alarms.take(this, Api.circle(), dose); speech.stop(this); Ui.toast(this, Lang.s(R.string.noted)); draw(); });
        findViewById(R.id.snooze).setOnClickListener(v -> { Alarms.snooze(this, dose); speech.stop(this); draw(); });
        findViewById(R.id.dismiss).setOnClickListener(v -> { Alarms.dismiss(this, dose); speech.stop(this); draw(); });
        findViewById(R.id.hear).setOnClickListener(v -> speech.say(this, m));
        // Once when it starts to ring and once when it's late, after a moment of ringing
        String ring = Alarms.stage(m) + dose;
        if (Speech.on() && !Speech.talking() && !said.equals(ring) && Alarms.stage(m) != Doses.Stage.QUIET) {
            if (said.equals("wait" + ring)) { said = ring; speech.say(this, m); } else said = "wait" + ring;
        }
        Api.main.postDelayed(again, 3_000);
    }
}
