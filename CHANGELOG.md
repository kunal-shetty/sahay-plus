# Changelog

The most important changes, newest first.

## Unreleased

### Added
- Hindi and Marathi for care receivers: screens, alarms and notifications.
- The alarm screen says which medicine to take, also offline.
- Messages are shown in each person's language, with the original one tap away.
- Medicines can be taken several times a day, on chosen weekdays, between two
  dates, and at night. Every dose has its own alarm, record and warning.
- Supply is an amount that goes down with each dose taken.
- The server checks for late doses every minute, so caregivers are told even when
  every phone is off.
- `/api/health`, and a check that the live app answers after each deploy.
- Desktop layouts for every web page: two columns where there is room, one page
  width throughout, a grouped menu, and a picture beside the sign-in form.
- Guides in `docs/`, a license, and contribution and security notes.

### Changed
- Voice uses Sarvam AI, and understands Hindi and Marathi better.
- Settings and the medicine form keep the menu on screen.
- An SOS is always the first thing on the dashboard.
- Recent activity names the day when it wasn't today.

### Fixed
- New messages appear on an open web page without reloading it.
- The day no longer counts as closed as soon as one dose is recorded.
- Entering a care code sometimes led back to the code page instead of Home.
- Signing in on a new browser no longer leads back through the introduction.
- Android: colours of the time picker, a grey introduction page after keyboard
  use, and numbers split from their units.

## 2.0

### Added
- A native Android app for care receivers and caregivers. It keeps working
  offline and rings over the lock screen.
- Notifications through Firebase (Android) and Web Push (browsers).
- An introduction, and a new look in green.

### Changed
- The web app is for caregivers only. Care receivers are sent to the Android app.
- The server creates every notification.

## 1.0

- First version: a Next.js app for both sides, with care codes, medicines,
  wellness check-ins, messages, SOS, voice confirmation and doctor summaries.
