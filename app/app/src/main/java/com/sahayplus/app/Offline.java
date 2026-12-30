package com.sahayplus.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

/** Keeps the saved copies right without the server. The server's answer replaces them when the phone is back online. */
final class Offline {
    /** Moves a saved home on to a new day. Its doses need nothing: each is recorded under its own date. */
    static boolean today(JSONObject home, String today) {
        if (Json.str(home, "date").equals(today)) return false;
        Json.put(home, "date", today);
        for (JSONObject c : Json.list(home, "circles")) Json.put(c, "wellness", null);
        return true;
    }

    /** Does to a saved home what the server will do with this. */
    static void home(JSONObject home, JSONObject op) {
        JSONObject c = Json.byId(Json.list(home, "circles"), Json.str(op, "circle"));
        if (c == null) return;
        String at = Json.str(op, "at"), id = Json.str(op, "id");
        boolean today = Day.of(Day.ms(at)).toString().equals(Json.str(home, "date"));
        switch (Json.str(op, "kind")) {
            case "dose": {
                JSONObject m = Json.byId(Json.list(c, "medicines"), Json.str(op, "medication_id"));
                if (m != null) dose(c, m, op, at);
                break;
            }
            case "wellness": if (today) Json.put(c, "wellness", Json.of("level", Json.str(op, "level"), "note", Json.str(op, "note"), "at", at)); break;
            case "read": Json.put(c, "unread", 0); break;
            case "sos": Json.put(c, "sos", Json.of("id", id, "at", at)); break;
            case "safe": Json.put(c, "sos", null); break;
            case "check": Json.put(c, "check", Json.of("id", id, "status", "pending_check", "at", at)); break;
            case "check_ok": Json.put(c, "check", null); break;
            case "check_alert": if (Json.has(c, "check")) Json.put(Json.obj(c, "check"), "status", "escalating"); break;
            default:
        }
    }
    private static void dose(JSONObject c, JSONObject m, JSONObject op, String at) {
        String id = Json.str(m, "id"), date = Json.str(op, "date"), time = Json.str(op, "time");
        if (date.isEmpty() || time.isEmpty()) { // still waiting from an older version, which knew one dose a day
            date = Day.of(Day.ms(at)).toString();
            time = Doses.times(m).get(0);
        }
        JSONObject before = Doses.log(c, id, date, time);
        List<JSONObject> logs = Json.list(c, "logs");
        logs.remove(before);
        boolean taken = op.optBoolean("taken");
        if (taken || !op.optBoolean("undo") && (before == null || !before.optBoolean("taken")))
            logs.add(Json.of("medicine", id, "date", date, "time", time, "taken", taken, "taken_at", taken ? at : null));
        Json.put(c, "logs", new JSONArray(logs));
    }

    /** Puts a message on top of a saved conversation, newest first like the server's. */
    static void messages(JSONObject thread, JSONObject op, String me) {
        if (!Json.str(op, "kind").equals("message")) return;
        List<JSONObject> all = Json.list(thread, "messages");
        if (Json.byId(all, Json.str(op, "id")) != null) return;
        all.add(0, Json.of("id", Json.str(op, "id"), "from_user_id", me, "text", Json.str(op, "text"), "created_at", Json.str(op, "at")));
        Json.put(thread, "messages", new JSONArray(all));
    }

    private Offline() {}
}
