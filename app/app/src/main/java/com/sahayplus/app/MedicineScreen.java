package com.sahayplus.app;

import android.os.Bundle;
import android.view.View;
import android.widget.TextView;

import com.google.android.material.chip.Chip;
import com.google.android.material.chip.ChipGroup;
import com.google.android.material.datepicker.MaterialDatePicker;
import com.google.android.material.timepicker.MaterialTimePicker;
import com.google.android.material.timepicker.TimeFormat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.TreeSet;

/** Adds or changes one medicine. */
public class MedicineScreen extends Screen {
    private static final int MOST = 12;
    private final TreeSet<String> times = new TreeSet<>();
    private String start = "", end = "";

    public MedicineScreen() { super(R.layout.screen_medicine); }
    static MedicineScreen of(String id) {
        Bundle b = new Bundle();
        b.putString("id", id);
        MedicineScreen s = new MedicineScreen();
        s.setArguments(b);
        return s;
    }
    private String id() { return requireArguments().getString("id", ""); }
    @Override void ready() {
        JSONObject m = Json.byId(Json.list(Api.circle(), "medicines"), id());
        boolean old = m != null;
        this.<TextView>find(R.id.title).setText(old ? "Edit medicine" : "Add a medicine");
        times.clear();
        if (old) {
            put(R.id.name, Json.str(m, "name"));
            put(R.id.dosage, Json.str(m, "dosage"));
            put(R.id.about, Json.str(m, "about"));
            put(R.id.stock, Json.str(m, "stock"));
            times.addAll(Doses.times(m));
            start = Json.str(m, "start");
            end = Json.str(m, "end");
        } else times.add("08:00");
        put(R.id.perDose, old && !Json.str(m, "per_dose").isEmpty() ? Json.str(m, "per_dose") : "1");
        List<Integer> chosen = old ? Doses.weekdays(m) : new ArrayList<>();
        ChipGroup week = find(R.id.weekdays);
        week.removeAllViews();
        for (DayOfWeek d : DayOfWeek.values()) {
            Chip chip = chip(week, d.getDisplayName(TextStyle.SHORT, Locale.ENGLISH));
            chip.setContentDescription(d.getDisplayName(TextStyle.FULL, Locale.ENGLISH));
            chip.setCheckable(true);
            chip.setChecked(chosen.isEmpty() || chosen.contains(d.getValue()));
        }
        clocks();
        dates();
        tap(R.id.addTime, () -> pick(""));
        tap(R.id.start, () -> pick("First day", start, d -> start = d));
        tap(R.id.end, () -> pick("Last day", end, d -> end = d));
        tap(R.id.save, () -> save(old));
        Ui.show(find(R.id.remove), old);
        tap(R.id.remove, () -> Ui.ask(requireContext(), "Remove this medicine?", "Its alarm stops, and its history goes too.", "Remove", () -> send("DELETE", "/api/medications/" + id(), null)));
        tap(R.id.back, () -> host().back());
    }
    private void put(int field, String s) { this.<TextView>find(field).setText(s); }
    private String value(int field) { return this.<TextView>find(field).getText().toString().trim(); }
    private Chip chip(ChipGroup into, String text) {
        Chip c = new Chip(requireContext());
        c.setText(text);
        c.setTextSize(16);
        into.addView(c);
        return c;
    }

    // ---- When ----
    /** One chip for every time. Tapping it changes the time. */
    private void clocks() {
        ChipGroup group = find(R.id.times);
        group.removeAllViews();
        for (String t : times) {
            Chip c = chip(group, Day.clock(t));
            c.setOnClickListener(v -> pick(t));
            c.setCloseIconVisible(times.size() > 1);
            c.setCloseIconContentDescription("Remove " + Day.clock(t));
            c.setOnCloseIconClickListener(v -> { times.remove(t); clocks(); });
        }
        Ui.show(find(R.id.addTime), times.size() < MOST);
    }
    /** Asks for a time, in place of `old` or as a new one. */
    private void pick(String old) {
        LocalTime t = old.isEmpty() ? LocalTime.of(20, 0) : Day.time(old);
        MaterialTimePicker p = new MaterialTimePicker.Builder().setTimeFormat(TimeFormat.CLOCK_12H).setHour(t.getHour()).setMinute(t.getMinute()).setTitleText("When is it taken?").build();
        p.addOnPositiveButtonClickListener(v -> {
            times.remove(old);
            times.add(LocalTime.of(p.getHour(), p.getMinute()).toString());
            if (!gone()) clocks();
        });
        p.show(getChildFragmentManager(), "time");
    }
    private void dates() {
        put(R.id.start, start.isEmpty() ? "First day: now" : "First day: " + Doses.date(start));
        put(R.id.end, end.isEmpty() ? "Last day: none" : "Last day: " + Doses.date(end));
    }
    /** Asks for a day. The picker counts in UTC. */
    private void pick(String title, String old, Api.Ok<String> then) {
        LocalDate day = old.isEmpty() ? Day.of(System.currentTimeMillis()) : LocalDate.parse(old);
        MaterialDatePicker<Long> p = MaterialDatePicker.Builder.datePicker().setTitleText(title).setNegativeButtonText(old.isEmpty() ? "Cancel" : "No date")
                .setSelection(day.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()).build();
        p.addOnPositiveButtonClickListener(ms -> { then.on(Instant.ofEpochMilli(ms).atZone(ZoneOffset.UTC).toLocalDate().toString()); if (!gone()) dates(); });
        p.addOnNegativeButtonClickListener(v -> { then.on(""); if (!gone()) dates(); });
        p.show(getChildFragmentManager(), "date");
    }

    private void save(boolean old) {
        String name = value(R.id.name), dosage = value(R.id.dosage), stock = value(R.id.stock), perDose = value(R.id.perDose);
        ChipGroup week = find(R.id.weekdays);
        List<Integer> days = new ArrayList<>();
        for (int i = 0; i < week.getChildCount(); i++) if (((Chip) week.getChildAt(i)).isChecked()) days.add(i + 1);
        String wrong = name.isEmpty() || dosage.isEmpty() ? "Please fill in the name and the dose."
                : days.isEmpty() ? "Please choose at least one day."
                : !start.isEmpty() && !end.isEmpty() && end.compareTo(start) < 0 ? "The last day is before the first day." : "";
        if (!wrong.isEmpty()) { Ui.toast(requireContext(), wrong); return; }
        JSONObject m = Json.of("name", name, "dosage", dosage, "times", new JSONArray(times), "weekdays", new JSONArray(days),
                "start_date", start.isEmpty() ? null : start, "end_date", end.isEmpty() ? null : end, "simple_explanation", value(R.id.about),
                "stock", stock.isEmpty() ? null : stock, "per_dose", perDose.isEmpty() ? "1" : perDose);
        if (!old) Json.put(m, "care_relationship_id", Json.str(Api.circle(), "id"));
        send(old ? "PATCH" : "POST", "/api/medications" + (old ? "/" + id() : ""), m);
    }
    /** Changing the list needs a connection, so the receiver's alarms never follow a change that was lost. */
    private void send(String method, String path, JSONObject body) {
        View b = find(R.id.save);
        b.setEnabled(false);
        Api.run(() -> { Api.json(method, path, body); return Api.fetch(Api.HOME); }, live(o -> host().back()), oops(b));
    }
}
