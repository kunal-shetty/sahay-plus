package com.sahayplus.app;

import static org.junit.Assert.assertEquals;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Looper;
import android.text.Layout;
import android.view.View;
import android.view.ViewGroup;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.EditText;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.work.Configuration;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import java.io.File;
import java.io.FileOutputStream;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/**
 * Draws the real screens with made-up people, in every language, with normal and with double-size letters.
 * TalkBack must have something to say for everything that can be tapped, and no text may be cut off.
 */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(instrumentedPackages = "com.sahayplus.app", application = ScreensTest.TestApp.class, sdk = 35, qualifiers = "w360dp-h812dp-xhdpi")
public class ScreensTest {
    /** On a phone the background work starts itself before the app does; here it has to be asked. */
    public static class TestApp extends App implements Configuration.Provider {
        @NonNull @Override public Configuration getWorkManagerConfiguration() { return new Configuration.Builder().build(); }
    }
    private static final String DAY = "2027-01-05"; // a Tuesday
    private final List<String> wrong = new ArrayList<>();
    private ActivityController<? extends Activity> open;

    @Before public void setUp() throws Exception {
        // Nothing here may reach the live site.
        for (String s : new String[]{"http", "https"}) { System.setProperty(s + ".proxyHost", "127.0.0.1"); System.setProperty(s + ".proxyPort", "9"); }
        android.os.SystemClock.setCurrentTimeMillis(Day.at(java.time.LocalDate.parse(DAY), "09:05"));
    }
    @After public void tearDown() throws Exception {
        close();
        Api.prefs().edit().clear().commit();
        memory().clear();
        for (String s : new String[]{"http", "https"}) { System.clearProperty(s + ".proxyHost"); System.clearProperty(s + ".proxyPort"); }
    }
    private void close() { if (open != null) { open.pause().stop().destroy(); open = null; } }

    // ---- The checks ----
    @Test public void receiversScreensInEnglish() { receiver("en"); }
    @Test public void receiversScreensInHindi() { receiver("hi"); }
    @Test public void receiversScreensInMarathi() { receiver("mr"); }
    @Test public void caregiversScreens() {
        for (float size : new float[]{1, 2}) {
            look("care", "en", size, false, CareScreen::new);
            look("medicines", "en", size, false, MedicinesScreen::new);
            look("medicine", "en", size, false, () -> MedicineScreen.of("m1"));
            look("messages", "en", size, false, MessagesScreen::new);
            look("more", "en", size, false, MoreScreen::new);
            look("link", "en", size, false, LinkScreen::new);
            look("health", "en", size, false, HealthScreen::new);
        }
        verdict();
    }
    /** One wrong digit rings a stranger, so the number is typed twice. */
    @Test public void aNumberForCallsIsRecognised() {
        for (String s : new String[]{"8888888888", "+91 88888 88888", "088888-88888", "918888888888"}) assertEquals("8888888888", MoreScreen.tenDigits(s));
        for (String s : new String[]{"", "112", "12345 67890", "88888 8888", "+1 415 555 0100"}) assertEquals("", MoreScreen.tenDigits(s));
    }
    /** Half a name on each line could be read as another medicine. */
    @Test public void aLongMedicineNameStaysInOnePiece() {
        android.content.Context c = org.robolectric.RuntimeEnvironment.getApplication();
        TextView t = new TextView(c);
        t.setLayoutParams(new android.view.ViewGroup.LayoutParams(400, -2));
        t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, 100);
        for (String name : new String[]{"Hydrochlorothiazide", "Atorvastatin 10", "Iron"}) {
            Ui.whole(t, name);
            for (int i = 0; i < 3; i++) {
                t.measure(View.MeasureSpec.makeMeasureSpec(400, View.MeasureSpec.EXACTLY), View.MeasureSpec.UNSPECIFIED);
                t.layout(0, 0, 400, t.getMeasuredHeight());
                if (i < 2) Ui.fit(t, 100); // on a screen, every layout does this
            }
            assertEquals(name, name.split(" ").length, t.getLineCount());
        }
        assertEquals(100, t.getTextSize(), 1);
    }
    private void receiver(String lang) {
        for (float size : new float[]{1, 2}) {
            look("receiver", lang, size, true, ReceiverScreen::new);
            look("messages", lang, size, true, MessagesScreen::new);
            look("help", lang, size, true, HelpScreen::new);
            look("health", lang, size, true, HealthScreen::new);
            look("settings", lang, size, true, MoreScreen::new);
            look("check", lang, size, true, CheckScreen::new);
            look("intro", lang, size, true, IntroScreen::new);
            look("sign", lang, size, true, SignScreen::new);
            look("consent", lang, size, true, ConsentScreen::new);
            look("alarm", lang, size, true, null);
        }
        verdict();
    }
    private void verdict() { assertEquals("", String.join("\n", wrong)); }

    private void look(String name, String lang, float size, boolean receiver, Supplier<Screen> screen) {
        try {
            close();
            RuntimeEnvironment.setFontScale(size);
            Context app = RuntimeEnvironment.getApplication();
            app.getSharedPreferences("phone", Context.MODE_PRIVATE).edit().putString("language", lang).commit();
            Api.prefs().edit().putString("access", "none").putBoolean("asked", true).commit();
            memory().put(Api.HOME, home(receiver, lang));
            memory().put(Api.messages("c"), messages(receiver));
            if (size == 1) { // a phone that is set up well; the other one shows the warnings
                Shadows.shadowOf((android.app.Application) app).grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS);
                org.robolectric.shadows.ShadowAlarmManager.setCanScheduleExactAlarms(true);
                app.getSystemService(android.media.AudioManager.class).setStreamVolume(android.media.AudioManager.STREAM_ALARM, 5, 0);
            } else Shadows.shadowOf((android.app.Application) app).denyPermissions(android.Manifest.permission.POST_NOTIFICATIONS);
            still("words", null);
            Lang.refresh();
            Activity a;
            if (screen == null) {
                open = Robolectric.buildActivity(AlarmActivity.class, new Intent(app, AlarmActivity.class)).setup();
                a = open.get();
            } else {
                open = Robolectric.buildActivity(MainActivity.class).setup();
                MainActivity m = (MainActivity) open.get();
                a = m;
                m.push(screen.get());
                m.getSupportFragmentManager().executePendingTransactions();
            }
            Shadows.shadowOf(Looper.getMainLooper()).idle();
            View root = a.findViewById(R.id.root);
            View banner = a.findViewById(R.id.banner);
            if (banner != null) banner.setVisibility(View.GONE); // it says we're offline, which is so
            Shadows.shadowOf(Looper.getMainLooper()).idle();
            String where = name + " " + lang + " x" + (int) size;
            check(where, root);
            String file = where.replace(' ', '-') + (receiver ? "" : "-giver");
            View warning = a.findViewById(R.id.notesOff), feel = a.findViewById(R.id.feel);
            if (warning != null && size == 1) warning.setVisibility(View.GONE); // this phone isn't a real one
            Shadows.shadowOf(Looper.getMainLooper()).idle();
            picture(file, root);
            if (feel == null || size > 1) return;
            ((View) a.findViewById(R.id.hero).getParent().getParent()).scrollTo(0, 10_000);
            picture(file + "-below", root);
        } catch (ReflectiveOperationException | java.io.IOException e) { throw new IllegalStateException(e); }
    }

    private void check(String where, View v) {
        if (!v.isShown()) return;
        float dp = v.getResources().getDisplayMetrics().density;
        String what = where + ": " + (v.getId() >>> 24 == 0 || v.getId() == View.NO_ID ? v.getClass().getSimpleName() : v.getResources().getResourceEntryName(v.getId()));
        if (v.isClickable() && !(v instanceof EditText)) {
            String said = said(v);
            if (said.isEmpty()) wrong.add(what + " says nothing");
            if (v.getWidth() < 48 * dp - 1 || v.getHeight() < 48 * dp - 1) wrong.add(what + " is small: " + v.getWidth() / dp + " x " + v.getHeight() / dp);
            AccessibilityNodeInfo node = v.createAccessibilityNodeInfo();
            String kind = String.valueOf(node.getClassName());
            if (!kind.contains("Button") && !v.getClass().getName().contains("BottomNavigation") /* tabs */ && !kind.contains("Chip") && !kind.contains("CompoundButton")) wrong.add(what + " (" + said + ") isn't called a button");
        }
        if (v instanceof TextView && !(v instanceof EditText)) text(what, (TextView) v);
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) check(where, ((ViewGroup) v).getChildAt(i));
    }
    private void text(String what, TextView t) {
        Layout l = t.getLayout();
        CharSequence s = t.getText();
        if (l == null || s.length() == 0) return;
        if (l.getHeight() > t.getHeight() - t.getCompoundPaddingTop() - t.getCompoundPaddingBottom() + 2) wrong.add(what + " is cut off below: " + s);
        for (int i = 0; i < l.getLineCount(); i++) {
            if (l.getEllipsisCount(i) > 0) wrong.add(what + " ends in dots: " + s);
            if (l.getLineMax(i) > t.getWidth() - t.getCompoundPaddingLeft() - t.getCompoundPaddingRight() + 2) wrong.add(what + " is cut off at the side: " + s);
            int end = l.getLineEnd(i);
            if (i + 1 < l.getLineCount() && Character.isLetter(s.charAt(end)) && !Character.isWhitespace(s.charAt(end - 1)) && !"-/@.,+".contains("" + s.charAt(end - 1))) wrong.add(what + " breaks a word: " + s);
        }
    }
    private static String said(View v) {
        if (v.getVisibility() != View.VISIBLE) return "";
        if (v.getContentDescription() != null) return v.getContentDescription().toString();
        if (v instanceof TextView) return ((TextView) v).getText().toString();
        StringBuilder all = new StringBuilder();
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) all.append(said(((ViewGroup) v).getChildAt(i)));
        return all.toString();
    }
    private void picture(String name, View root) throws java.io.IOException {
        String folder = System.getProperty("pictures");
        if (folder == null) return;
        Bitmap b = Bitmap.createBitmap(root.getWidth(), root.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.drawColor(root.getContext().getColor(R.color.bg));
        root.draw(c);
        try (FileOutputStream out = new FileOutputStream(new File(folder, name + ".png"))) { b.compress(Bitmap.CompressFormat.PNG, 100, out); }
    }

    // ---- A family that doesn't exist ----
    private static JSONArray list(Object... all) { JSONArray a = new JSONArray(); for (Object o : all) a.put(o); return a; }
    private static JSONObject medicine(String id, String name, String dosage, String food, String about, int refill, String... times) {
        return Json.of("id", id, "name", name, "dosage", dosage, "times", list((Object[]) times), "weekdays", list(), "start", null, "end", null, "since", new JSONObject(),
                "food", food, "voice", null, "about", about, "refill", refill, "stock", refill, "per_dose", 1, "added", "2026-12-01T00:00:00Z");
    }
    private static JSONObject home(boolean receiver, String lang) {
        boolean hi = !lang.equals("en");
        JSONObject circle = Json.of("id", "c", "access", receiver ? "receiver" : "primary", "status", "active",
                "receiver", Json.of("id", "r", "name", "Shanta Kulkarni"), "primary", Json.of("id", "g", "name", "Meera Kulkarni"),
                "medicines", list(medicine("m1", "Amlodipine", "5 mg", hi ? "खाने के बाद" : "After food", hi ? "ब्लड प्रेशर के लिए" : "For blood pressure", 3, "09:00"),
                        medicine("m2", "Metformin", "500 mg", hi ? "खाने के साथ" : "With food", "", 21, "07:30", "20:00")),
                "logs", list(Json.of("medicine", "m2", "date", DAY, "time", "07:30", "taken", true, "taken_at", DAY + "T02:04:00Z")),
                "wellness", null, "sos", null, "check", null,
                "contacts", list(Json.of("id", "e", "name", "Meera Kulkarni", "relationship", "Daughter", "phone", "12345 67890", "is_primary", true)),
                "unread", 1, "waiting", receiver ? 0 : 1,
                "recent", list(Json.of("id", "t", "type", "medication_taken", "note", "", "medicine", "Metformin", "by", "Shanta Kulkarni", "at", DAY + "T02:04:00Z")));
        return Json.of("date", DAY, "calls", true, "circles", list(circle),
                "user", Json.of("id", receiver ? "r" : "g", "name", receiver ? "Shanta Kulkarni" : "Meera Kulkarni", "role", receiver ? "care_receiver" : "caregiver",
                        "care_code", receiver ? "ABC234" : null, "language", lang, "consent", true, "phone", ""));
    }
    private static JSONObject messages(boolean receiver) {
        return Json.of("messages", list(
                Json.of("id", "2", "from_user_id", "r", "from_name", "Shanta Kulkarni", "from_role", "care_receiver", "text", "नाश्ता हो गया", "translation", receiver ? null : "I have had breakfast", "is_read", true, "created_at", DAY + "T02:10:00Z"),
                Json.of("id", "1", "from_user_id", "g", "from_name", "Meera Kulkarni", "from_role", "caregiver", "text", "Good morning! Did you sleep well?", "translation", null, "is_read", true, "created_at", DAY + "T01:55:00Z")));
    }

    // ---- Into the app's own memory ----
    @SuppressWarnings("unchecked") private static Map<String, JSONObject> memory() throws ReflectiveOperationException {
        Field f = Api.class.getDeclaredField("memory");
        f.setAccessible(true);
        return (Map<String, JSONObject>) f.get(null);
    }
    private static void still(String name, Object value) throws ReflectiveOperationException {
        Field f = Lang.class.getDeclaredField(name);
        f.setAccessible(true);
        f.set(null, value);
    }
}
