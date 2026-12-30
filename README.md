# Sahay+

[![CI](https://github.com/kunal-shetty/sahay-plus/actions/workflows/ci.yml/badge.svg)](https://github.com/kunal-shetty/sahay-plus/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-1B6B5F.svg)](LICENSE)

A medicine routine shared by one family. The care receiver sees one medicine at
a time and confirms it by tapping or saying "I took it", in English, Hindi or
Marathi. Caregivers see the day
update live, get told when a dose is late, and are alerted by SOS.

Care receivers and caregivers both use the Android app. Caregivers can also use
the web app; care receivers can't.

The web app and API are Next.js, React, Tailwind CSS and Supabase. The Android
app is native Java. Voice, translation, prescription scans and backup calls use Sarvam AI.

![The caregiver's home page: late medicines, today's doses and the morning check-in](docs/images/web-dashboard.png)

> Sahay+ is not a medical device, and an SOS does not call an ambulance. See
> [the user guide](docs/USER_GUIDE.md).

![The Android app: the next medicine, the alarm in Hindi, the caregiver's home, and double-size text](docs/images/android.png)

**Try it without an account:** open `/demo` on the website. It shows a made-up
family in your browser only; nothing is saved or sent.

## Folders

| Folder | What is in it |
| --- | --- |
| `web/` | The caregiver web app, the API for both apps, and tests |
| `app/` | The native Android app for care receivers and caregivers |
| `landing/` | The static marketing page |
| `database/` | Supabase schema, reset and seed scripts |
| `docs/` | [Guides](docs/README.md) for users and developers |
| `video/` | The demo video, made with Remotion |

## Getting started

You need Node 22.12 or newer and a Supabase project.

1. Copy `web/.env.example` to `web/.env` and add your keys: `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and
   `SARVAM_API_KEY` for voice, spoken reminders, translated messages and prescription
   scans (optional). `NEXT_PUBLIC_DEMO_MODE=true` is optional and shows
   the test alarm and simulated alert buttons in a production build.
2. In the Supabase SQL editor run `database/setup.sql`. It creates everything,
   in a new project or an existing one, and keeps the data that is there.
3. In `web/`, run `npm ci`, then `npm run dev`, and create accounts at `/login`.

To start again from nothing, run `database/full-reset.sql` instead of step 2. **It
deletes all app data and every sign-in account in the project.**

### Example data

`/demo` needs no database, so it also works before steps 1 and 2 are finished, with
any value for the Supabase variables. It shows the caregiver's website, not the
Android app. The older `database/seed-*.sql` files only work in the original demo
project and not after `full-reset.sql`, because they need its accounts.

## Accounts and care teams

- Sign in with email and password (Supabase Auth).
- A care receiver gets a 6-character care code. The first caregiver to enter it
  becomes the primary caregiver. Anyone after that joins once the primary
  approves them at `/caregiver/roles`.
- A caregiver can look after several people and switch between them on the
  dashboard.
- Only the primary caregiver can change medicines, contacts, handovers and the
  care team, and they can pass the primary role on. `docs/BACKEND_SCHEMA.md` has the full permission table.

## Screens

| Route | For | What it does |
| --- | --- | --- |
| `/dashboard` | Caregiver | Alerts, today's medicines, check-in, recent activity |
| `/caregiver/*` | Caregiver | Messages, emergency contacts, timeline, analytics, notes, wellness, history, doctor summary, pharmacist, roles |
| `/login`, `/care-code`, `/onboarding` | Caregiver | Accounts and linking |
| `/demo` | Everyone | The caregiver's website with a made-up family |
| `/get-app` | Everyone | Download the Android app |
| `/reset-password` | Everyone | Choose a new password, from the link in the email |
| `/privacy` | Everyone | What Sahay+ keeps and who sees it, in three languages |

SOS alerts the caregivers. It does not call emergency services by itself; it
shows buttons to phone a contact or 112.

## Android app

Open `app/` in Android Studio, or run `./gradlew installDebug` inside it. It uses
the live site unless you pass another address with `-PapiUrl=`. Alarms and
everything a person does also work offline. See
[the Android guide](docs/ANDROID_APP.md).

## Notifications and deployment

Push is optional, but without it a closed phone can hear about an SOS up to 15
minutes late. [Notifications](docs/NOTIFICATIONS.md) explains how to turn it on,
and [Deployment](docs/DEPLOYMENT.md) how to put everything online.

## Tests

Run these inside `web/`:

```sh
npx tsc --noEmit
npm run test:unit
npx playwright install chromium   # first time only
npm run test:e2e -- --project=chromium
```

The end-to-end tests start the dev server themselves and mock the API, so they
don't need a database, but the Supabase variables must be set (any value works).
Without `--project`, they also run twice in Microsoft Edge.

For Android, inside `app/`:

```sh
./gradlew testDebugUnitTest lintDebug
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md). Report security problems privately, as
described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Fonts, icons and libraries keep their own licenses, listed in
[THIRD_PARTY.md](THIRD_PARTY.md).
