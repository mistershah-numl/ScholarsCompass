"use client";

import { useEffect } from "react";

export const OPP_VIEW_COOKIE = "sc_opp_view";

/** Remembers the chosen list view (cards or table) for this browser (SPEC §F.6). */
export function ViewCookie({ view }: { view: "cards" | "table" | null }) {
  useEffect(() => {
    if (view) writeViewCookie(view);
  }, [view]);
  return null;
}

function writeViewCookie(view: string) {
  document.cookie = `${OPP_VIEW_COOKIE}=${view}; path=/; max-age=31536000; samesite=lax`;
}
