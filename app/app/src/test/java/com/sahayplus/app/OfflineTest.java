package com.sahayplus.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;

public class OfflineTest {
    private static final String DAY = "2026-12-24", NOW = DAY + "T03:00:00Z";
    private JSONObject home, circle;

    @Before public void setUp() {
        JSONObject medicine = Json.of("id", "m", "times", new JSONArray().put("08:00").put("20:00"));
        circle = Json.of("id", "c", "medicines", new JSONArray().put(medicine), "logs", new JSONArray(), "wellness", null, "sos", null, "check", null, "unread", 3);
        home = Json.of("date", "2026-12-24", "circles", new JSONArray().put(circle));
    }
    private void act(String kind, String at, Object... more) {
        JSONObject op = Json.of("id", "op", "kind", kind, "circle", "c", "at", at);
        for (int i = 0; i < more.length; i += 2) Json.put(op, (String) more[i], more[i + 1]);
        Offline.home(home, op);
    }
    private void dose(String date, String time, boolean taken, boolean undo) { act("dose", NOW, "medication_id", "m", "date", date, "time", time, "taken", taken, "undo", undo); }
    private String dose(String date, String time) {
        JSONObject l = Doses.log(circle, "m", date, time);
        return l == null ? "open" : l.optBoolean("taken") ? "taken" : "skipped";
    }

    @Test public void dosesFollowTheServersRules() {
        dose(DAY, "08:00", true, false);
        assertEquals("taken", dose(DAY, "08:00"));
        assertEquals("open", dose(DAY, "20:00"));
        assertEquals(NOW, Json.str(Doses.log(circle, "m", DAY, "08:00"), "taken_at"));
        dose(DAY, "08:00", false, true);
        assertEquals("open", dose(DAY, "08:00"));
        dose(DAY, "08:00", false, true);
        assertEquals("undoing twice is not a skip", "open", dose(DAY, "08:00"));
        dose(DAY, "08:00", false, false);
        assertEquals("skipped", dose(DAY, "08:00"));
        dose(DAY, "08:00", true, false);
        assertEquals("one record for one dose", 1, Json.list(circle, "logs").size());
    }

    @Test public void lastNightsDoseDoesNotCountForToday() {
        dose("2026-12-23", "20:00", true, false);
        act("wellness", "2026-12-23T03:00:00Z", "level", "great");
        assertEquals("taken", dose("2026-12-23", "20:00"));
        assertEquals("open", dose(DAY, "20:00"));
        assertFalse(Json.has(circle, "wellness"));
    }

    @Test public void aDoseThatWaitedSinceAnOlderVersionStillCounts() {
        act("dose", NOW, "medication_id", "m", "taken", true);
        assertEquals("taken", dose(DAY, "08:00"));
    }

    @Test public void aNewDayStartsOpen() {
        dose(DAY, "08:00", true, false);
        act("sos", NOW);
        assertFalse(Offline.today(home, DAY));
        assertTrue(Offline.today(home, "2026-12-25"));
        assertEquals("open", dose("2026-12-25", "08:00"));
        assertTrue("an open SOS stays open", Json.has(circle, "sos"));
    }

    @Test public void helpAndChecks() {
        act("sos", NOW);
        assertEquals("op", Json.str(Json.obj(circle, "sos"), "id"));
        act("safe", NOW);
        assertFalse(Json.has(circle, "sos"));
        act("check", NOW);
        act("check_alert", NOW, "check_id", "op");
        assertEquals("escalating", Json.str(Json.obj(circle, "check"), "status"));
        act("check_ok", NOW, "check_id", "op");
        act("check_alert", NOW, "check_id", "op");
        assertFalse(Json.has(circle, "check"));
        act("read", NOW);
        assertEquals(0, circle.optInt("unread"));
    }

    @Test public void aWaitingMessageIsShownOnce() {
        JSONObject thread = Json.of("messages", new JSONArray().put(Json.of("id", "old", "text", "Hi")));
        JSONObject op = Json.of("id", "new", "kind", "message", "text", "Call me", "at", NOW);
        Offline.messages(thread, op, "me");
        Offline.messages(thread, op, "me");
        assertEquals(2, Json.list(thread, "messages").size());
        assertEquals("Call me", Json.str(Json.list(thread, "messages").get(0), "text"));
    }
}
