package com.sahayplus.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.text.TextPaint;
import android.util.TypedValue;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;

import com.google.android.material.dialog.MaterialAlertDialogBuilder;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

final class Ui {
    /** A pastel and the darker shade of it that goes on top. */
    enum Tint {
        MINT(R.color.mint, R.color.mint_ink), LILAC(R.color.lilac, R.color.lilac_ink), SKY(R.color.sky, R.color.sky_ink),
        SUN(R.color.sun, R.color.sun_ink), PEACH(R.color.peach, R.color.peach_ink), ROSE(R.color.rose, R.color.rose_ink);
        final int back, ink;
        Tint(int back, int ink) { this.back = back; this.ink = ink; }
    }
    static final String EMERGENCY = "112";

    static void show(View v, boolean on) { v.setVisibility(on ? View.VISIBLE : View.GONE); }
    /** Sets a text, and hides the view when there's nothing to say. */
    static void text(TextView v, String s) { v.setText(s); show(v, !s.isEmpty()); }
    /** Sets a text whose words must stay whole, such as a medicine's name: a word that doesn't fit gets smaller. */
    static void whole(TextView v, String s) {
        if (v.getTag(R.id.name) == null) {
            float chosen = v.getTextSize();
            v.setTag(R.id.name, chosen);
            v.addOnLayoutChangeListener((x, l, t, r, b, ol, ot, or, ob) -> v.post(() -> fit(v, chosen)));
        }
        v.setText(s);
    }
    static void fit(TextView v, float chosen) {
        int room = v.getWidth() - v.getCompoundPaddingLeft() - v.getCompoundPaddingRight();
        if (room <= 0) return;
        TextPaint p = new TextPaint(v.getPaint());
        p.setTextSize(chosen);
        float widest = 0;
        for (String word : v.getText().toString().split("\\s+")) widest = Math.max(widest, p.measureText(word));
        float size = widest > room ? (float) Math.floor(chosen * room / widest) - 1 : chosen;
        if (Math.abs(size - v.getTextSize()) > .5f) v.setTextSize(TypedValue.COMPLEX_UNIT_PX, size);
    }
    static void toast(Context c, String s) { Toast.makeText(c, s, Toast.LENGTH_LONG).show(); }
    /** The ones that aren't empty. */
    static List<String> parts(String... all) {
        List<String> out = new ArrayList<>();
        for (String s : all) if (s != null && !s.isEmpty()) out.add(s);
        return out;
    }
    /** A number stays on one line with its unit: "4:34 PM", "20 days". */
    static String join(String... all) { return String.join(" · ", parts(all)).replaceAll("(\\d) (?=\\w)", "$1\u00a0").replace("days left", "days\u00a0left"); }
    static void ask(Context c, String title, String text, String yes, Runnable then) {
        new MaterialAlertDialogBuilder(c).setTitle(title).setMessage(text).setPositiveButton(yes, (d, w) -> then.run()).setNegativeButton(R.string.cancel, null).show();
    }
    /** One line of a list: an icon, a title, a line under it, and maybe a button. */
    static View row(ViewGroup into, int icon, Tint tint, String title, String sub, String button, Runnable tap) {
        View v = LayoutInflater.from(into.getContext()).inflate(R.layout.row, into, false);
        ImageView i = v.findViewById(R.id.icon);
        i.setImageResource(icon);
        i.setImageTintList(v.getContext().getColorStateList(tint.ink));
        i.setBackgroundTintList(v.getContext().getColorStateList(tint.back));
        whole(v.findViewById(R.id.title), title);
        text(v.findViewById(R.id.sub), sub);
        Button b = v.findViewById(R.id.button);
        show(b, button != null);
        if (button != null) {
            b.setText(button);
            b.setContentDescription(button + ", " + title);
            b.setOnClickListener(x -> tap.run());
            if (large(v)) { // no room next to the text
                ((ViewGroup) v).removeView(b);
                ((ViewGroup) v.findViewById(R.id.title).getParent()).addView(b);
                b.setMinWidth((int) (56 * v.getResources().getDisplayMetrics().density));
                b.setPadding(0, b.getPaddingTop(), 0, b.getPaddingBottom());
                b.setGravity(android.view.Gravity.START | android.view.Gravity.CENTER_VERTICAL);
            }
        }
        into.addView(v);
        return v;
    }
    static void empty(ViewGroup into, String text) { row(into, R.drawable.ic_heart, Tint.MINT, text, "", null, null); }
    /** A button for each language, in place of what was there. */
    static void languages(ViewGroup into) {
        into.removeAllViews();
        for (int i = 0; i < Lang.IDS.length; i++) {
            String id = Lang.IDS[i];
            TextView b = (TextView) LayoutInflater.from(into.getContext()).inflate(R.layout.quick, into, false);
            b.setText(Lang.NAMES[i]);
            b.setSelected(id.equals(Lang.chosen()));
            if (b.isSelected()) {
                b.setBackgroundTintList(b.getContext().getColorStateList(R.color.main));
                b.setTextColor(b.getContext().getColor(R.color.on_main));
            }
            b.setOnClickListener(v -> Lang.choose(id));
            into.addView(b);
        }
    }
    /** Opens the dialler with the number filled in. The person presses call. */
    static void dial(Context c, String number) {
        try { c.startActivity(new Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", number, null))); }
        catch (android.content.ActivityNotFoundException e) { toast(c, Lang.s(R.string.cannot_call, number)); }
    }
    static void contacts(ViewGroup into, JSONObject circle) {
        for (JSONObject p : Json.list(circle, "contacts"))
            row(into, R.drawable.ic_phone, Tint.SKY, Json.str(p, "name"), join(Json.str(p, "relationship"), Json.str(p, "phone")), Lang.s(R.string.call), () -> dial(into.getContext(), Json.str(p, "phone")));
        row(into, R.drawable.ic_sos, Tint.ROSE, Lang.s(R.string.emergency_services), EMERGENCY, Lang.s(R.string.call), () -> dial(into.getContext(), EMERGENCY));
    }
    /** Has the person chosen large letters in the phone's settings? */
    static boolean large(View v) { return v.getResources().getConfiguration().fontScale > 1.2f; }
    /** Side by side is too narrow for large letters, so then they go under each other. */
    static void stack(LinearLayout cards) {
        if (!large(cards)) return;
        cards.setOrientation(LinearLayout.VERTICAL);
        for (int i = 0; i < cards.getChildCount(); i++) {
            LinearLayout.LayoutParams p = (LinearLayout.LayoutParams) cards.getChildAt(i).getLayoutParams();
            p.width = LinearLayout.LayoutParams.MATCH_PARENT;
            p.weight = 0;
            p.setMarginStart(0);
            if (i > 0) p.topMargin = (int) (12 * cards.getResources().getDisplayMetrics().density);
        }
    }
    static void call(Context c, JSONObject circle) {
        LinearLayout list = new LinearLayout(c);
        list.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (16 * c.getResources().getDisplayMetrics().density);
        list.setPadding(pad, 0, pad, 0);
        contacts(list, circle);
        new MaterialAlertDialogBuilder(c).setTitle(R.string.call_someone).setView(list).setNegativeButton(R.string.close, null).show();
    }
    /** TalkBack calls it a button, whatever it is made of. */
    static void button(View v) {
        if (v instanceof Button || v instanceof android.widget.ImageButton) return;
        v.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(@NonNull View host, @NonNull AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                info.setClassName(Button.class.getName());
            }
        });
    }
    static String greeting() {
        int h = java.time.Instant.ofEpochMilli(System.currentTimeMillis()).atZone(Day.ZONE).getHour();
        return Lang.s(h < 12 ? R.string.good_morning : h < 17 ? R.string.good_afternoon : R.string.good_evening);
    }
    /** Medicines take turns with the colours, so they are easier to tell apart. */
    static Tint tint(int i) { Tint[] t = {Tint.MINT, Tint.LILAC, Tint.PEACH, Tint.SKY}; return t[i % t.length]; }
    static int face(String level) { return level.equals("great") ? R.drawable.face_great : level.equals("not_great") ? R.drawable.face_low : R.drawable.face_okay; }
    static String feeling(String level) { return Lang.s(level.equals("great") ? R.string.feeling_great : level.equals("okay") ? R.string.feeling_okay : R.string.feeling_low); }

    private Ui() {}
}
