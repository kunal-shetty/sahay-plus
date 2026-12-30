# Backup phone calls

When nobody reacts to a notification, Sahay+ can ring a phone with an automated
voice. Calls are only a backup: notifications and the phone's own alarm come first.

| What happened | Who is called |
| --- | --- |
| An SOS has no response after 1 minute | The primary caregiver, then the other caregivers, one a minute, once each |
| A dose is still open after 30 minutes | The care receiver, once for that time of day |

Only people who saved **their own number** under Settings are called. The calls
stop when someone ends the SOS or marks the dose. The voice says a fixed text in
the person's language (`callText` in `web/lib/language.ts`). It names no medicine,
because anyone may pick up, and never says that help is coming.

**The number is not verified.** It has to be typed twice and then confirmed in large
digits, and the server refuses two that differ. That catches a typing mistake, but
nothing proves the phone belongs to the person: someone who confirms a wrong number
makes Sahay+ ring a stranger. Real proof needs a code sent by SMS or read out in a
call. Until then, check the number with each family.

Until the steps below are done, calls stay off and the setting is hidden.

## What it costs

A call counts as ₹3.50 a minute for the agent and ₹0.20 per 30 seconds for the line,
each rounded up, plus 18% GST: about ₹5 for a short one. A call nobody answers is
free. The number is ₹59 for 30 days before GST, and is not part of the limit.
Check [Sarvam's prices](https://docs.sarvam.ai/voice-agents/pricing).

**The limit is ₹500 a month for all families together.** Before each call the
database sets aside the most it can cost, about ₹14, and corrects that afterwards.
Missed-dose calls stop at ₹300, so ₹200 stays free for SOS. When a limit is
reached, the caregivers are told. Change it with `CALL_MONTHLY_LIMIT`; `0` turns
calls off. If prices change, update `costOf` in `web/lib/calls.ts`.

## Setting it up

1. **Agent.** In Sarvam's dashboard, under Voice Agents, create an agent from
   scratch and name it `Sahay+ calls`. Use an agent of its own.
2. **Variable.** Add one input variable, `message`, with the default
   `Hello. This is a call from Sahay Plus.` The model may see it.
3. **Greeting:** `{{message}}`
4. **Instructions:**

   ```text
   You are an automated voice that rings people for Sahay Plus, a medicine reminder app.
   The greeting has already said the whole message:
   {{message}}

   1. After the greeting, wait for the person.
   2. If they did not hear it or ask what this is, say the message once more, in the same words.
   3. Otherwise say thank you and goodbye, and end the call.

   Rules:
   - Speak the language of the message. One or two short sentences at a time.
   - Never add anything to the message. You know nothing else about anyone.
   - Never give medical advice. Never say whether to take, skip or change a medicine. Say they should ask their doctor or caregiver.
   - Never say that help is coming, that anyone was told, or that anything was marked or changed. You can't do any of that.
   - In an emergency, tell them to call 112, and end the call.
   - If they ask, say that you are an automated voice and not a person.
   - Never ask for or accept names, numbers, codes, money or other details.
   ```

5. **Settings:** languages English, Hindi and Marathi; longest call **2 minutes**;
   voicemail and call transfer off. Keep recordings for the shortest time offered.
6. Test it in the dashboard, then commit the agent and note the version number.
7. **Variables on the server** (Vercel, and `web/.env` for local use):

   | Variable | Value |
   | --- | --- |
   | `SARVAM_AGENT_KEY` | The workspace's API key for voice agents. Secret |
   | `SARVAM_CALL_AGENT` | On one line: `{"org":"","workspace":"","app":"","version":1,"connection":"","phone":""}` |

   `app` is the agent's id, `connection` the id of the phone connection, and
   `phone` the rented number with `+91`. Never put the number in the repository.

8. Save your own number in Settings, press SOS on a test phone and wait. This
   places a real call and costs money.

After a new version of the agent, change `version` too.

## Turning it off

Set `CALL_MONTHLY_LIMIT` to `0` and deploy, or remove the key in Sarvam's
dashboard to stop at once.
