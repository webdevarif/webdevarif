"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-reads the page every few seconds while `on` is true (an agent is working), so progress moves by itself. */
export function AutoRefresh({ on, seconds = 15 }: { on: boolean; seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [on, seconds, router]);
  return null;
}
