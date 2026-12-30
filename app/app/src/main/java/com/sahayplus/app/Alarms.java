package com.sahayplus.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;

import org.json.JSONObject;

import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Medicine alarms. The receiver's phone rings when a dose is due and reports it when it's late; a caregiver's phone
 * looks a little later, in case the receiver's is off. The server tells every caregiver only once.
 * One system alarm is set at a time, for the next moment something changes. All of this runs on the main thread.
 */
public class Alarms extends BroadcastReceiver {
    private static final String WAKE = "com.sahayplus.app.WAKE", TAKEN = "com.sahayplus.app.TAKEN", SNOOZE = "com.sahayplus.app.SNOOZE";
    static final String CHECK = "com.sahayplus.app.CHECK";
    private static final String TEST = "com.sahayplus.app.TEST", TESTED = "tested";
    static final int TEST_SECONDS = 10;
    private static final String STATE = "alarms";

    /** Shows or stops what's due, reports what's late, and sets the next alarm. `fresh` means today just came from the server. */
    static void update(Context c, boolean fresh) {
        JSONObject home = Api.home();
        if (home == null) { set(c, 0, false); return; }
        long now = System.currentTimeMillis(), next = 0;
        boolean receiver = Api.receiver();
        for (JSONObject circle : Json.list(home, "circles")) {
            if (!Json.str(circle, "status").equals("active")) continue;
            if (receiver || fresh) report(circle, now, receiver ? Doses.LATE : Doses.CHECK);
            next = Doses.sooner(next, now, receiver ? Doses.wake(circle, now, Alarms::quietUntil) : Doses.check(circle, now));
        }
        if (receiver) Notes.medicine(c, due(), now);
        set(c, next, receiver);
    }
    /** The dose the receiver should be reminded of right now, or null. */
    static JSONObject due() {
        return Api.receiver() ? Doses.due(Api.circle(), System.currentTimeMillis(), Alarms::quietUntil) : null;
    }
    static Doses.Stage stage(JSONObject dose) {
        return Doses.stage(System.currentTimeMillis(), Doses.at(dose), quietUntil(Json.str(dose, "key")));
    }

    // ---- Which doses have been snoozed and reported ----
    private static JSONObject state() {
        JSONObject s;
        try { s = new JSONObject(Api.prefs().getString(STATE, "{}")); } catch (org.json.JSONException e) { s = new JSONObject(); }
        // Yesterday's still matter: a snooze may cross midnight
        String since = Day.of(System.currentTimeMillis()).minusDays(1).toString();
        return Json.of("quiet", recent(Json.obj(s, "quiet"), since), "reported", recent(Json.obj(s, "reported"), since));
    }
    private static JSONObject recent(JSONObject byDose, String since) {
        JSONObject out = new JSONObject();
        for (java.util.Iterator<String> i = byDose.keys(); i.hasNext(); ) {
            String key = i.next(), parts[] = Doses.parts(key);
            if (parts.length == 3 && parts[1].compareTo(since) >= 0) Json.put(out, key, byDose.opt(key));
        }
        return out;
    }
    private static long quietUntil(String dose) { return Json.obj(state(), "quiet").optLong(dose); }
    private static void quiet(Context c, String dose, long until) {
        JSONObject s = state();
        Json.put(Json.obj(s, "quiet"), dose, until);
        Api.prefs().edit().putString(STATE, s.toString()).apply();
        update(c, false);
        Api.onChange.run();
    }
    static void snooze(Context c, String dose) { quiet(c, dose, System.currentTimeMillis() + Doses.SNOOZE * Day.MINUTE); }
    /** No more ringing for this one. The dose stays open, so caregivers still hear if it's not taken. */
    static void dismiss(Context c, String dose) { quiet(c, dose, Long.MAX_VALUE); }
    private static void report(JSONObject circle, long now, int after) {
        for (JSONObject d : Doses.late(circle, now, after)) {
            JSONObject s = state(), reported = Json.obj(s, "reported");
            String key = Json.str(d, "key");
            if (reported.optBoolean(key)) continue;
            Json.put(reported, key, true);
            Api.prefs().edit().putString(STATE, s.toString()).apply();
            Outbox.add("missed", Json.str(circle, "id"), "medication_id", Json.str(d, "id"), "date", Json.str(d, "date"), "time", Json.str(d, "time"));
        }
    }
    static void take(Context c, JSONObject circle, String dose) { mark(c, circle, dose, true, false); }
    /** Taken, or not: `undo` makes it due again, otherwise it's skipped on purpose. */
    static void mark(Context c, JSONObject circle, String dose, boolean taken, boolean undo) {
        String[] p = Doses.parts(dose);
        Outbox.add("dose", Json.str(circle, "id"), "medication_id", p[0], "date", p[1], "time", p[2], "taken", taken, "undo", undo);
        update(c, false);
    }

    // ---- The system's alarm clock ----
    private static PendingIntent intent(Context c, String action) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, Alarms.class).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    /** A button on the medicine notification. The request code keeps one dose's button from changing another's. */
    static PendingIntent button(Context c, boolean taken, String dose) {
        Intent i = new Intent(c, Alarms.class).setAction(taken ? TAKEN : SNOOZE).putExtra("dose", dose);
        return PendingIntent.getBroadcast(c, dose.hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    /** False on Android 12 when the person has switched exact alarms off. */
    static boolean exact(Context c) { return Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms(); }
    private static void set(Context c, long at, boolean ring) {
        AlarmManager a = c.getSystemService(AlarmManager.class);
        PendingIntent wake = intent(c, WAKE);
        if (at == 0) a.cancel(wake);
        else if (ring && exact(c)) a.setAlarmClock(new AlarmManager.AlarmClockInfo(at, Notes.open(c, "home")), wake);
        else a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, wake);
    }
    /** For the five minutes someone has to answer "Are you okay?". 0 cancels it. */
    static void setCheck(Context c, long at) {
        AlarmManager a = c.getSystemService(AlarmManager.class);
        PendingIntent over = intent(c, CHECK);
        if (at == 0) a.cancel(over);
        else if (exact(c)) a.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, over);
        else a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, over);
    }
    /** Rings soon, the same way a medicine does: the system's alarm, the sound and the lock screen. */
    static void test(Context c) {
        long at = System.currentTimeMillis() + TEST_SECONDS * 1000L;
        AlarmManager a = c.getSystemService(AlarmManager.class);
        if (exact(c)) a.setAlarmClock(new AlarmManager.AlarmClockInfo(at, Notes.open(c, "home")), intent(c, TEST));
        else a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent(c, TEST));
    }
    /** The person heard the test. About this phone, so it stays after signing out. */
    static void heard(Context c) {
        Notes.endTest(c);
        c.getSharedPreferences("phone", Context.MODE_PRIVATE).edit().putLong(TESTED, System.currentTimeMillis()).apply();
    }
    static long tested() { return Api.app().getSharedPreferences("phone", Context.MODE_PRIVATE).getLong(TESTED, 0); }
    static void clear(Context c) { set(c, 0, false); setCheck(c, 0); }

    @Override public void onReceive(Context c, Intent i) {
        if (!Api.loggedIn()) return;
        String action = String.valueOf(i.getAction()), dose = i.getStringExtra("dose");
        switch (action) {
            case TAKEN:
                if (dose != null && Api.circle() != null) take(c, Api.circle(), dose); else update(c, false);
                break;
            case SNOOZE: if (dose != null) snooze(c, dose); else update(c, false); break;
            case CHECK: Check.over(c); break;
            case TEST: Notes.test(c, Api.receiver()); break;
            default: Check.restore(c); update(c, false); // also after a restart, an update or a new time, which lose or move alarms
        }
        // Whatever is waiting goes out, and today is read again, without holding the system up
        PendingResult wait = goAsync();
        AtomicBoolean done = new AtomicBoolean();
        Runnable finish = () -> { if (!done.getAndSet(true)) wait.finish(); };
        Api.main.postDelayed(finish, 8_000);
        Api.io.execute(() -> {
            try { Api.fetch(Api.HOME); } catch (Api.Failure e) { Log.d("Alarms", "Using the saved copy: " + e.getMessage()); }
            Api.main.post(finish);
        });
    }
}
