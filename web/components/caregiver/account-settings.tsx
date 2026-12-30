"use client";

/**
 * @file account-settings.tsx
 * @description Taking your data with you, and deleting your account.
 */

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useSahay } from "@/lib/sahay-context";
import { cn } from "@/lib/utils";
import { card, dangerButton, field, linkButton, quietButton } from "@/components/caregiver/ui";

export function AccountSettings() {
  const { user, logout } = useSahay();
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const leads = user?.circles.some((c) => c.access === "primary");

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e: any) {
      setError(e?.message || "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const download = () =>
    run(async () => {
      const data = await api.auth.exportData();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "sahay-data.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });

  return (
    <section className={cn(card, "divide-y divide-border px-6 lg:col-span-2")}>
      <div className="flex items-center justify-between gap-4 py-5">
        <div>
          <h2 className="font-semibold">Your data</h2>
          <p className="text-sm text-muted-foreground">
            A file with everything Sahay+ keeps about you.{" "}
            <Link href="/privacy" className={linkButton}>
              What we keep and who sees it
            </Link>
          </p>
        </div>
        <button onClick={download} disabled={busy} className={quietButton}>
          Download
        </button>
      </div>
      <div className="py-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-semibold">Delete account</h2>
            <p className="text-sm text-muted-foreground">
              For good. {leads && "The next caregiver takes over. If there is none, nobody gets their alerts."}
            </p>
          </div>
          {!asking && (
            <button onClick={() => setAsking(true)} className={quietButton}>
              Delete
            </button>
          )}
        </div>
        {asking && (
          <form
            className="mt-4 max-w-md space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await api.auth.deleteAccount(password);
                logout();
              });
            }}
          >
            <p>Your account and your messages are deleted. This can't be undone.</p>
            <label htmlFor="delete-password" className="block font-medium">
              Your password
            </label>
            <input
              id="delete-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              className={field}
              autoFocus
            />
            <div className="flex gap-2">
              <button type="submit" disabled={!password || busy} className={dangerButton}>
                Delete my account
              </button>
              <button
                type="button"
                onClick={() => {
                  setAsking(false);
                  setPassword("");
                  setError("");
                }}
                className={quietButton}
              >
                Keep it
              </button>
            </div>
          </form>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm font-medium text-destructive">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
