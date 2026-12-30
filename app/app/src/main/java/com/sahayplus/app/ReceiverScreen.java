package com.sahayplus.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.util.List;

/** The care receiver's one screen: the next medicine, how they feel, messages, and help. */
public class ReceiverScreen extends Screen {
    private static final long UNDO = 30_000, EARLY = 60 * 60_000L;
    private final Voice voice = new Voice();
    private String undo = "";
    private final Runnable forgetUndo = () -> { undo = ""; if (!gone()) draw(); };

    public ReceiverScreen() { super(R.layout.screen_receiver); }
    @Override void ready() {
        find(R.id.hero).setClipToOutline(true);
        if (Ui.large(find(R.id.brand))) this.<TextView>find(R.id.brand).setText(""); // Settings needs the room
        Ui.stack(find(R.id.links));
        Ui.stack(find(R.id.feelButtons));
        tap(R.id.sos, () -> { Help.start(); host().push(new HelpScreen()); });
        tap(R.id.messages, () -> host().push(new MessagesScreen()));
        tap(R.id.call, () -> Ui.call(requireContext(), Api.circle()));
        tap(R.id.more, () -> host().push(new MoreScreen()));
        tap(R.id.great, () -> feel("great"));
        tap(R.id.okay, () -> feel("okay"));
        tap(R.id.notGreat, () -> feel("not_great"));
        tap(R.id.newCode, () -> Ui.ask(requireContext(), Lang.s(R.string.new_code_ask), Lang.s(R.string.new_code_about), Lang.s(R.string.new_code_yes), this::renew));
        tap(R.id.share, () -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain")
                .putExtra(Intent.EXTRA_TEXT, Lang.s(R.string.share_text, code())), null)));
        tap(R.id.speak, this::speak);
        tap(R.id.notesOff, () -> host().push(new HealthScreen()));
        tap(R.id.undo, () -> { Alarms.mark(requireContext(), Api.circle(), undo, false, true); forgetUndo.run(); });
    }
    @Override public void onStart() { super.onStart(); Alarms.update(requireContext(), false); }
    @Override public void onStop() { super.onStop(); voice.cancel(); }

    private String code() { return Json.str(Json.obj(Api.home(), "user"), "care_code"); }
    @Override void draw() {
        JSONObject c = Api.circle();
        String name = Json.str(Json.obj(Api.home(), "user"), "name");
        this.<TextView>find(R.id.hello).setText(name.split(" ")[0]);
        this.<TextView>find(R.id.greeting).setText(Ui.greeting());
        Ui.show(find(R.id.notesOff), Health.serious(requireContext()));
        this.<TextView>find(R.id.notesOffText).setText(Notes.allowed(requireContext()) ? R.string.health_banner : R.string.notes_off);
        Ui.show(find(R.id.linkCard), c == null);
        Ui.show(find(R.id.today), c != null);
        this.<TextView>find(R.id.code).setText(code());
        TextView sos = find(R.id.sos);
        sos.setText(Json.has(c, "sos") ? R.string.sos_on : R.string.sos_button);
        if (c == null) { this.<TextView>find(R.id.progress).setText(R.string.connect_you); return; }

        long now = System.currentTimeMillis();
        List<JSONObject> doses = Doses.now(c, now);
        JSONObject due = Alarms.due(), next = due != null ? due : Doses.next(c, now);
        Ui.show(find(R.id.next), next != null);
        int all = doses.size(), done = 0;
        for (JSONObject m : doses) if (m.optBoolean("taken")) done++;
        this.<TextView>find(R.id.progress).setText(next != null ? Lang.s(R.string.progress, done, all) : all > 0 ? Lang.s(R.string.all_done)
                : !Json.list(c, "medicines").isEmpty() ? Lang.s(R.string.none_today) : Lang.s(R.string.none_yet, Json.str(Json.obj(c, "primary"), "name")));
        if (next != null) {
            String at = Day.clock(Json.str(next, "time"));
            this.<TextView>find(R.id.nextLabel).setText(Lang.s(Doses.at(next) > now ? R.string.next_at : Doses.current(next, now) ? R.string.take_now : R.string.not_noted, at));
            this.<TextView>find(R.id.nextName).setText(Json.str(next, "name"));
            Ui.text(find(R.id.nextDosage), Ui.join(Json.str(next, "dosage"), Json.str(next, "food")));
            Ui.text(find(R.id.nextAbout), Json.str(next, "about"));
            tap(R.id.took, () -> offer(next));
        }
        JSONObject taken = Json.byId(Json.list(c, "medicines"), Doses.parts(undo)[0]);
        Ui.show(find(R.id.undoBar), taken != null);
        if (taken != null) this.<TextView>find(R.id.undoText).setText(Lang.s(R.string.taken_name, Json.str(taken, "name")));

        ViewGroup list = find(R.id.list);
        list.removeAllViews();
        for (JSONObject m : doses) {
            // One missed hours ago isn't offered above, but may have been taken after all
            boolean missed = Doses.open(m) && !Doses.current(m, now) && (next == null || !Json.str(m, "key").equals(Json.str(next, "key")));
            String at = Json.str(m, "taken_at");
            String state = m.optBoolean("taken") ? (at.isEmpty() ? Lang.s(R.string.taken) : Lang.s(R.string.taken_at, Day.clock(Day.ms(at)))) : m.optBoolean("skipped") ? Lang.s(R.string.skipped) : Day.clock(Json.str(m, "time"));
            Ui.row(list, m.optBoolean("taken") ? R.drawable.ic_check : R.drawable.ic_pill, m.optBoolean("taken") ? Ui.Tint.MINT : Ui.Tint.LILAC, Json.str(m, "name"), Ui.join(state, Json.str(m, "dosage")), missed ? Lang.s(R.string.took) : null, () -> take(Json.str(m, "key")));
        }
        Ui.show(find(R.id.listTitle), list.getChildCount() > 0);

        String level = Json.str(Json.obj(c, "wellness"), "level");
        Ui.show(find(R.id.feelButtons), level.isEmpty());
        this.<TextView>find(R.id.feelTitle).setText(level.isEmpty() ? Lang.s(R.string.how_feeling) : Lang.s(R.string.caregivers_see, Ui.feeling(level)));
        int unread = c.optInt("unread");
        this.<TextView>find(R.id.messages).setText(unread > 0 ? Lang.s(R.string.messages_new, unread) : Lang.s(R.string.messages));
    }
    /** A dose that isn't due for a while is more likely a slip of the finger, so ask. */
    private void offer(JSONObject m) {
        String name = Json.str(m, "name");
        if (Doses.at(m) - System.currentTimeMillis() < EARLY) take(Json.str(m, "key"));
        else Ui.ask(requireContext(), Lang.s(R.string.already_took, name), Lang.s(R.string.planned_for, Day.clock(Json.str(m, "time"))), Lang.s(R.string.yes_took), () -> take(Json.str(m, "key")));
    }
    private void take(String dose) {
        if (undo.equals(dose)) return;
        undo = dose;
        Alarms.take(requireContext(), Api.circle(), dose);
        Api.main.removeCallbacks(forgetUndo);
        Api.main.postDelayed(forgetUndo, UNDO);
        find(R.id.took).performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        View took = find(R.id.took); // a shaky double tap must not take the next medicine too
        took.setEnabled(false);
        took.postDelayed(() -> took.setEnabled(true), 1_500);
    }
    private void feel(String level) { Outbox.add("wellness", Json.str(Api.circle(), "id"), "level", level); }
    private void renew() {
        View b = find(R.id.newCode);
        b.setEnabled(false);
        Api.run(() -> { Api.json("POST", "/api/care-code/regenerate", Json.of()); return Api.fetch(Api.HOME); }, live(o -> b.setEnabled(true)), oops(b));
    }

    // ---- "I took it", out loud ----
    private void speak() {
        if (ContextCompat.checkSelfPermission(requireContext(), Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            host().allow(() -> {
                if (gone()) return;
                if (ContextCompat.checkSelfPermission(requireContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) speak();
                else Ui.toast(requireContext(), Lang.s(R.string.mic_denied));
            }, Manifest.permission.RECORD_AUDIO);
            return;
        }
        TextView b = find(R.id.speak);
        if (voice.on()) { voice.stop(); return; }
        if (!voice.start(requireContext(), live(f -> {
            b.setText(R.string.checking);
            b.setEnabled(false);
            JSONObject due = Alarms.due(), next = due != null ? due : Doses.next(Api.circle(), System.currentTimeMillis());
            JSONObject with = Json.of("circle", Json.str(Api.circle(), "id"), "next", Json.str(next, "id"));
            Api.run(() -> { try { return Api.form("/api/voice/intake", f, "audio/mp4", with); } finally { Voice.drop(f); } }, live(o -> { rest(b); heard(o); }), e -> { if (!gone()) { rest(b); Ui.toast(requireContext(), e.getMessage()); } });
        }))) { Ui.toast(requireContext(), Lang.s(R.string.mic_busy)); return; }
        b.setText(R.string.listening);
    }
    private void rest(TextView b) { b.setText(R.string.speak); b.setEnabled(true); }
    private void heard(JSONObject o) {
        JSONObject m = Json.obj(o, "medicine");
        String text = Json.str(o, "text").trim();
        if (m.length() == 0) Ui.toast(requireContext(), text.isEmpty() ? Lang.s(R.string.heard_nothing) : Lang.s(R.string.heard, text));
        else {
            JSONObject dose = Doses.meant(Api.circle(), Json.str(m, "id"), Json.str(m, "date"), Json.str(m, "time"), System.currentTimeMillis());
            if (dose == null) Ui.toast(requireContext(), Lang.s(R.string.not_today, Json.str(m, "name")));
            else if (dose.optBoolean("taken")) Ui.toast(requireContext(), Lang.s(R.string.already_noted, Json.str(m, "name")));
            else offer(dose);
        }
    }
}
