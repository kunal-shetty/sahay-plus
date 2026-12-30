package com.sahayplus.app;

import android.view.View;
import android.widget.TextView;

import com.google.android.material.button.MaterialButtonToggleGroup;

/** Sign in, or make an account for either side of the care. */
public class SignScreen extends Screen {
    private boolean fresh;

    public SignScreen() { super(R.layout.screen_sign); }
    @Override boolean corners() { return true; }
    @Override void ready() {
        tap(R.id.go, this::send);
        tap(R.id.forgot, this::forgot);
        tap(R.id.swap, () -> { fresh = !fresh; look(); });
        MaterialButtonToggleGroup role = find(R.id.role);
        role.addOnButtonCheckedListener((g, id, on) -> look());
        String as = getArguments() == null ? null : getArguments().getString("role");
        if (as != null) { fresh = true; role.check(as.equals("receiver") ? R.id.isReceiver : R.id.isCaregiver); }
        look();
    }
    private void look() {
        Ui.show(find(R.id.fresh), fresh);
        Ui.show(find(R.id.forgot), !fresh);
        this.<TextView>find(R.id.title).setText(fresh ? R.string.create_your_account : R.string.welcome_back);
        this.<TextView>find(R.id.go).setText(fresh ? R.string.create_account : R.string.sign_in);
        this.<TextView>find(R.id.swap).setText(fresh ? R.string.have_account : R.string.create_an_account);
        this.<TextView>find(R.id.explain).setText(receiver() ? R.string.explain_receiver : R.string.explain_giver);
    }
    private boolean receiver() { return this.<MaterialButtonToggleGroup>find(R.id.role).getCheckedButtonId() == R.id.isReceiver; }
    private String value(int id) { return this.<TextView>find(id).getText().toString(); }
    /** Emails a link that opens the website, where they choose a new password. */
    private void forgot() {
        String email = value(R.id.email).trim();
        Ui.text(find(R.id.error), email.contains("@") ? "" : Lang.s(R.string.need_email));
        if (!email.contains("@")) return;
        View b = find(R.id.forgot);
        b.setEnabled(false);
        Api.send("POST", "/api/auth/password", Json.of("email", email), live(o -> { b.setEnabled(true); Ui.toast(requireContext(), Lang.s(R.string.forgot_sent)); }), oops(b));
    }
    private void send() {
        String email = value(R.id.email).trim(), password = value(R.id.password), name = value(R.id.name).trim();
        String wrong = fresh && name.isEmpty() ? Lang.s(R.string.need_name) : !email.contains("@") ? Lang.s(R.string.need_email)
                : password.isEmpty() ? Lang.s(R.string.need_password) : fresh && password.length() < 8 ? Lang.s(R.string.short_password) : "";
        TextView error = find(R.id.error);
        Ui.text(error, wrong);
        if (!wrong.isEmpty()) return;
        View go = find(R.id.go);
        go.setEnabled(false);
        MainActivity host = host();
        Api.Ok<org.json.JSONObject> in = o -> { if (!host.isDestroyed()) host.go(host::begin); };
        Api.Err no = e -> { if (!gone()) { go.setEnabled(true); Ui.text(find(R.id.error), e.getMessage()); } };
        if (fresh) Api.register(Json.of("name", name, "email", email, "password", password, "role", receiver() ? "care_receiver" : "caregiver", "language", Lang.chosen()), in, no);
        else Api.login(email, password, in, no);
    }
}
