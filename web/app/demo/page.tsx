"use client";

/**
 * @file page.tsx
 * @description Opens the example family, without an account.  Loads the
 * dashboard afresh, so nothing of a real sign-in is still in memory.
 */

import { useEffect } from "react";
import { LoadingScreen } from "@/components/loading-screen";
import { enterDemo } from "@/lib/demo-mode";

export default function DemoPage() {
  useEffect(() => {
    enterDemo();
    window.location.replace("/dashboard");
  }, []);
  return <LoadingScreen />;
}
