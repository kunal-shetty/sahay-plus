"use client";

/** @file page.tsx  What Sahay+ keeps, who sees it and how to take it back. Open to everyone. */

import { useState } from "react";
import { AuthShell } from "@/components/auth-shell";
import { ConsentWords } from "@/components/consent-screen";
import type { Lang } from "@/lib/language";

export default function PrivacyPage() {
  const [lang, setLang] = useState<Lang>("en");
  return (
    <AuthShell title="Care, even from far away" text="You decide what is kept, and you can take it back.">
      <ConsentWords lang={lang} onLang={setLang} />
    </AuthShell>
  );
}
