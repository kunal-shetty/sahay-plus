# Deployment

## Database

1. Create a Supabase project.
2. In its SQL editor, run the right script from `database/`:

   | Script | When | Deletes data? |
   | --- | --- | :---: |
   | `full-reset.sql` | New project | **Yes, all app data** |
   | `push.sql` | Existing project without `push_devices` | No |
   | `schedules.sql` | Existing project, **before** deploying code that has it | No |
   | `languages.sql` | Existing project, **before** deploying code that has it | No |
   | `cron.sql` | Every project, once the site is live | No |
   | `schema.sql` | To read, or for an empty database | No |
   | `reset.sql` | To start again; run `schema.sql` straight after | **Yes** |
   | `seed-*.sql` | Demo family, in the original demo project only | Adds data |

3. Turn on Realtime for `notifications`, `timeline_events`, `medications`,
   `medication_logs`, `wellness_entries` and `handovers`.

## Website and API

1. Import the repository into Vercel and set **Root Directory** to `web`
   (Settings > Build and Deployment). With any other folder the build still
   succeeds, but every page answers 404.
2. Add the variables from [`web/.env.example`](../web/.env.example).
3. Deploy.

If Vercel is connected to the repository, **every push to `main` goes live**.
Run database scripts first, because new code may need the new tables.

## The check for late doses

`database/cron.sql` makes the database call the site every minute, so a late dose
is noticed even when every phone is off. It uses Supabase's own scheduler,
because Vercel's free plan runs scheduled jobs only once a day. If your site has
another address, change it in the file first. The script makes its own key.

`/api/health` shows `"late_doses_checked": true` within a minute or two.

## Is the live app working?

`.github/workflows/live.yml` checks the sign-in page, the API and the late dose
check after every deploy and twice a day. Turn it on once the site is live: on
GitHub, under Settings > Secrets and variables > Actions > Variables, add
`LIVE_CHECK` with the value `on`. If your site has another address, change it in
the file.

## Android release

1. Raise `versionCode` and `versionName` in `app/app/build.gradle`.
2. If your site isn't the default one, pass `-PapiUrl=https://your-site`.
3. Set the Firebase values, as in [Notifications](NOTIFICATIONS.md).
4. Build and sign it in Android Studio: **Build > Generate Signed App Bundle or
   APK**. From the command line, `./gradlew assembleRelease` makes an unsigned APK.

Back up the signing key somewhere safe, and never commit it. Without it you
can't update the app for people who already installed it.

## Before real families use it

- [ ] `database/push.sql`, `database/schedules.sql`,
      `database/languages.sql` and `database/cron.sql` have been run
- [ ] `/api/health` says `ok`, `late_doses_checked` and both kinds of push are `true`
- [ ] With the receiver's phone off, caregivers hear about a late dose
- [ ] Push works on a locked phone ([how to check](NOTIFICATIONS.md#check-that-it-works))
- [ ] An alarm rings with the phone locked and offline, and after a restart
- [ ] An SOS reaches every caregiver
- [ ] Someone who speaks Hindi and someone who speaks Marathi have read every
      receiver screen, alarm and notification
- [ ] The keep-nothing setting is on in the Sarvam account ([why](PRIVACY.md#where-it-goes))
- [ ] Demo accounts are gone, or their passwords have been changed
- [ ] `NEXT_PUBLIC_DEMO_MODE` is not `true`
- [ ] You have a way to back up the database
