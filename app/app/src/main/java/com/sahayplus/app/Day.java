package com.sahayplus.app;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Locale;

/** Days and times. Like the server, everything runs on Indian time, whatever the phone is set to. */
final class Day {
    static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");
    static final long MINUTE = 60_000L;
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH);
    private static final DateTimeFormatter HOUR = DateTimeFormatter.ofPattern("h:mm", Locale.ENGLISH);

    static LocalDate of(long ms) { return Instant.ofEpochMilli(ms).atZone(ZONE).toLocalDate(); }
    static String today() { return of(System.currentTimeMillis()).toString(); }
    static LocalTime time(String hhmm) {
        try { return LocalTime.parse(hhmm); } catch (DateTimeParseException e) { return LocalTime.of(8, 0); }
    }
    /** "08:00" on a day, as a moment. */
    static long at(LocalDate day, String hhmm) { return day.atTime(time(hhmm)).atZone(ZONE).toInstant().toEpochMilli(); }
    /** A timestamp from the server or the phone, or 0. */
    static long ms(String iso) {
        try { return OffsetDateTime.parse(iso.replace(' ', 'T')).toInstant().toEpochMilli(); }
        catch (DateTimeParseException e) { return 0; }
    }
    static String clock(String hhmm) { return clock(time(hhmm), Lang.ui()); }
    static String clock(long ms) { return clock(ms, Lang.ui()); }
    static String clock(long ms, String lang) { return clock(Instant.ofEpochMilli(ms).atZone(ZONE).toLocalTime(), lang); }
    /** "8:05 PM", or the part of the day in words: "रात 8:05". */
    static String clock(LocalTime t, String lang) {
        if (lang.equals("en")) return t.format(CLOCK);
        int h = t.getHour(), part = h < 4 ? 3 : h < 12 ? 0 : h < 16 ? 1 : h < 20 ? 2 : 3;
        String[] words = lang.equals("mr") ? new String[]{"सकाळी", "दुपारी", "संध्याकाळी", "रात्री"} : new String[]{"सुबह", "दोपहर", "शाम", "रात"};
        return words[part] + " " + t.format(HOUR);
    }
    /** "2:05 PM" today, "3 Dec, 2:05 PM" before that. */
    static String when(String iso) {
        long ms = ms(iso);
        return ms == 0 ? "" : when(ms);
    }
    static String when(long ms) {
        return of(ms).toString().equals(today()) ? clock(ms) : of(ms).format(DateTimeFormatter.ofPattern("d MMM", Locale.forLanguageTag(Lang.ui()))) + ", " + clock(ms);
    }

    private Day() {}
}
