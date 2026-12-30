package com.sahayplus.app;

import android.Manifest;
import android.os.Build;
import android.view.ViewGroup;
import android.widget.TextView;

/** The phone check: what could stop an alarm, one button for each to fix it, and a real test alarm. */
public class HealthScreen extends Screen {
    public HealthScreen() { super(R.layout.screen_health); }
    @Override void ready() {
        tap(R.id.back, () -> host().back());
        tap(R.id.test, () -> { Alarms.test(requireContext()); Ui.toast(requireContext(), Lang.s(R.string.health_test_soon, Alarms.TEST_SECONDS)); });
    }
    @Override public void onResume() { super.onResume(); draw(); } // back from the phone's settings
    @Override void draw() {
        ViewGroup list = find(R.id.list);
        list.removeAllViews();
        int bad = 0;
        for (Health.Item i : Health.look(requireContext())) {
            if (!i.ok) bad++;
            Ui.row(list, i.ok ? R.drawable.ic_check : R.drawable.ic_alert, i.ok ? Ui.Tint.MINT : Ui.Tint.ROSE, i.title, i.ok ? Lang.s(R.string.health_ok) : i.bad, i.ok ? null : Lang.s(R.string.health_fix), () -> fix(i));
        }
        android.content.Intent[] maker = Health.maker();
        if (maker != null) Ui.row(list, R.drawable.ic_settings, Ui.Tint.SUN, Lang.s(R.string.health_maker), Lang.s(Health.vivo() ? R.string.health_vivo : R.string.health_maker_about), Lang.s(R.string.health_open), () -> Health.open(requireContext(), maker));
        this.<TextView>find(R.id.text).setText(bad == 0 ? Lang.s(R.string.health_good) : Lang.s(R.string.health_bad, bad));
        long at = Alarms.tested();
        this.<TextView>find(R.id.tested).setText(at == 0 ? Lang.s(R.string.health_test_about) : Lang.s(R.string.health_tested, Day.when(at)));
    }
    /** The system can ask about notifications itself, once. */
    private void fix(Health.Item i) {
        if (Build.VERSION.SDK_INT < 33 || Notes.allowed(requireContext()) || !i.title.equals(Lang.s(R.string.notifications))) { Health.open(requireContext(), i.fix); return; }
        host().allowNotifications(() -> {
            if (gone()) return;
            if (!Notes.allowed(requireContext()) && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) Health.open(requireContext(), i.fix);
            Alarms.update(requireContext(), false);
            draw();
        });
    }
}
