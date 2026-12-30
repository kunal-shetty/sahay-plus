"use client";

/**
 * @file demo-bar.tsx
 * @description Says on every page, also a printed one, that these people aren't real.
 */

import { useSahay } from "@/lib/sahay-context";
import { DEMO_USER } from "@/lib/demo-mode";
import { linkButton } from "@/components/caregiver/ui";

export function DemoBar() {
  const { user, logout } = useSahay();
  if (user?.id !== DEMO_USER) return null;
  return (
    <div role="note" className="flex flex-wrap items-center justify-center gap-x-4 bg-sun px-4 py-2 text-center">
      <p>
        <strong>Example.</strong> These people are made up. Try anything; nothing is saved or sent.
      </p>
      <button
        type="button"
        className={`${linkButton} print:hidden`}
        onClick={logout}
      >
        Leave the example
      </button>
    </div>
  );
}
