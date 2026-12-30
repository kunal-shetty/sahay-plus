# Troubleshooting

## Phone

**The medicine alarm doesn't ring.** Open Settings (**More** for
caregivers) > **Phone check**, fix what is red, and ring the test alarm. Check that
the medicine has a time.

**The phone won't install the app.** Allow the browser to install apps when the
phone asks. "App not installed" over an older version means the two were signed with
different keys, for example one from Android Studio and one from the website.

**The password reset email doesn't arrive.** Look in spam. If nobody gets one, set
up [email](DEPLOYMENT.md#password-reset-emails).

**Alerts arrive up to 15 minutes late.** Push isn't set up. See
[Notifications](NOTIFICATIONS.md).

**A change made on the phone isn't on the website.** It is waiting for a
connection. Open the app while online and it is sent.

**The app can't reach a local server.** On a cable, run
`adb reverse tcp:3000 tcp:3000` and build with `-PapiUrl=http://localhost:3000`.
On an emulator use `http://10.0.2.2:3000`.

**An alarm for a medicine added today didn't ring.** If it was added after its
time, it starts tomorrow.

## Website

**Every page answers 404.** Vercel is building the wrong folder. Set **Root
Directory** to `web` and deploy again.

**`/api/health` says `late_doses_checked` is `false`.** Run `database/setup.sql`.
If it was run, look for errors in the Supabase table `net._http_response`.

**No notification pop-ups.** The browser may be blocking them: allow them for
the site, then turn them on under Settings. With no tab open, they need VAPID keys.

**Pages update only every few seconds.** Run `database/setup.sql`; it turns on
Realtime.

**"They need to agree first."** The care receiver has to open the app and agree to
what Sahay+ keeps. Then the care code works.

**"Waiting for approval."** The primary caregiver has to approve you under
Roles & status.

**The voice button says it is not configured, or messages are not translated.** Set
`SARVAM_API_KEY`, and check that the Sarvam account has credits.

**The scan button is missing.** Set `SARVAM_API_KEY`. Only the primary caregiver sees it.

**Nobody is called.** Check that the person saved their own number, that the variables
in [Backup phone calls](PHONE_CALLS.md) are set, and that this month's limit isn't
used up. If calls are placed but don't arrive, look in Sarvam's Agent Analytics.

## Development

**The build says a Supabase variable is missing.** Copy `web/.env.example` to
`web/.env` and fill it in. For tests, any value works.

**The build fails on `next/font`.** Building downloads the Nunito font from
Google. Check the connection and build again.

**Registering a phone or browser for push fails.** Run `database/setup.sql`.

**Gradle can't find the SDK.** Set `ANDROID_HOME`, or create
`app/local.properties` with `sdk.dir=` and its path.
