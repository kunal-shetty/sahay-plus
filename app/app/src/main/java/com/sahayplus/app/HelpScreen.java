package com.sahayplus.app;

import android.view.ViewGroup;
import android.widget.TextView;

import org.json.JSONObject;

/** The SOS: a countdown to take it back, then what really happened to it, and numbers to call. */
public class HelpScreen extends Screen {
    private final Runnable again = () -> { if (!gone()) draw(); };

    public HelpScreen() { super(R.layout.screen_help); }
    @Override void ready() {
        Ui.contacts(this.<ViewGroup>find(R.id.contacts), Api.circle());
        tap(R.id.cancel, () -> { Help.cancel(); host().back(); });
        tap(R.id.now, () -> { Help.send(); draw(); });
        tap(R.id.safe, () -> { Help.safe(); host().back(); });
        tap(R.id.back, () -> host().back());
        tap(R.id.retry, () -> { Help.send(); draw(); });
    }
    @Override void draw() {
        Api.main.removeCallbacks(again);
        JSONObject c = Api.circle(), sos = Json.obj(c, "sos");
        String id = Json.str(sos, "id"), no = Outbox.refused(id);
        boolean counting = Help.counting(), on = !counting && !id.isEmpty() && no == null, waiting = on && Outbox.has(id);
        String title, text;
        if (counting) { title = Lang.s(R.string.sending_in, Help.left()); text = Lang.s(R.string.will_be_told); }
        else if (c == null) { title = Lang.s(R.string.call_for_help); text = Lang.s(R.string.nobody_connected); }
        else if (no != null) { title = Lang.s(R.string.not_sent); text = Lang.s(R.string.not_sent_call, no); }
        else if (waiting) { title = Lang.s(R.string.trying); text = Lang.s(R.string.trying_about); }
        else if (on) { title = Lang.s(R.string.told); text = Lang.s(R.string.told_about, Day.clock(Day.ms(Json.str(sos, "at")))); }
        else { title = Lang.s(R.string.alert_over); text = Lang.s(R.string.alert_over_about); }
        this.<TextView>find(R.id.title).setText(title);
        this.<TextView>find(R.id.text).setText(text);
        Ui.show(find(R.id.cancel), counting);
        Ui.show(find(R.id.now), counting);
        Ui.show(find(R.id.safe), on);
        Ui.show(find(R.id.retry), !counting && !on && c != null);
        Ui.show(find(R.id.back), !counting);
        if (counting) Api.main.postDelayed(again, 250);
    }
}
