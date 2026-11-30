"use client";

import { useEffect } from "react";
import { THEME_EVENT, applyTheme, isDark, readTheme } from "@/lib/theme";

// Mounted by the signed-in app's layouts: applies the student's theme, follows the device when they chose
// "Match my device", and turns dark off again on the way out (the landing page stays light).
export function ThemeSync() {
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => applyTheme(isDark(readTheme()));
    update();
    media.addEventListener("change", update);
    window.addEventListener(THEME_EVENT, update);
    window.addEventListener("storage", update);
    return () => {
      media.removeEventListener("change", update);
      window.removeEventListener(THEME_EVENT, update);
      window.removeEventListener("storage", update);
      applyTheme(false);
    };
  }, []);
  return null;
}
