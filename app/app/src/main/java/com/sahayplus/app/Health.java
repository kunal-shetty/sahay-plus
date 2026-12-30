package com.sahayplus.app;

import android.annotation.SuppressLint;
import android.app.ActivityManager;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import java.util.ArrayList;
import java.util.List;

/** Everything on this phone that could stop an alarm or an alert, and the setting that fixes it. */
final class Health {
    /** One thing that was looked at. `fix` lists settings to try, the best first; the app's own page is always the last resort. */
    static final class Item {
        final String title, bad;
        final boolean ok;
        /** Stops alarms for sure, rather than only making them less certain. */
        boolean stops;
        final Intent[] fix;
        Item(int title, int bad, boolean ok, Intent... fix) { this.title = Lang.s(title); this.bad = Lang.s(bad); this.ok = ok; this.fix = fix; }
        Item stops() { stops = true; return this; }
    }

    static List<Item> look(Context c) {
        boolean receiver = Api.receiver();
        Uri me = Uri.parse("package:" + c.getPackageName());
        List<Item> all = new ArrayList<>();
        Intent notes = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName());
        all.add(new Item(R.string.notifications, receiver ? R.string.notes_off_receiver : R.string.notes_off_giver, Notes.allowed(c), notes).stops());
        if (Notes.allowed(c)) {
            String quiet = Notes.quieted(c, receiver);
            Intent channel = quiet == null ? notes : new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, quiet);
            all.add(new Item(R.string.health_sound, R.string.health_sound_off, quiet == null, channel, notes).stops());
        }
        if (receiver) {
            if (Build.VERSION.SDK_INT >= 31) all.add(new Item(R.string.exact, R.string.exact_off, Alarms.exact(c), new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, me)).stops());
            if (Build.VERSION.SDK_INT >= 34) all.add(new Item(R.string.full_screen, R.string.full_screen_off, Notes.fullScreen(c), new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, me)).stops());
        }
        all.add(new Item(R.string.health_volume, R.string.health_volume_off, c.getSystemService(AudioManager.class).getStreamVolume(AudioManager.STREAM_ALARM) > 0, new Intent(Settings.ACTION_SOUND_SETTINGS)).stops());
        // Alarms get through "alarms only" and, as a rule, "priority only". Total silence stops everything.
        boolean silent = c.getSystemService(NotificationManager.class).getCurrentInterruptionFilter() == NotificationManager.INTERRUPTION_FILTER_NONE;
        all.add(new Item(R.string.health_disturb, R.string.health_disturb_on, !silent, new Intent("android.settings.ZEN_MODE_SETTINGS"), new Intent(Settings.ACTION_SOUND_SETTINGS)).stops());
        all.add(new Item(R.string.health_battery, R.string.health_battery_on, unrestricted(c), battery(me), new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)));
        if (Build.VERSION.SDK_INT >= 30)
            all.add(new Item(R.string.health_unused, R.string.health_unused_on, c.getPackageManager().isAutoRevokeWhitelisted(), new Intent(Intent.ACTION_AUTO_REVOKE_PERMISSIONS, me)));
        all.add(new Item(R.string.health_clock, R.string.health_clock_off, Settings.Global.getInt(c.getContentResolver(), Settings.Global.AUTO_TIME, 1) == 1, new Intent(Settings.ACTION_DATE_SETTINGS)));
        return all;
    }
    static int problems(Context c) {
        int n = 0;
        for (Item i : look(c)) if (!i.ok) n++;
        return n;
    }
    /** For the first screen, which only speaks up when an alarm can't be heard. */
    static boolean serious(Context c) {
        for (Item i : look(c)) if (!i.ok && i.stops) return true;
        return false;
    }
    private static boolean unrestricted(Context c) {
        boolean limited = Build.VERSION.SDK_INT >= 28 && c.getSystemService(ActivityManager.class).isBackgroundRestricted();
        return !limited && c.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(c.getPackageName());
    }
    @SuppressLint("BatteryLife") // a medicine alarm is what this is for, and the app isn't on the Play Store
    private static Intent battery(Uri me) { return new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, me); }

    /** Some makers stop apps in ways an app can't see. Null when this phone's maker isn't known for it. */
    static Intent[] maker() {
        switch (Build.MANUFACTURER.toLowerCase(java.util.Locale.ROOT)) {
            case "xiaomi": case "redmi": case "poco": return pages("com.miui.securitycenter/com.miui.permcenter.autostart.AutoStartManagementActivity");
            case "oppo": case "realme": case "oneplus": return pages(
                    "com.coloros.safecenter/com.coloros.safecenter.permission.startup.StartupAppListActivity",
                    "com.coloros.safecenter/com.coloros.safecenter.startupapp.StartupAppListActivity",
                    "com.oneplus.security/com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity");
            case "vivo": case "iqoo": return pages(
                    "com.vivo.permissionmanager/com.vivo.permissionmanager.activity.BgStartUpManagerActivity",
                    "com.iqoo.secure/com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity",
                    BATTERY); // Funtouch OS 13 keeps its auto-start list to itself, so say what to tap: R.string.health_vivo
            case "huawei": case "honor": return pages(
                    "com.huawei.systemmanager/com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity",
                    "com.huawei.systemmanager/com.huawei.systemmanager.optimize.process.ProtectActivity");
            case "samsung": return pages("com.samsung.android.lool/com.samsung.android.sm.battery.ui.BatteryActivity");
            default: return null;
        }
    }
    private static final String BATTERY = Intent.ACTION_POWER_USAGE_SUMMARY;
    static boolean vivo() { return Build.MANUFACTURER.equalsIgnoreCase("vivo") || Build.MANUFACTURER.equalsIgnoreCase("iqoo"); }
    private static Intent[] pages(String... names) {
        Intent[] all = new Intent[names.length];
        for (int i = 0; i < names.length; i++) all[i] = names[i].contains("/") ? new Intent().setComponent(ComponentName.unflattenFromString(names[i])) : new Intent(names[i]);
        return all;
    }
    /** Opens the first page this phone has. */
    static void open(Context c, Intent... pages) {
        for (Intent i : pages) if (start(c, i)) return;
        if (!start(c, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.getPackageName())))) Ui.toast(c, Lang.s(R.string.open_settings));
    }
    private static boolean start(Context c, Intent i) {
        try { c.startActivity(i); return true; }
        catch (ActivityNotFoundException | SecurityException e) { return false; } // some makers lock their own pages
    }

    private Health() {}
}
