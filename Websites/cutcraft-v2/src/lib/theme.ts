import { useCallback, useEffect, useState } from "react";

export type Theme = "dark" | "light";
const KEY = "cc-theme";
const BAR: Record<Theme, string> = { dark: "#0a0a0b", light: "#f3f1ea" };

const read = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

/** Dark by default. The choice is remembered; the inline script in index.html applies it before first paint. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(read);

  useEffect(() => {
    // Stay in sync if another tab changes it.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY) return;
      const next: Theme = e.newValue === "light" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      setTheme(next);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const toggle = useCallback(() => {
    const next: Theme = read() === "dark" ? "light" : "dark";
    const root = document.documentElement;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.classList.add("theme-switching");
      window.setTimeout(() => root.classList.remove("theme-switching"), 450);
    }
    root.dataset.theme = next;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR[next]);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* private mode: the choice just won't persist */
    }
    setTheme(next);
  }, []);

  return [theme, toggle];
}
