package com.sahayplus.app;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import com.google.android.material.dialog.MaterialAlertDialogBuilder;

import org.json.JSONObject;

import java.util.List;

/** Settings for both sides: what the phone needs to be allowed, the care team, contacts, and signing out. */
public class MoreScreen extends Screen {
    private List<JSONObject> team;
    private String of = "";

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

    // ---- What the phone must allow ----
    private void permissions() {
        ViewGroup list = find(R.id.permissions);
        list.removeAllViews();
        android.content.Context c = requireContext();
        boolean receiver = Api.receiver(), notes = Notes.allowed(c);
        Ui.row(list, R.drawable.ic_bell, notes ? Ui.Tint.MINT : Ui.Tint.ROSE, Lang.s(R.string.notifications), Lang.s(notes ? R.string.on : receiver ? R.string.notes_off_receiver : R.string.notes_off_giver), Lang.s(notes ? R.string.sounds : R.string.turn_on), () -> {
            if (notes || Build.VERSION.SDK_INT < 33) settings();
            else host().allowNotifications(() -> {
                if (!Notes.allowed(c) && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) settings(); // the system won't ask again
                Alarms.update(c, false);
                if (!gone()) draw();
            });
        });
        Ui.row(list, R.drawable.ic_message, Ui.Tint.LILAC, Lang.s(receiver ? R.string.language : R.string.language_messages), Lang.name(), Lang.s(R.string.change), () ->
                new MaterialAlertDialogBuilder(c).setTitle(receiver ? R.string.language : R.string.language_messages)
                        .setSingleChoiceItems(Lang.NAMES, java.util.Arrays.asList(Lang.IDS).indexOf(Lang.chosen()), (d, i) -> { d.dismiss(); Lang.choose(Lang.IDS[i]); })
                        .setNegativeButton(R.string.cancel, null).show());
        if (!receiver) return;
        boolean spoken = Speech.on();
        Ui.row(list, R.drawable.ic_mic, spoken ? Ui.Tint.MINT : Ui.Tint.LILAC, Lang.s(R.string.spoken), Lang.s(spoken ? R.string.spoken_on : R.string.off), Lang.s(spoken ? R.string.turn_off : R.string.turn_on), () -> { Speech.turn(!spoken); draw(); });
        if (!Alarms.exact(c)) Ui.row(list, R.drawable.ic_alarm, Ui.Tint.ROSE, Lang.s(R.string.exact), Lang.s(R.string.exact_off), Lang.s(R.string.turn_on), () -> {
            if (Build.VERSION.SDK_INT >= 31) open(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + c.getPackageName())));
        });
        if (!Notes.fullScreen(c)) Ui.row(list, R.drawable.ic_shield, Ui.Tint.ROSE, Lang.s(R.string.full_screen), Lang.s(R.string.full_screen_off), Lang.s(R.string.turn_on), () -> {
            if (Build.VERSION.SDK_INT >= 34) open(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + c.getPackageName())));
        });
        boolean place = Help.mayLocate(c);
        Ui.row(list, R.drawable.ic_pin, Ui.Tint.LILAC, Lang.s(R.string.location), Lang.s(place ? R.string.location_on : R.string.off), place ? null : Lang.s(R.string.turn_on), () ->
                host().allow(() -> { if (!gone()) draw(); }, Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION));
    }
    private void settings() { open(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, requireContext().getPackageName())); }
    private void open(Intent i) {
        try { startActivity(i); } catch (android.content.ActivityNotFoundException e) { Ui.toast(requireContext(), Lang.s(R.string.open_settings)); }
    }
}
