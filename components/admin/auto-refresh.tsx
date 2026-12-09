"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Live activity (BP §5.1): re-renders the page every few seconds, with a pause switch. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  const [on, setOn] = useState(true);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [on, seconds, router]);
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <input type="checkbox" className="size-3.5 accent-[var(--primary)]" checked={on} onChange={(e) => setOn(e.target.checked)} /> Live updates
    </label>
  );
}
