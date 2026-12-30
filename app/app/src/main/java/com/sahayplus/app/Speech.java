package com.sahayplus.app;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.AtomicFile;
import android.util.Log;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Says which medicine to take, on the alarm screen. The recordings are made by the server and kept on the phone, so they
 * work offline; without one, the phone's own voice says it. The alarm itself never needs any of this: it only pauses
 * while something is really being said, and rings on when that ends or fails.
 */
final class Speech {
    private static final AudioAttributes ALARM = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    private static final long LONGEST = 25_000, PAUSE = 15 * Day.MINUTE;
    private static final String FILE = "voice_";
    private static final AtomicBoolean fetching = new AtomicBoolean();
    private static volatile long notBefore;
    private static boolean talking;
    private MediaPlayer player;
    private TextToSpeech phone;
    private Runnable limit;

    static boolean on() { return Api.prefs().getBoolean("spoken", true); }
    static void turn(boolean on) { Api.prefs().edit().putBoolean("spoken", on).apply(); }
    /** The alarm is quiet right now, because this is speaking. Main thread. */
    static boolean talking() { return talking; }

    // ---- Keeping the recordings ----
    private static File file(String id) { return new File(Api.shelf(), FILE + id.replaceAll("\\W", "") + ".mp3"); }
    /** Fetches the ones that are new and deletes the rest. Not for the main thread. */
    static void keep(JSONObject home) {
        if (!Json.str(Json.obj(home, "user"), "role").equals("care_receiver") || !on() || fetching.getAndSet(true)) return;
        try {
            Set<String> wanted = new HashSet<>();
            for (JSONObject c : Json.list(home, "circles")) for (JSONObject m : Json.list(c, "medicines")) {
                String id = Json.str(m, "voice");
                if (id.isEmpty()) continue;
                File f = file(id);
                wanted.add(f.getName());
                if (f.exists() || System.currentTimeMillis() < notBefore) continue;
                try { save(f, Api.download("/api/voice/reminder?medicine=" + Json.str(m, "id"))); }
                catch (Api.Failure e) {
                    notBefore = System.currentTimeMillis() + PAUSE;
                    Log.d("Speech", "No recording yet: " + e.getMessage());
                }
            }
            File[] all = Api.shelf().listFiles((d, name) -> name.startsWith(FILE) && !wanted.contains(name));
            if (all != null) for (File f : all) if (!f.delete()) Log.w("Speech", "Couldn't delete an old recording");
        } finally { fetching.set(false); }
    }
    private static void save(File f, byte[] sound) {
        if (sound.length == 0) return;
        Api.disk.execute(() -> {
            if (!Api.loggedIn()) return;
            AtomicFile a = new AtomicFile(f);
            FileOutputStream out = null;
            try { out = a.startWrite(); out.write(sound); a.finishWrite(out); }
            catch (IOException e) { Log.w("Speech", "Couldn't keep a recording", e); if (out != null) a.failWrite(out); }
        });
    }

    // ---- Speaking. Main thread only ----
    void say(Context c, JSONObject dose) {
        stop(c);
        String id = Json.str(dose, "voice");
        File f = file(id);
        if (id.isEmpty() || !f.exists()) { sayItself(c, dose); return; }
        MediaPlayer p = player = new MediaPlayer();
        try {
            p.setAudioAttributes(ALARM);
            p.setDataSource(f.getPath());
            p.setOnCompletionListener(x -> { if (player == p) stop(c); });
            p.setOnErrorListener((x, what, extra) -> { if (player == p) stop(c); return true; });
            p.prepare();
            begin(c);
            p.start();
        } catch (IOException | RuntimeException e) {
            Log.w("Speech", "A recording doesn't play", e);
            stop(c);
            sayItself(c, dose);
        }
    }
    /** With the phone's own voice, if it has one for this language. */
    private void sayItself(Context c, JSONObject dose) {
        String dosage = Json.str(dose, "dosage"), food = Json.str(dose, "food");
        String text = String.join(" ", Ui.parts(Lang.s(R.string.say_name, Json.str(dose, "name")), dosage.isEmpty() ? "" : Lang.s(R.string.say_dose, dosage), food));
        TextToSpeech[] mine = new TextToSpeech[1];
        mine[0] = phone = new TextToSpeech(c.getApplicationContext(), status -> Api.main.post(() -> {
            TextToSpeech t = mine[0];
            if (t == null || phone != t) return; // stopped meanwhile
            if (status != TextToSpeech.SUCCESS || t.setLanguage(Locale.forLanguageTag(Lang.ui() + "-IN")) < TextToSpeech.LANG_AVAILABLE) { stop(c); return; }
            t.setAudioAttributes(ALARM);
            t.setSpeechRate(0.85f);
            t.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String u) {}
                @Override public void onDone(String u) { end(); }
                @SuppressWarnings("deprecation") @Override public void onError(String u) { end(); }
                private void end() { Api.main.post(() -> { if (phone == t) Speech.this.stop(c); }); }
            });
            begin(c);
            if (t.speak(text, TextToSpeech.QUEUE_FLUSH, new Bundle(), "dose") != TextToSpeech.SUCCESS) stop(c);
        }));
    }
    private void begin(Context c) {
        talking = true;
        Alarms.update(c, false); // the ringing pauses
        limit = () -> stop(c);
        Api.main.postDelayed(limit, LONGEST);
    }
    /** Ends the speech, and lets the alarm ring on if it still should. */
    void stop(Context c) {
        if (limit != null) Api.main.removeCallbacks(limit);
        limit = null;
        if (player != null) { player.release(); player = null; }
        if (phone != null) { phone.shutdown(); phone = null; }
        if (!talking) return;
        talking = false;
        Alarms.update(c, false);
    }
}
