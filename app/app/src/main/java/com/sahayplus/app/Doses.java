package com.sahayplus.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.TreeSet;

/**
 * Which doses a medicine has, when they should ring, and when they count as late. The website's schedule.ts has the same
 * rules. Only sums: Alarms.java does the ringing. A dose is its medicine plus "date", "time", "key", "taken", "skipped" and "taken_at".
 */
final class Doses {
    /** Minutes after its time. LATE, WINDOW and the server's are the same. */
    static final int LATE = 15, CHECK = 30, SNOOZE = 10, WINDOW = 180;
    private static final int RING = 2, RING_LOUD = 5;
    /** How far ahead to look for the next dose, for a medicine that starts later. */
    private static final int AHEAD = 400;
    private static final String[] WEEK = {"Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"};

    /** How a dose asks for attention right now. */
    enum Stage { NONE, QUIET, GENTLE, LOUD }
    /** Until when a dose was told to be quiet, or 0. */
    interface Quiet { long until(String key); }

    // ---- What is planned ----
    /** The times of a day as "08:00", earliest first. */
    static List<String> times(JSONObject medicine) {
        TreeSet<String> out = new TreeSet<>();
        JSONArray a = medicine.optJSONArray("times");
        for (int i = 0; a != null && i < a.length(); i++) out.add(a.optString(i));
        if (out.isEmpty()) out.add(Json.str(medicine, "time").isEmpty() ? "08:00" : Json.str(medicine, "time")); // saved by an older version
        return new ArrayList<>(out);
    }
    /** 1 is Monday, 7 is Sunday. Empty means every day. */
    static List<Integer> weekdays(JSONObject medicine) {
        List<Integer> out = new ArrayList<>();
        JSONArray a = medicine.optJSONArray("weekdays");
        for (int i = 0; a != null && i < a.length(); i++) out.add(a.optInt(i));
        Collections.sort(out);
        return out;
    }
    private static boolean plannedOn(JSONObject medicine, LocalDate day) {
        String start = Json.str(medicine, "start"), end = Json.str(medicine, "end"), date = day.toString();
        if (!start.isEmpty() && date.compareTo(start) < 0 || !end.isEmpty() && date.compareTo(end) > 0) return false;
        List<Integer> days = weekdays(medicine);
        return days.isEmpty() || days.contains(day.getDayOfWeek().getValue());
    }
    static String key(String medicine, String date, String time) { return medicine + "|" + date + "|" + time; }
    /** A key's medicine, date and time. */
    static String[] parts(String key) { return key.split("\\|"); }
    static long at(JSONObject dose) { return Day.at(LocalDate.parse(Json.str(dose, "date")), Json.str(dose, "time")); }
    static boolean open(JSONObject dose) { return !dose.optBoolean("taken") && !dose.optBoolean("skipped"); }
    /** Still asked for. After this it stays open, but it no longer rings. */
    static boolean current(JSONObject dose, long now) { return now < at(dose) + WINDOW * Day.MINUTE; }

    /** What was recorded for one dose, or null. */
    static JSONObject log(JSONObject circle, String medicine, String date, String time) {
        for (JSONObject l : Json.list(circle, "logs"))
            if (Json.str(l, "medicine").equals(medicine) && Json.str(l, "date").equals(date) && Json.str(l, "time").equals(time)) return l;
        return null;
    }
    /** Every dose of a day in order of time: the planned ones, and any recorded for a time that has since changed. */
    static List<JSONObject> on(JSONObject circle, LocalDate day) {
        List<JSONObject> out = new ArrayList<>();
        String date = day.toString();
        for (JSONObject m : Json.list(circle, "medicines")) {
            String id = Json.str(m, "id");
            TreeSet<String> times = new TreeSet<>();
            // One added after its time starts the next time, so nothing is late from the start
            if (plannedOn(m, day)) for (String t : times(m))
                if (Math.max(Day.ms(Json.str(m, "added")), Day.ms(Json.str(Json.obj(m, "since"), t))) <= Day.at(day, t) + Day.MINUTE) times.add(t);
            for (JSONObject l : Json.list(circle, "logs"))
                if (Json.str(l, "medicine").equals(id) && Json.str(l, "date").equals(date)) times.add(Json.str(l, "time"));
            for (String t : times) {
                JSONObject l = log(circle, id, date, t);
                boolean taken = l != null && l.optBoolean("taken");
                out.add(Json.of("id", id, "name", Json.str(m, "name"), "dosage", Json.str(m, "dosage"), "food", Json.str(m, "food"), "about", Json.str(m, "about"), "voice", Json.str(m, "voice"),
                        "date", date, "time", t, "key", key(id, date, t), "taken", taken, "skipped", l != null && !taken, "taken_at", taken ? Json.str(l, "taken_at") : null));
            }
        }
        out.sort(Comparator.comparing(d -> Json.str(d, "time")));
        return out;
    }
    /** What matters now: today's doses, after any of last night's that are still asked for. */
    static List<JSONObject> now(JSONObject circle, long now) {
        LocalDate today = Day.of(now);
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject d : on(circle, today.minusDays(1))) if (open(d) && current(d, now)) out.add(d);
        out.addAll(on(circle, today));
        return out;
    }

    // ---- What to do about it ----
    /** Rings softly on time and after a snooze, louder once it's late, and stays on screen in between. */
    static Stage stage(long now, long at, long quietUntil) {
        if (now < at || now < quietUntil || now >= at + WINDOW * Day.MINUTE) return Stage.NONE;
        long late = at + LATE * Day.MINUTE;
        if (now >= late && now < late + RING_LOUD * Day.MINUTE) return Stage.LOUD;
        if (now < Math.max(at, quietUntil) + RING * Day.MINUTE) return now >= late ? Stage.LOUD : Stage.GENTLE;
        return Stage.QUIET;
    }
    /** The one dose to show now, or null. */
    static JSONObject due(JSONObject circle, long now, Quiet quiet) {
        JSONObject best = null;
        Stage most = Stage.NONE;
        for (JSONObject d : now(circle, now)) {
            if (!open(d)) continue;
            Stage s = stage(now, at(d), quiet.until(Json.str(d, "key")));
            if (s.compareTo(most) > 0) { best = d; most = s; } // the list is in order of time
        }
        return best;
    }
    /** Doses still open this many minutes after their time. */
    static List<JSONObject> late(JSONObject circle, long now, int after) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject d : now(circle, now)) if (open(d) && now >= at(d) + after * Day.MINUTE) out.add(d);
        return out;
    }
    /** The next dose that isn't dealt with, or null. One that was missed hours ago only when nothing else is left today. */
    static JSONObject next(JSONObject circle, long now) {
        JSONObject missed = null;
        for (JSONObject d : now(circle, now)) {
            if (!open(d)) continue;
            if (current(d, now)) return d;
            if (missed == null) missed = d;
        }
        return missed;
    }
    /** The dose someone means: the one they said, or else the closest to now. Null when it isn't planned today. */
    static JSONObject meant(JSONObject circle, String medicine, String date, String time, long now) {
        JSONObject best = null;
        for (JSONObject d : now(circle, now))
            if (Json.str(d, "key").equals(key(medicine, date, time))) return d;
            else if (Json.str(d, "id").equals(medicine) && (best == null || Math.abs(at(d) - now) < Math.abs(at(best) - now))) best = d;
        return best;
    }

    private interface Moments { long next(long best, JSONObject dose, long at); }
    /** The first moment of any open dose, however many days away. 0 when there is none. */
    private static long first(JSONObject circle, long now, Moments moments) {
        LocalDate today = Day.of(now);
        long next = 0;
        for (int i = -1; i <= AHEAD && (i <= 1 || next == 0); i++)
            for (JSONObject d : on(circle, today.plusDays(i))) if (open(d)) next = moments.next(next, d, at(d));
        return next;
    }
    /** The next moment something changes on the receiver's phone. */
    static long wake(JSONObject circle, long now, Quiet quiet) {
        return first(circle, now, (best, d, at) -> {
            long late = at + LATE * Day.MINUTE, end = at + WINDOW * Day.MINUTE, hush = quiet.until(Json.str(d, "key"));
            long next = sooner(best, now, at, at + RING * Day.MINUTE, late, late + RING_LOUD * Day.MINUTE, end);
            return hush > 0 && hush < end ? sooner(next, now, hush, hush + RING * Day.MINUTE) : next;
        });
    }
    /** The next moment a caregiver's phone should look whether a dose was taken. */
    static long check(JSONObject circle, long now) { return first(circle, now, (best, d, at) -> sooner(best, now, at + CHECK * Day.MINUTE)); }
    static long sooner(long best, long now, long... moments) {
        for (long t : moments) if (t > now && (best == 0 || t < best)) best = t;
        return best;
    }

    // ---- In words ----
    /** "8:00 AM and 8:00 PM" */
    static String clocks(JSONObject medicine) {
        List<String> out = new ArrayList<>();
        for (String t : times(medicine)) out.add(Day.clock(t));
        return and(out);
    }
    /** "Mon and Thu until 9 Jan", or nothing when it's every day. */
    static String days(JSONObject medicine, LocalDate today) {
        List<String> names = new ArrayList<>(), out = new ArrayList<>();
        for (int d : weekdays(medicine)) names.add(WEEK[d - 1]);
        String start = Json.str(medicine, "start"), end = Json.str(medicine, "end");
        if (!names.isEmpty()) out.add(and(names));
        if (start.compareTo(today.toString()) > 0) out.add("from " + date(start));
        if (!end.isEmpty()) out.add("until " + date(end));
        return String.join(" ", out);
    }
    /** "9 Jan 2027" */
    static String date(String iso) { return LocalDate.parse(iso).format(DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)); }
    private static String and(List<String> all) {
        int last = all.size() - 1;
        return last < 1 ? String.join("", all) : String.join(", ", all.subList(0, last)) + " and " + all.get(last);
    }

    private Doses() {}
}
