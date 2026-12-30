# Web app

Next.js 16 (App Router), React 19, Tailwind CSS 4 and TypeScript, in `web/`.
It is for caregivers. A care receiver who signs in is sent to `/get-app`.

![Care insights: doses per day, late doses and each medicine](images/web-analytics.png)

## Where things are

| Path | What is in it |
| --- | --- |
| `app/dashboard/` | Home |
| `app/caregiver/` | Every other caregiver page |
| `app/onboarding/`, `app/login/`, `app/care-code/`, `app/get-app/`, `app/reset-password/`, `app/privacy/` | Screens before the dashboard |
| `app/api/` | The API, also used by the Android app |
| `components/caregiver/ui.tsx` | Shared buttons, fields, cards, page header and page width |
| `components/caregiver/caregiver-layout.tsx` | The menu |
| `components/auth-shell.tsx` | The frame around the sign-in screens |
| `lib/sahay-context.tsx` | All data in the browser: loading, refreshing, and every change |
| `lib/schedule.ts` | Which doses are planned, and how long the supply lasts |
| `lib/doses.ts` | The doses on screen |
| `lib/server-auth.ts` | Who is calling, and what they may do |
| `components/consent-screen.tsx`, `lib/consent.ts` | What people agree to first |
| `lib/account.ts` | Data export and account deletion |
| `public/app.json` | The newest Android version, for the download page and the app |
| `lib/record.ts` | Records doses, check-ins, messages, SOS and safety checks |
| `lib/language.ts` | The languages, and what the server says in each |
| `lib/sarvam.ts` | Speech, translation and reading photos |
| `lib/prescription.ts` | Turns a prescription into drafts, with fixed rules |
| `lib/calls.ts` | Backup phone calls and what they cost |
| `lib/demo.ts`, `lib/demo-mode.ts`, `app/demo/` | The example family |
| `lib/push.ts` | Creates and sends notifications |
| `public/sw.js` | Shows notifications when no tab is open |

## Data in the browser

Pages read everything from `useSahay()`. The context loads it once, then
refreshes it every 3 seconds. A change shows immediately and is sent to the API.
A message that is still being sent stays on screen until the server has it
(`lib/messages.ts`).

## The example at `/demo`

`authFetch` hands every request to `lib/demo.ts`, which answers from memory. It lasts
until the tab closes or someone leaves it; a refresh starts it again. When a page
needs a new API route, answer it there too, or it says "This part is not in the
example." Anything that skips `authFetch`, or writes to `localStorage`, must check
`inDemo()` first. `tests/e2e/11-demo.spec.ts` fails if a request leaves the browser.

## Adding a page

1. Create `app/caregiver/<name>/page.tsx`. The menu and the caregiver-only check
   come from `app/caregiver/layout.tsx`.
2. Start with the shared frame, so the width and spacing match:

   ```tsx
   import { card, page, PageHeader } from "@/components/caregiver/ui";

   export default function ExamplePage() {
     return (
       <div className={page}>
         <PageHeader title="Example" description="One line about the page" />
         <section className={card}>...</section>
       </div>
     );
   }
   ```

3. Add it to `navGroups` in `caregiver-layout.tsx`.

## Screen sizes

| Width | Layout |
| --- | --- |
| Under 1024 px | One column; the menu opens from a button |
| 1024 px (`lg`) | The menu stays open; forms use two columns |
| 1280 px (`xl`) | Two columns on most pages |
| 1536 px (`2xl`) | Wider content |

Check a change at 390, 1024, 1366 and 1920 px. If you change Doctor prep, look
at its print preview too.

## Adding an API route

Call `requireCircle` or `requireRowInCircle` first, and return errors with
`errorResponse`. Pass `{ manage: true }` for something only the primary
caregiver may do. Add the route to [Database and API](BACKEND_SCHEMA.md) and a
test to `tests/unit/server-auth.test.ts`.
