# Android app

Native Java 17 with XML layouts, in `app/`. It runs on Android 8 (API 26) and
newer. One app serves both sides and shows the right screens after sign-in.

## Build and run

You need JDK 17 or newer (CI uses 21) and the Android SDK.

```sh
cd app
./gradlew installDebug                                   # uses the live site
./gradlew installDebug -PapiUrl=http://10.0.2.2:3000     # emulator, local server
adb reverse tcp:3000 tcp:3000                            # phone on a cable, then:
./gradlew installDebug -PapiUrl=http://localhost:3000
```

A release build refuses an address that isn't `https://`.

## Where things are

All classes are in `app/app/src/main/java/com/sahayplus/app/`.

| Classes | What they do |
| --- | --- |
| `MainActivity`, `Screen`, `*Screen` | One activity that shows one screen at a time |
| `Api` | Signs in, talks to the server, keeps today's copy |
| `Outbox` | Actions waiting to be sent, in order |
| `Offline` | Applies those actions to the saved copy, so the screen is right at once |
| `Sync` | Sends and refreshes while the app is closed (WorkManager) |
| `Doses` | Which doses there are, when each rings and when it is late. No Android code, so it is easy to test |
| `Alarms`, `AlarmActivity` | Sets exact alarms and rings over the lock screen |
| `Notes`, `Push`, `PushService` | Notifications, from polling or Firebase |
| `Help` | SOS: a 10 second countdown, then location if allowed |
| `Jolts`, `Check` | Notices a possible fall and asks "Are you okay?" |
| `Voice` | Records up to 8 seconds of "I took it" |
| `ConsentScreen` | What Sahay+ keeps, before anything else opens |
| `Health`, `HealthScreen` | The phone check: what could stop an alarm, and the setting that fixes it |
| `Update` | Notices a newer version on the website |
| `Lang` | The chosen language, on the phone and in the account |
| `Speech` | Says the reminder on the alarm screen |

## Languages

Everything a care receiver sees is in `res/values`, `values-hi` and `values-mr`.
Use `Lang.s(R.string.…)` in Java, also for notifications. The caregiver's own
screens are in English, with the text in the code; their choice of language is for
messages. Medicine names and doses stay as the caregiver typed them.

## Spoken reminders

The server makes a recording for each medicine, and the phone keeps it, so it plays
offline. Without one, the phone's own voice speaks, if it has the language. The alarm
always rings first. It pauses only while the alarm screen is speaking, then rings on.

## Alarm times

| Minutes after the time | Receiver's phone | Caregiver's phone |
| --- | --- | --- |
| 0 to 2 | Rings softly | |
| 15 to 20 | Rings louder, and tells the server | Gets "not taken yet" |
| 30 | | Checks by itself and warns |
| 180 | Takes the reminder off the screen | |

"Remind me later" waits 10 minutes. The numbers are at the top of `Doses.java`.
The 15 minutes must match `MISSED_AFTER_MIN` in `web/lib/record.ts`, and the rules
for planned doses must match `web/lib/schedule.ts`.

## Phone check

`Health` looks at notifications and their sound, exact alarms, the lock screen,
alarm volume, total silence, battery saving, pausing of unused apps and the clock.
The first screen warns only about what stops an alarm for certain. Xiaomi, Oppo,
Realme, OnePlus, Vivo, Huawei and Samsung have settings of their own that an app
can't read, so there the check offers to open them. The test alarm takes the same
way as a medicine: the system's alarm, the sound and the lock screen.

## Updates

There is no store, so the app reads `/app.json` from the website twice a day and
compares `code` with its own `versionCode`. See
[Android release](DEPLOYMENT.md#android-release).

## Permissions

| Permission | Why |
| --- | --- |
| Notifications | Reminders and alerts |
| Exact alarms, full screen, vibrate | Ring on time over the lock screen |
| Ignore battery optimisation | Alerts while the app is closed; asked in the phone check |
| Run at start-up | Set the alarms again after a restart |
| Microphone | Saying "I took it"; optional |
| Location | Sent with an SOS; optional |

## Tests

```sh
./gradlew testDebugUnitTest lintDebug
```

`DosesTest` covers schedules, ringing and late doses. `OfflineTest` covers changes made
without a connection. `LangTest` checks that no text is missing in a language.

`ScreensTest` draws the screens on the computer with Robolectric, at normal and double
text size, the receiver's in all three languages. It fails when something you can tap
has no name for TalkBack, is under 48 dp, isn't announced as a button, or when text is
cut off. `-Ppictures=<folder>` saves each screen as a picture. Robolectric downloads
Android once; to work offline, pass the folder that has it with `-Probolectric=<folder>`
(a path without spaces).

Alarms, restarts, notifications and TalkBack's own speech still need a real phone.
