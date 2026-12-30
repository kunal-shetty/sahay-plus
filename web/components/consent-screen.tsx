"use client";

/**
 * @file consent-screen.tsx
 * @description What Sahay+ keeps and who sees it: the question before the first
 * use, and the same words for anyone to read at /privacy.
 */

import { type ReactNode, useState } from "react";
import { usePathname } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { card, quietButton } from "@/components/caregiver/ui";
import { api } from "@/lib/api";
import { CONSENT_VERSION, consentText } from "@/lib/consent";
import { LANGUAGES, type Lang } from "@/lib/language";
import { useSahay } from "@/lib/sahay-context";
import { cn } from "@/lib/utils";

/** The text itself, with a choice of language above it. */
export function ConsentWords({ lang, onLang }: { lang: Lang; onLang: (lang: Lang) => void }) {
  const words = consentText[lang];
  return (
    <div lang={lang}>
      <div role="group" aria-label="Language" className="mb-6 flex flex-wrap gap-2">
        {LANGUAGES.map((l) => (
          <button
            key={l.id}
            type="button"
            lang={l.id}
            aria-pressed={l.id === lang}
            onClick={() => onLang(l.id)}
            className={cn(quietButton, "h-12 text-base", l.id === lang && "border-primary bg-secondary")}
          >
            {l.name}
          </button>
        ))}
      </div>
      <h1 className="text-3xl font-extrabold">{words.title}</h1>
      <p className="mt-2 text-lg text-muted-foreground">{words.intro}</p>
      <dl className={cn(card, "mt-6 divide-y divide-border px-5")}>
        {words.points.map((p) => (
          <div key={p.title} className="py-4">
            <dt className="font-semibold">{p.title}</dt>
            <dd className="mt-1 text-muted-foreground">{p.text}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ConsentScreen() {
  const { user, logout, refreshProfile } = useSahay();
  const [lang, setLang] = useState<Lang>(user?.language ?? "en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const words = consentText[lang];

  const agree = async () => {
    setBusy(true);
    setError("");
    try {
      await api.auth.consent(CONSENT_VERSION, lang);
      await refreshProfile();
    } catch (e: any) {
      setError(e?.message || "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Care, even from far away" text="You decide what is kept, and you can take it back.">
      <ConsentWords lang={lang} onLang={setLang} />
      <button
        type="button"
        onClick={agree}
        disabled={busy}
        className="mt-6 h-14 w-full rounded-full bg-primary px-6 text-lg font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-secondary disabled:text-muted-foreground"
      >
        {words.agree}
      </button>
      {error && (
        <p role="alert" className="mt-3 font-medium text-destructive">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={logout}
        className="mt-2 min-h-12 w-full rounded-lg text-lg font-medium text-primary hover:underline"
      >
        {words.leave}
      </button>
    </AuthShell>
  );
}

/** Nothing else opens for a signed-in person who hasn't agreed yet. */
export function ConsentGate({ children }: { children: ReactNode }) {
  const { user } = useSahay();
  const path = usePathname();
  const open = path === "/privacy" || path === "/reset-password";
  return user && !user.consented && !open ? <ConsentScreen /> : children;
}
