package com.sahayplus.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

public class DosesTest {
    private static final LocalDate DAY = LocalDate.of(2026, 12, 24);
    private static final String OLD = "2026-11-01T00:00:00+00:00";
    private final Map<String, Long> quiet = new HashMap<>();
    private final Doses.Quiet hush = id -> quiet.getOrDefault(id, 0L);

    private static long at(String hhmm) { return Day.at(DAY, hhmm); }
    private static JSONObject medicine(String id, String time, String added, Object... more) {
        JSONObject m = Json.of("id", id, "name", id, "times", new JSONArray(Arrays.asList(time.split(","))), "added", added);
        for (int i = 0; i < more.length; i += 2) Json.put(m, (String) more[i], more[i + 1]);
        return m;
    }
    private static JSONObject circle(JSONObject... medicines) { return Json.of("id", "c", "medicines", new JSONArray(Arrays.asList(medicines)), "logs", new JSONArray()); }
    private static void record(JSONObject c, String medicine, LocalDate day, String time, boolean taken) {
        c.optJSONArray("logs").put(Json.of("medicine", medicine, "date", day.toString(), "time", time, "taken", taken, "taken_at", null));
    }
    private static String key(String medicine, String time) { return Doses.key(medicine, DAY.toString(), time); }
    private String due(JSONObject c, String now) { return Json.str(Doses.due(c, at(now), hush), "id"); }

    @Test public void usesIndianTimeWhateverThePhoneSays() {
        assertEquals(Day.ms("2026-12-24T02:30:00Z"), at("08:00"));
        assertEquals("2026-12-25", Day.of(Day.ms("2026-12-24T18:30:00Z")).toString());
        assertEquals("8:00 AM", Day.clock("08:00"));
        assertEquals(Day.ms("2026-12-24T02:30:00.123Z"), Day.ms("2026-12-24 02:30:00.123456+00:00"));
        assertEquals(0, Day.ms(""));
    }

    @Test public void ringsOnTimeRestsRingsLouderWhenLateThenGivesUp() {
        long t = at("08:00");
        String[][] expected = {{"07:59", "NONE"}, {"08:00", "GENTLE"}, {"08:02", "QUIET"}, {"08:14", "QUIET"},
                {"08:15", "LOUD"}, {"08:19", "LOUD"}, {"08:20", "QUIET"}, {"10:59", "QUIET"}, {"11:00", "NONE"}};
        for (String[] e : expected) assertEquals(e[0], e[1], Doses.stage(at(e[0]), t, 0).name());
    }

    @Test public void snoozeRingsAgainAndStillCountsAsLate() {
        long t = at("08:00");
        assertEquals(Doses.Stage.NONE, Doses.stage(at("08:09"), t, at("08:11")));
        assertEquals(Doses.Stage.GENTLE, Doses.stage(at("08:11"), t, at("08:11")));
        assertEquals(Doses.Stage.LOUD, Doses.stage(at("08:40"), t, at("08:40")));
        assertEquals(Doses.Stage.NONE, Doses.stage(at("09:00"), t, Long.MAX_VALUE));
        JSONObject c = circle(medicine("a", "08:00", OLD));
        quiet.put(key("a", "08:00"), Long.MAX_VALUE);
        assertEquals("a", Json.str(Doses.late(c, at("08:15"), Doses.LATE).get(0), "id"));
    }

    @Test public void showsOneMedicineAtATime() {
        JSONObject c = circle(medicine("a", "08:00", OLD), medicine("b", "08:00", OLD), medicine("later", "13:00", OLD));
        assertEquals("a", due(c, "08:00"));
        record(c, "a", DAY, "08:00", true);
        assertEquals("b", due(c, "08:00"));
        record(c, "b", DAY, "08:00", false);
        assertEquals("", due(c, "08:01"));
        assertEquals("later", Json.str(Doses.next(c, at("08:01")), "id"));
        record(c, "later", DAY, "13:00", true);
        assertNull(Doses.next(c, at("08:01")));
    }

    @Test public void aRingingMedicineGoesBeforeAQuietOne() {
        assertEquals("noon", due(circle(medicine("missed", "11:00", OLD), medicine("noon", "13:00", OLD)), "13:00"));
    }

    @Test public void aMedicineAddedAfterItsTimeStartsTomorrow() {
        JSONObject c = circle(medicine("new", "08:00", "2026-12-24T04:00:00+00:00")); // 09:30
        assertEquals("", due(c, "09:31"));
        assertTrue(Doses.late(c, at("09:31"), 15).isEmpty());
        assertEquals(Day.at(DAY.plusDays(1), "08:00"), Doses.wake(c, at("09:31"), hush));
    }

    @Test public void wakesForEveryChangeAndForTomorrow() {
        JSONObject c = circle(medicine("a", "08:00", OLD));
        String[] steps = {"07:00", "08:00", "08:02", "08:15", "08:20", "11:00"};
        for (int i = 0; i + 1 < steps.length; i++) assertEquals(at(steps[i + 1]), Doses.wake(c, at(steps[i]), hush));
        assertEquals(Day.at(DAY.plusDays(1), "08:00"), Doses.wake(c, at("11:00"), hush));
        quiet.put(key("a", "08:00"), at("08:32"));
        assertEquals(at("08:32"), Doses.wake(c, at("08:22"), hush));
        assertEquals(at("08:34"), Doses.wake(c, at("08:32"), hush));
        record(c, "a", DAY, "08:00", true);
        assertEquals(Day.at(DAY.plusDays(1), "08:00"), Doses.wake(c, at("08:22"), hush));
        assertEquals(0, Doses.wake(circle(), at("08:00"), hush));
    }

    @Test public void everyTimeOfTheDayIsItsOwnDose() {
        JSONObject c = circle(medicine("a", "20:00,08:00", OLD));
        record(c, "a", DAY, "08:00", true);
        assertEquals("", due(c, "08:00"));
        assertEquals("a", due(c, "20:00"));
        assertEquals("20:00", Json.str(Doses.next(c, at("08:01")), "time"));
        quiet.put(key("a", "08:00"), Long.MAX_VALUE);
        assertEquals("the morning's silence is not the evening's", "a", due(c, "20:00"));
    }

    @Test public void aMissedMorningDoesNotStandInFrontOfTheEvening() {
        JSONObject c = circle(medicine("a", "08:00,20:00", OLD));
        assertEquals("08:00", Json.str(Doses.next(c, at("10:59")), "time"));
        assertEquals("20:00", Json.str(Doses.next(c, at("11:00")), "time"));
        assertEquals("20:00", Json.str(Doses.meant(c, "a", "", "", at("19:30")), "time"));
        assertEquals("the one they said", "08:00", Json.str(Doses.meant(c, "a", DAY.toString(), "08:00", at("19:30")), "time"));
        record(c, "a", DAY, "20:00", true);
        assertEquals("08:00", Json.str(Doses.next(c, at("20:01")), "time"));
        assertNull(Doses.meant(c, "other", "", "", at("19:30")));
    }

    @Test public void aNightDoseKeepsItsDayAfterMidnight() {
        JSONObject c = circle(medicine("a", "23:30", OLD));
        long after = Day.at(DAY.plusDays(1), "00:10");
        JSONObject d = Doses.due(c, after, hush);
        assertEquals(key("a", "23:30"), Json.str(d, "key"));
        assertEquals(1, Doses.late(c, after, Doses.LATE).size());
        assertEquals(Day.at(DAY.plusDays(1), "02:30"), Doses.wake(c, after, hush));
        record(c, "a", DAY, "23:30", true);
        assertNull(Doses.due(c, after, hush));
        assertEquals("tonight's is still to come", "2026-12-25", Json.str(Doses.next(c, after), "date"));
        assertNull(Doses.due(circle(medicine("a", "23:30", OLD)), Day.at(DAY.plusDays(1), "02:30"), hush));
    }

    @Test public void onlyOnItsDays() {
        JSONObject c = circle(medicine("a", "08:00", OLD, "weekdays", new JSONArray(Arrays.asList(1, 3)))); // 24 December 2026 is a Thursday
        assertEquals("", due(c, "08:00"));
        assertNull(Doses.next(c, at("08:00")));
        assertEquals("Monday", Day.at(LocalDate.of(2026, 12, 28), "08:00"), Doses.wake(c, at("08:00"), hush));
        JSONObject course = circle(medicine("a", "08:00", OLD, "start", "2027-02-01", "end", "2027-02-02"));
        assertEquals("the alarm is set weeks ahead", Day.at(LocalDate.of(2027, 2, 1), "08:00"), Doses.wake(course, at("08:00"), hush));
        assertEquals(0, Doses.wake(course, Day.at(LocalDate.of(2027, 2, 2), "11:00"), hush));
    }

    @Test public void aTimeAddedLaterStartsTheNextTime() {
        JSONObject c = circle(medicine("a", "08:00,14:00,20:00", OLD, "since", Json.of("14:00", "2026-12-24T09:30:00Z"))); // 15:00
        assertEquals(2, Doses.on(c, DAY).size());
        assertEquals(3, Doses.on(c, DAY.plusDays(1)).size());
    }

    @Test public void saysWhen() {
        JSONObject m = medicine("a", "08:00,14:00,22:30", OLD, "weekdays", new JSONArray(Arrays.asList(4, 1)), "start", "2026-12-28", "end", "2027-01-09");
        assertEquals("8:00 AM, 2:00 PM and 10:30 PM", Doses.clocks(m));
        assertEquals("Mon and Thu from 28 Dec 2026 until 9 Jan 2027", Doses.days(m, DAY));
        assertEquals("", Doses.days(medicine("a", "08:00", OLD), DAY));
        assertEquals("saved by an older version", "9:15 AM", Doses.clocks(Json.of("time", "09:15")));
    }

    @Test public void caregiversLookAfterHalfAnHour() {
        JSONObject c = circle(medicine("a", "08:00", OLD));
        assertEquals(at("08:30"), Doses.check(c, at("08:00")));
        assertEquals(Day.at(DAY.plusDays(1), "08:30"), Doses.check(c, at("08:30")));
        assertTrue(Doses.late(c, at("08:29"), Doses.CHECK).isEmpty());
        assertEquals(1, Doses.late(c, at("08:30"), Doses.CHECK).size());
    }

    @Test public void joltsMeanAFallOnlyWhenHardAndTogether() {
        Jolts j = new Jolts();
        assertFalse(j.feel(0, 0, 0, 9.8f)); // lying still
        assertFalse(j.feel(100, 0, 0, 30));
        assertFalse(j.feel(150, 0, 0, 30)); // the same jolt
        assertFalse(j.feel(400, 0, 0, 30));
        assertTrue(j.feel(800, 0, 0, 30));
        for (int t = 1000; t < 60_000; t += 300) assertFalse(j.feel(t, 0, 0, 30)); // asked already
        Jolts slow = new Jolts();
        for (int t = 0; t < 20_000; t += 1500) assertFalse(slow.feel(t, 0, 0, 30));
    }
}
