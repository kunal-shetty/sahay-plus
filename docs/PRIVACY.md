# Privacy

What the software stores and where it goes. This describes the code. It is not a
legal privacy policy: whoever runs Sahay+ for real families needs their own.

## Consent

Nobody's health data is saved or shown before the person agrees, in English, Hindi
or Marathi. The server refuses it, not only the screen. A caregiver can't connect
to a care receiver who hasn't agreed. The version and time are saved with the
account. The words are in `web/lib/consent.ts` and at `/privacy`. If their meaning
changes, raise the version there and in `ConsentScreen.java`. People who agreed
before aren't asked again by the code: decide how to tell them.

## Taking data out, and deleting it

Both are under Settings, on the website and in the app.

- **Download** gives a JSON file. A care receiver gets everything in their circle.
  A caregiver gets their own account, messages, notes and handovers.
- **Delete account** asks for the password and can't be undone. With a care
  receiver, the whole circle goes. With a caregiver, their account and messages go;
  if they were the main caregiver, whoever joined first after them takes over. If
  there is nobody, the receiver is told, and the next person to enter the care
  code takes over.
- Supabase backups may keep deleted data until they expire.

## What is stored

| Data | Who can see it |
| --- | --- |
| Name, email, role | The person and their care circle |
| Medicines, doses, supply, pill photos | The care circle |
| How the person feels, and notes | The care circle |
| Messages, including a location sent with an SOS | The care circle |
| Emergency and pharmacist contacts | The care circle |
| Alerts and safety checks | The care circle |
| Your number for backup calls, if you add it | You; Sarvam AI when it calls you |
| Which backup calls were made, and what they cost | The server only |
| Push addresses of phones and browsers | The server only |

A caregiver who is waiting for approval sees none of it.

## Where it goes

| Service | What it gets |
| --- | --- |
| Supabase | Everything above, and passwords in hashed form |
| Vercel | Requests to the website and API, and page view statistics |
| Sarvam AI | Voice recordings and the text of what was said, when someone uses voice, with the names of today's medicines; each medicine's name, dose and food note, for the spoken reminder; messages, when the circle reads more than one language; photos of prescriptions, when a caregiver scans one; and for a backup call, the number, the name of the care receiver and what was said |
| Google Firebase and browser push services | The text of notifications, if push is on |
| WhatsApp, email, phone | Only what a caregiver chooses to share or call |

Medicine names, doses and links are taken out of a message before it is translated,
and put back after. How long Sarvam keeps what it gets is a setting of the Sarvam
account, not of this code. Choose to keep nothing.

**Prescription photos are different.** Sarvam's document reader keeps the photo and
what it read for 45 days by default; only a contract with Sarvam changes that. The
scan screen says so, and suggests covering names and addresses. Sahay+ itself never
stores the photo.

**Calls** can be recorded and written down by Sarvam. Choose the shortest time.

## The example family

`/demo` runs in the browser tab with invented people. It sends nothing to the server
and doesn't touch a real sign-in in the same browser. Vercel still counts the page view.

## On the device

The Android app keeps today's data and the sign-in on the phone, in storage
other apps can't read, and leaves it out of backups. The website keeps the
sign-in and some settings in the browser.

- **Location** is read only when an SOS is sent, and only if it was allowed. It
  is saved as a message in the conversation.
- **The microphone** records only after someone taps the voice button.
- **Movement** is checked on the phone while the receiver has the app open. The
  readings are not sent.

## Not there yet

- Sign-up does not check that the email address is really yours.
- Nothing proves that a number for backup calls is the person's own. It is only typed
  twice and confirmed. A wrong one would hear the receiver's name.
- Nothing is deleted automatically with age. Care notes leave their page after
  7 days but stay in the database.
