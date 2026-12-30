"use client";

/**
 * @file language-settings.tsx
 * @description The language a caregiver reads messages in.
 */

import { useState } from "react";
import { api } from "@/lib/api";
import { LANGUAGES, type Lang } from "@/lib/language";
import { useSahay } from "@/lib/sahay-context";
import { cn } from "@/lib/utils";
import { card, field } from "@/components/caregiver/ui";

export function LanguageSettings() {
  const { user } = useSahay();
  const [chosen, setChosen] = useState<Lang | null>(null);
  const [error, setError] = useState("");

  const change = async (language: Lang) => {
    setChosen(language);
    setError("");
    try {
      await api.auth.setLanguage(language);
    } catch (e: any) {
      setChosen(null);
      setError(e?.message || "That didn't work. Try again.");
    }
  };

  return (
    <section className={cn(card, "p-6")}>
      <label htmlFor="language" className="text-lg font-semibold">
        Language for messages
      </label>
      <p className="mb-3 text-sm text-muted-foreground">
        New messages in another language are translated for you. You can always see the original.
      </p>
      <select
        id="language"
        value={chosen ?? user?.language ?? "en"}
        onChange={(e) => change(e.target.value as Lang)}
        className={field}
      >
        {LANGUAGES.map((l) => (
          <option key={l.id} value={l.id} lang={l.id}>
            {l.name}
          </option>
        ))}
      </select>
      {error && (
        <p role="alert" className="mt-2 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
