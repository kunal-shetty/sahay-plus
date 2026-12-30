"use client";

/**
 * @file page.tsx
 * @description Where a care receiver lands on the web: their side of Sahay+ is
 * the Android app, which can ring for a medicine while the phone is locked.
 * It is also the download page, open to everyone. public/app.json says which
 * version is out; the app reads the same file to offer updates.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSahay } from "@/lib/sahay-context";
import { card, linkButton, quietButton } from "@/components/caregiver/ui";
import { AuthShell } from "@/components/auth-shell";
import { cn } from "@/lib/utils";

export default function GetAppPage() {
  const { user, logout } = useSahay();
  const router = useRouter();
  const [release, setRelease] = useState<{ version: string; url: string; sha256: string } | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    fetch("/app.json", { cache: "no-store" })
      .then((r) => r.json())
      .then((r) => r.url?.startsWith("https://") && setRelease(r))
      .catch(() => {})
      .finally(() => setChecked(true));
  }, []);

  return (
    <AuthShell
      art="/art/medicine.svg"
      title="It rings when it is time"
      text="Even when the phone is locked or offline."
    >
      <div className="flex flex-col gap-6">
      <img src="/art/medicine.svg" alt="" className="art-float mx-auto h-52 w-52 lg:hidden" />
      <div>
        <h1 className="text-3xl font-extrabold">Sahay+ on your phone</h1>
        <p className="mt-2 text-lg text-muted-foreground">
          {user ? `Hello ${user.name}. Your` : "Your"} medicine reminders, messages and SOS are in
          the Sahay+ Android app. This website is for the people who care for you.
        </p>
      </div>

      {release ? (
        <section className={cn(card, "p-5")}>
          <a
            href={release.url}
            className="flex h-14 w-full items-center justify-center rounded-full bg-primary px-6 text-lg font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Download for Android
          </a>
          <p className="mt-2 text-center text-muted-foreground">Version {release.version}, for Android 8 or newer</p>
          <ol className="mt-5 list-decimal space-y-2 pl-6 text-lg">
            <li>Open this page on the Android phone and tap Download.</li>
            <li>Open the downloaded file. If the phone asks, allow your browser to install apps.</li>
            <li>Tap Install, then turn off that permission again.</li>
          </ol>
          <p className="mt-4 text-muted-foreground">
            Updating? Install it over the old one. Your sign-in and alarms stay. Don't uninstall first.
          </p>
          {release.sha256 && (
            <details className="mt-3 text-sm text-muted-foreground">
              <summary className="cursor-pointer py-2">Check the file (SHA-256)</summary>
              <code className="break-all">{release.sha256}</code>
            </details>
          )}
        </section>
      ) : (
        checked && <p className={cn(card, "p-5 text-lg")}>The download isn't ready yet. Please check again soon.</p>
      )}

      <p className={cn(card, "p-5 text-lg")}>
        Sign in to the app with the same email and password. Everything you already have is there.
      </p>

      {!user && (
        <button type="button" onClick={() => router.push("/login")} className={cn(linkButton, "min-h-12 text-lg")}>
          I look after someone. Sign in on the web
        </button>
      )}
      {user && <button
        type="button"
        onClick={() => {
          logout();
          router.push("/login");
        }}
        className={cn(quietButton, "h-12 text-base")}
      >
        Sign out
      </button>}
      </div>
    </AuthShell>
  );
}
