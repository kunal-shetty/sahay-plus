"use client";

/**
 * @file call-settings.tsx
 * @description The caregiver's own number for backup calls.  No number, no calls.
 */

import { useState } from "react";
import { api } from "@/lib/api";
import { useSahay } from "@/lib/sahay-context";
import { cn } from "@/lib/utils";
import { card, field, primaryButton, quietButton } from "@/components/caregiver/ui";

export function CallSettings() {
  const { user, refreshProfile } = useSahay();
  const saved = user?.phone || "";
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!user?.callsReady && !saved) return null;

  const save = async (phone: string) => {
    setBusy(true);
    setError("");
    try {
      await api.auth.setPhone(phone);
      await refreshProfile();
      setTyped(null);
    } catch (e: any) {
      setError(e?.message || "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={cn(card, "p-6")}>
      <form onSubmit={(e) => { e.preventDefault(); save(typed ?? saved); }}>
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
          onChange={(e) => setTyped(e.target.value)}
          className={field}
        />
        <div className="mt-3 flex gap-2">
          <button type="submit" disabled={busy || !(typed ?? "").trim() || typed === saved} className={primaryButton}>Save</button>
          {saved && <button type="button" onClick={() => save("")} disabled={busy} className={quietButton}>Stop calls</button>}
        </div>
        {error && <p role="alert" className="mt-2 text-sm font-medium text-destructive">{error}</p>}
      </form>
    </section>
  );
}
