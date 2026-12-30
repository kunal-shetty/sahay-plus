# Deployment

## Database

1. Create a Supabase project.
2. In its SQL editor, run the right script from `database/`:

   | Script | When | Deletes data? |
   | --- | --- | :---: |
   | `setup.sql` | New or existing project. Everything, in one file | No |
   | `full-reset.sql` | To start again from nothing. Everything, in one file | **Yes: all app data and every sign-in account** |
   | `seed-*.sql` | Demo family, in the original demo project only | Adds data |

   Run it **before** deploying code that needs it. Both can be run again. The
   other files are the parts these two are made of.

## Website and API

1. Import the repository into Vercel and set **Root Directory** to `web`
   (Settings > Build and Deployment). With any other folder the build still
   succeeds, but every page answers 404.
2. Add the variables from [`web/.env.example`](../web/.env.example).
3. Deploy.

If Vercel is connected to the repository, **every push to `main` goes live**.
Run database scripts first, because new code may need the new tables.

## The check for late doses

`setup.sql` also makes the database call the site every minute, so a late dose
is noticed even when every phone is off. It uses Supabase's own scheduler,
because Vercel's free plan runs scheduled jobs only once a day. If your site has
another address, change `sahay-plus.vercel.app` in the file first. The script
makes its own key.

`/api/health` shows `"late_doses_checked": true` within a minute or two.

## Prescription scan and phone calls

The scan needs only `SARVAM_API_KEY`. Phone calls need an agent and a rented number:
see [Backup phone calls](PHONE_CALLS.md).

## Password reset emails

Supabase's own email service only writes to members of your Supabase team, and
only a few times an hour. For families, connect an email service of your own:

1. In Supabase, under Authentication > Emails > SMTP Settings, turn on custom
   SMTP and enter the details from your email service.
2. Under Authentication > URL Configuration, set **Site URL** to your site and add
   `https://your-site/reset-password` to **Redirect URLs**.
3. On the sign-in page, use "Forgot your password?" with an address outside your
   team, and open the link.

The app never says whether an email was sent. If none arrives, look for
`[password] no email sent` in the Vercel logs.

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
4. Inside `app/`, run `./gradlew assembleRelease`. The signed app is
   `app/build/outputs/apk/release/app-release.apk`. If the name ends in
   `-unsigned.apk`, the signing key below isn't set up, and phones refuse it.
5. On GitHub, create a release and attach the APK, named `sahay-plus.apk`.
6. Fill in `web/public/app.json` and push it: `code` and `version` as in
   `build.gradle`, `url` of the attached file, and `sha256` from
   `sha256sum sahay-plus.apk` (PowerShell: `Get-FileHash sahay-plus.apk`).

`/get-app` then offers the download, and phones with an older version say so
within a day.

### The signing key, once

Make it outside the project. It asks for a password and a name:

```sh
keytool -genkeypair -v -keystore sahay-plus.jks -alias sahay-plus -keyalg RSA -keysize 4096 -validity 10000
```

Then add its place and password to `gradle.properties` in the `.gradle` folder of
your home folder, not in the project:

```properties
sahayKeystore=C:/path/outside/the/project/sahay-plus.jks
sahayKeystorePassword=...
```

Back up the key and its password in two places, and never commit them. Without
them you can't update the app for people who already installed it: they would have
to remove it first, which also removes their sign-in and alarms.

## Before real families use it

- [ ] `database/setup.sql` or `database/full-reset.sql` has been run
- [ ] A password reset email reaches an address outside your Supabase team
- [ ] The phone check in the app is green on every phone, and its test alarm was heard
- [ ] An update installs over the old version, and the person is still signed in
- [ ] `/api/health` says `ok`, `late_doses_checked` and both kinds of push are `true`
- [ ] With the receiver's phone off, caregivers hear about a late dose
- [ ] Push works on a locked phone ([how to check](NOTIFICATIONS.md#check-that-it-works))
- [ ] An alarm rings with the phone locked and offline, and after a restart
- [ ] An SOS reaches every caregiver
- [ ] Someone who speaks Hindi and someone who speaks Marathi have read the consent
      text and every receiver screen, alarm and notification
- [ ] The keep-nothing setting is on in the Sarvam account ([why](PRIVACY.md#where-it-goes))
- [ ] A prescription was scanned, and every line compared with the paper
- [ ] An SOS without a response rang the right phone ([setup](PHONE_CALLS.md))
- [ ] Every number for backup calls was checked with its owner ([why](PHONE_CALLS.md))
- [ ] TalkBack and the largest text were tried on a real phone
- [ ] Demo accounts are gone, or their passwords have been changed
- [ ] `NEXT_PUBLIC_DEMO_MODE` is not `true`
- [ ] You have a way to back up the database
