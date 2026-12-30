"use client";

/**
 * @file call-settings.tsx
 * @description The caregiver's own number for backup calls.  No number, no
 * calls.  It is typed twice and shown once more, because nothing checks that it
 * is theirs and a wrong digit rings a stranger.
 */

import { useState } from "react";
import { api } from "@/lib/api";
import { useSahay } from "@/lib/sahay-context";
import { cn } from "@/lib/utils";
import { card, field, primaryButton, quietButton } from "@/components/caregiver/ui";

/** The ten digits of an Indian mobile number, or nothing. */
const digitsOf = (typed: string) => /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(typed.replace(/[\s()-]/g, ""))?.[1] ?? "";

export function CallSettings() {
  const { user, refreshProfile } = useSahay();
  const saved = user?.phone || "";
  const [typed, setTyped] = useState<string | null>(null);
  const [again, setAgain] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!user?.callsReady && !saved) return null;

  const digits = digitsOf(typed ?? "");
  const changing = !!typed?.trim() && typed !== saved;

  const check = () => {
    if (!changing) return;
    const problem = !digits
      ? "Please enter an Indian mobile number with ten digits."
      : digitsOf(again) !== digits
        ? "The two numbers are not the same."
        : "";
    setError(problem);
    setAsking(!problem);
  };

  const save = async (phone: string) => {
    setBusy(true);
    setError("");
    try {
      await api.auth.setPhone(phone, phone && again);
      await refreshProfile();
      setTyped(null);
      setAgain("");
    } catch (e: any) {
      setError(e?.message || "That didn't work. Try again.");
    } finally {
      setAsking(false);
      setBusy(false);
    }
  };

  return (
    <section className={cn(card, "p-6")}>
      <form onSubmit={(e) => { e.preventDefault(); check(); }}>
        <label htmlFor="calls-phone" className="text-lg font-semibold">Phone calls for SOS</label>
        <p className="mb-3 text-sm text-muted-foreground">
          If nobody reacts to an SOS for a minute, an automated voice calls this number. Leave it out for no calls.
          Calls have a monthly limit, so keep notifications on.
        </p>
        <input
          id="calls-phone"
          type="tel"
          autoComplete="tel"
          placeholder="Your mobile number"
          value={typed ?? saved}
          onChange={(e) => { setTyped(e.target.value); setAsking(false); }}
          className={field}
        />
        {changing && (
          <input
            type="tel"
            autoComplete="off"
            placeholder="The same number again"
            aria-label="The same number again"
            value={again}
            onChange={(e) => { setAgain(e.target.value); setAsking(false); }}
            className={cn(field, "mt-3")}
          />
        )}
        {asking ? (
          <div role="alert" className="mt-3 rounded-xl bg-secondary p-4">
            <p className="font-semibold">Is this your own phone?</p>
            <p className="my-1 text-2xl font-extrabold">{`+91 ${digits.slice(0, 5)} ${digits.slice(5)}`}</p>
            <p className="text-sm text-muted-foreground">If it is wrong, a stranger is called.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => save(typed!)} disabled={busy} className={primaryButton}>Yes, it is mine</button>
              <button type="button" onClick={() => setAsking(false)} disabled={busy} className={quietButton}>Go back</button>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex gap-2">
            <button type="submit" disabled={busy || !changing} className={primaryButton}>Save</button>
            {saved && <button type="button" onClick={() => save("")} disabled={busy} className={quietButton}>Stop calls</button>}
          </div>
        )}
        {error && <p role="alert" className="mt-2 text-sm font-medium text-destructive">{error}</p>}
      </form>
    </section>
  );
}
