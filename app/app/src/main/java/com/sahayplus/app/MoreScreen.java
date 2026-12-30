package com.sahayplus.app;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AlertDialog;

import com.google.android.material.dialog.MaterialAlertDialogBuilder;
import com.google.android.material.textfield.TextInputLayout;

import org.json.JSONObject;

import java.io.IOException;
import java.io.OutputStream;
import java.util.List;

/** Settings for both sides: this phone, the care team, contacts, and the account. */
public class MoreScreen extends Screen {
    private List<JSONObject> team;
    private String of = "";
    private final ActivityResultLauncher<String> place = registerForActivityResult(new ActivityResultContracts.CreateDocument("application/json"), this::save);

    public MoreScreen() { super(R.layout.screen_more); }
    @Override int tab() { return R.id.nav_more; }
    @Override void ready() {
        boolean receiver = Api.receiver();
        Ui.show(find(R.id.back), receiver);
        tap(R.id.back, () -> host().back());
        tap(R.id.out, () -> {
            int left = Outbox.size();
            String alarms = Lang.s(Api.receiver() ? R.string.out_alarms : R.string.out_notes);
            Ui.ask(requireContext(), Lang.s(R.string.sign_out_ask), alarms + (left == 0 ? "" : Lang.s(R.string.out_lost)), Lang.s(R.string.sign_out), Api::signOut);
        });
        Ui.show(find(R.id.link), !receiver);
        tap(R.id.link, () -> host().push(new LinkScreen()));
        tap(R.id.addContact, this::contact);
    }
    @Override public void onResume() { super.onResume(); draw(); } // back from the phone's settings
    @Override void draw() {
        permissions();
        account();
        JSONObject c = Api.circle();
        boolean active = Json.str(c, "status").equals("active"), mine = Json.str(c, "access").equals("primary");
        String id = Json.str(c, "id");
        Ui.show(find(R.id.circle), active);
        if (!active) return;
        if (!id.equals(of)) { of = id; team = null; loadTeam(); }
        team(mine, id);
        ViewGroup contacts = find(R.id.contacts);
        contacts.removeAllViews();
        for (JSONObject p : Json.list(c, "contacts"))
            Ui.row(contacts, R.drawable.ic_phone, Ui.Tint.SKY, Json.str(p, "name"), Ui.join(Json.str(p, "relationship"), Json.str(p, "phone")), mine ? "Remove" : Lang.s(R.string.call), () -> {
                if (!mine) Ui.dial(requireContext(), Json.str(p, "phone"));
                else Ui.ask(requireContext(), "Remove " + Json.str(p, "name") + "?", "They won't be shown when someone needs to call for help.", "Remove",
                        () -> change("DELETE", "/api/emergency-contacts/" + Json.str(p, "id"), null));
            });
        if (contacts.getChildCount() == 0) Ui.empty(contacts, Lang.s(R.string.no_contacts));
        Ui.show(find(R.id.addContact), mine);
    }

    // ---- The care team ----
    private void loadTeam() {
        String id = of;
        Api.run(() -> Json.list(Api.json("GET", "/api/care-relationships/" + id + "/members", null), "members"),
                live(l -> { if (id.equals(of)) { team = l; draw(); } }), orElse(() -> of = ""));
    }
    /** Forgets that the team was asked for, so the next draw tries again. */
    private Api.Err orElse(Runnable r) { return e -> { if (!gone()) r.run(); }; }
    private void team(boolean mine, String circle) {
        ViewGroup list = find(R.id.team);
        list.removeAllViews();
        if (team == null) { Ui.empty(list, Lang.s(R.string.loading)); return; }
        for (JSONObject p : team) {
            String who = Json.str(p, "user_id"), name = Json.str(p, "name"), path = "/api/care-relationships/" + circle + "/members/" + who;
            boolean pending = Json.str(p, "status").equals("pending"), main = Json.str(p, "member_role").equals("primary");
            Ui.row(list, R.drawable.ic_more, pending ? Ui.Tint.SUN : Ui.tint(list.getChildCount()), name, Lang.s(pending ? R.string.wants_to_join : main ? R.string.main_caregiver : R.string.caregiver), !mine || main ? null : pending ? "Answer" : "Change", () -> {
                String[] what = pending ? new String[]{"Approve", "Decline"} : new String[]{"Make main caregiver", "Remove"};
                new MaterialAlertDialogBuilder(requireContext()).setTitle(name).setItems(what, (d, i) -> {
                    if (i == 0) change("PATCH", path, Json.of("action", pending ? "approve" : "make_primary"));
                    else change("DELETE", path, null);
                }).show();
            });
        }
    }
    private void change(String method, String path, JSONObject body) {
        Api.run(() -> { Api.json(method, path, body); return Api.fetch(Api.HOME); }, live(o -> loadTeam()), e -> { if (!gone()) Ui.toast(requireContext(), e.getMessage()); });
    }
    private void contact() {
        View v = LayoutInflater.from(requireContext()).inflate(R.layout.contact, null);
        String circle = Json.str(Api.circle(), "id");
        new MaterialAlertDialogBuilder(requireContext()).setTitle("Emergency contact").setView(v).setNegativeButton("Cancel", null).setPositiveButton("Add", (d, w) -> {
            String name = ((TextView) v.findViewById(R.id.name)).getText().toString().trim(), phone = ((TextView) v.findViewById(R.id.phone)).getText().toString().trim();
            if (name.isEmpty() || phone.isEmpty()) { Ui.toast(requireContext(), "A contact needs a name and a phone number."); return; }
            change("POST", "/api/emergency-contacts", Json.of("care_relationship_id", circle, "name", name, "phone", phone,
                    "relationship", ((TextView) v.findViewById(R.id.relationship)).getText().toString().trim()));
        }).show();
    }

    // ---- This phone ----
    private void permissions() {
        ViewGroup list = find(R.id.permissions);
        list.removeAllViews();
        android.content.Context c = requireContext();
        boolean receiver = Api.receiver();
        String version = Update.ready(c);
        if (!version.isEmpty()) Ui.row(list, R.drawable.ic_alert, Ui.Tint.SUN, Lang.s(R.string.update), Lang.s(R.string.update_about, version), Lang.s(R.string.update_get), () -> Health.open(c, Update.page()));
        int bad = Health.problems(c);
        Ui.row(list, R.drawable.ic_bell, bad == 0 ? Ui.Tint.MINT : Ui.Tint.ROSE, Lang.s(R.string.health), bad == 0 ? Lang.s(R.string.health_ok) : Lang.s(R.string.health_bad, bad), Lang.s(R.string.health_open), () -> host().push(new HealthScreen()));
        Ui.row(list, R.drawable.ic_message, Ui.Tint.LILAC, Lang.s(receiver ? R.string.language : R.string.language_messages), Lang.name(), Lang.s(R.string.change), () ->
                new MaterialAlertDialogBuilder(c).setTitle(receiver ? R.string.language : R.string.language_messages)
                        .setSingleChoiceItems(Lang.NAMES, java.util.Arrays.asList(Lang.IDS).indexOf(Lang.chosen()), (d, i) -> { d.dismiss(); Lang.choose(Lang.IDS[i]); })
                        .setNegativeButton(R.string.cancel, null).show());
        if (!receiver) return;
        boolean spoken = Speech.on();
        Ui.row(list, R.drawable.ic_mic, spoken ? Ui.Tint.MINT : Ui.Tint.LILAC, Lang.s(R.string.spoken), Lang.s(spoken ? R.string.spoken_on : R.string.off), Lang.s(spoken ? R.string.turn_off : R.string.turn_on), () -> { Speech.turn(!spoken); draw(); });
        boolean place = Help.mayLocate(c);
        Ui.row(list, R.drawable.ic_pin, Ui.Tint.LILAC, Lang.s(R.string.location), Lang.s(place ? R.string.location_on : R.string.off), place ? null : Lang.s(R.string.turn_on), () ->
                host().allow(() -> { if (!gone()) draw(); }, Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION));
    }

    // ---- The account ----
    private void account() {
        ViewGroup list = find(R.id.account);
        list.removeAllViews();
        android.content.Context c = requireContext();
        String number = Json.str(Json.obj(Api.home(), "user"), "phone");
        if (!number.isEmpty() || Api.home() != null && Api.home().optBoolean("calls"))
            Ui.row(list, R.drawable.ic_phone, number.isEmpty() ? Ui.Tint.LILAC : Ui.Tint.MINT, Lang.s(R.string.calls), number.isEmpty() ? Lang.s(R.string.off) : number, Lang.s(number.isEmpty() ? R.string.turn_on : R.string.change), () -> calls(number));
        Ui.row(list, R.drawable.ic_share, Ui.Tint.SKY, Lang.s(R.string.data), Lang.s(R.string.data_about), Lang.s(R.string.data_save), () -> {
            try { place.launch("sahay-data.json"); } catch (android.content.ActivityNotFoundException e) { Ui.toast(c, Lang.s(R.string.data_failed)); }
        });
        Ui.row(list, R.drawable.ic_shield, Ui.Tint.MINT, Lang.s(R.string.privacy), Lang.s(R.string.privacy_about), Lang.s(R.string.health_open), () -> Health.open(c, new Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.API_URL + "/privacy"))));
        Ui.row(list, R.drawable.ic_out, Ui.Tint.ROSE, Lang.s(R.string.delete), Lang.s(R.string.delete_about), Lang.s(R.string.delete_yes), () -> {
            View v = LayoutInflater.from(c).inflate(R.layout.ask_password, null);
            new MaterialAlertDialogBuilder(c).setTitle(R.string.delete).setMessage(Api.receiver() ? R.string.delete_receiver : R.string.delete_giver).setView(v)
                    .setNegativeButton(R.string.cancel, null).setPositiveButton(R.string.delete_yes, (d, w) -> {
                        String password = ((TextView) v.findViewById(R.id.password)).getText().toString();
                        if (password.isEmpty()) Ui.toast(c, Lang.s(R.string.need_password));
                        else Api.delete(password, e -> { if (!gone()) Ui.toast(c, e.getMessage()); });
                    }).show();
        });
    }
    /** Their own number for backup calls. Without one, nobody calls them. */
    private void calls(String number) {
        android.content.Context c = requireContext();
        View v = LayoutInflater.from(c).inflate(R.layout.ask_phone, null);
        TextView field = v.findViewById(R.id.phone);
        TextView second = v.findViewById(R.id.again);
        TextInputLayout box = v.findViewById(R.id.phoneBox), secondBox = v.findViewById(R.id.againBox);
        field.setText(number);
        MaterialAlertDialogBuilder b = new MaterialAlertDialogBuilder(c).setTitle(R.string.calls).setMessage(Api.receiver() ? R.string.calls_receiver : R.string.calls_giver).setView(v)
                .setNegativeButton(R.string.cancel, null).setPositiveButton(R.string.calls_save, null);
        if (!number.isEmpty()) b.setNeutralButton(R.string.turn_off, (d, w) -> change("PATCH", "/api/auth/me", Json.of("phone", "")));
        AlertDialog asked = b.show();
        asked.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(x -> { // stays open until both are right
            String one = tenDigits(field.getText()), two = tenDigits(second.getText());
            box.setError(one.isEmpty() ? Lang.s(R.string.calls_wrong) : null);
            secondBox.setError(one.isEmpty() || one.equals(two) ? null : Lang.s(R.string.calls_differ));
            if (one.isEmpty() || !one.equals(two)) return;
            asked.dismiss();
            Ui.ask(c, Lang.s(R.string.calls_mine), Lang.s(R.string.calls_mine_about, "+91 " + one.substring(0, 5) + " " + one.substring(5)), Lang.s(R.string.calls_mine_yes),
                    () -> change("PATCH", "/api/auth/me", Json.of("phone", one, "phone_again", two)));
        });
    }
    /** An Indian mobile number without +91 or 0, or nothing. */
    static String tenDigits(CharSequence typed) {
        String s = typed.toString().replaceAll("[\\s()-]", "");
        return s.matches("(\\+91|91|0)?[6-9]\\d{9}") ? s.substring(s.length() - 10) : "";
    }
    /** Where to put the file, once they have chosen. */
    private void save(Uri to) {
        if (to == null) return;
        android.content.Context c = Api.app();
        Api.run(() -> {
            Outbox.flush();
            byte[] all = Api.download("/api/auth/export");
            try (OutputStream out = c.getContentResolver().openOutputStream(to, "wt")) {
                if (out == null) throw new IOException("No file");
                out.write(all);
            } catch (IOException e) { throw new Api.Failure(-1, Lang.s(R.string.data_failed)); }
            return true;
        }, ok -> Ui.toast(c, Lang.s(R.string.data_saved)), e -> Ui.toast(c, e.getMessage()));
    }
}
