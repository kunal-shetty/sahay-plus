"use client";

/**
 * @file page.tsx
 * @description Where the link in the reset email leads.  Supabase signs the
 * person in from the link itself, so all that is left is a new password.
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthShell } from "@/components/auth-shell";
import { supabase } from "@/lib/supabase-client";
import { cn } from "@/lib/utils";

const button =
  "flex h-14 w-full items-center justify-center rounded-full bg-primary px-6 text-lg font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-secondary disabled:text-muted-foreground";

export default function ResetPasswordPage() {
  const [state, setState] = useState<"loading" | "expired" | "ready" | "done">("loading");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Waits until supabase-js has read the link.
    supabase.auth
      .getSession()
      .then(({ data }) => setState(data.session ? "ready" : "expired"))
      .catch(() => setState("expired"));
  }, []);

  const save = async () => {
    setBusy(true);
    setError("");
    const { error } = await supabase.auth.updateUser({ password }).catch((e) => ({ error: e as Error }));
    setBusy(false);
    if (error) setError(error.message || "That didn't work. Try again.");
    else setState("done");
  };

  return (
    <AuthShell title="Care, even from far away" text="A new password, and you're back.">
      {state === "expired" && (
        <>
          <h1 className="text-3xl font-extrabold">This link doesn't work any more</h1>
          <p className="mb-6 mt-2 text-lg text-muted-foreground">
            It works once and for a short time. Ask for a new one and open the newest email.
          </p>
          <Link href="/login?forgot" className={button}>
            Send a new link
          </Link>
        </>
      )}
      {state === "done" && (
        <>
          <h1 className="text-3xl font-extrabold">Your password is changed</h1>
          <p className="mb-6 mt-2 text-lg text-muted-foreground">
            Use it the next time you sign in, here or in the Sahay+ app. Phones that are signed in stay signed in, so
            medicine alarms keep ringing.
          </p>
          <Link href="/" className={button}>
            Continue
          </Link>
        </>
      )}
      {state === "ready" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (password.length >= 8 && !busy) save();
          }}
        >
          <h1 className="text-3xl font-extrabold">Choose a new password</h1>
          <label htmlFor="new-password" className="mb-2 mt-6 block text-lg font-medium">
            New password
          </label>
          <input
            id="new-password"
            type={show ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            aria-describedby="new-password-hint"
            maxLength={72}
            autoFocus
            className="h-14 w-full rounded-xl border border-border bg-card px-4 text-lg focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <p id="new-password-hint" className="mt-1 text-muted-foreground">
            At least 8 characters
          </p>
          <label className="my-3 flex min-h-12 items-center gap-3 text-lg">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-5 w-5" />
            Show password
          </label>
          <button type="submit" disabled={password.length < 8 || busy} className={cn(button)}>
            Save password
          </button>
          {error && (
            <p role="alert" className="mt-3 font-medium text-destructive">
              {error}
            </p>
          )}
        </form>
      )}
    </AuthShell>
  );
}
