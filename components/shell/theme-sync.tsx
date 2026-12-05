"use client";

import { useTheme } from "next-themes";
import { useEffect } from "react";

/** Applies the theme saved in the user's settings, so it follows them across devices. */
export function ThemeSync({ theme }: { theme: "system" | "light" | "dark" | undefined }) {
  const { theme: current, setTheme } = useTheme();
  useEffect(() => {
    if (theme && current !== undefined && current !== theme) setTheme(theme);
    // Only when the saved preference changes; local toggles are written back by the settings page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);
  return null;
}
