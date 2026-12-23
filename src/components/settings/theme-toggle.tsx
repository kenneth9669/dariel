"use client";

import { useSyncExternalStore } from "react";

export type AppTheme = "light" | "dark";

const THEME_STORAGE_KEY = "vapestock-theme";
const THEME_EVENT = "vapestock-theme-change";

function getClientTheme(): AppTheme {
  if (typeof window === "undefined") {
    return "light";
  }
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark"
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

function getServerTheme(): AppTheme {
  return "light";
}

function subscribeTheme(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener(THEME_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(THEME_EVENT, handler);
  };
}

function applyTheme(next: AppTheme) {
  const isDark = next === "dark";
  document.documentElement.classList.toggle("dark", isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", isDark ? "#0f172a" : "#ffffff");
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getClientTheme,
    getServerTheme
  );

  return (
    <div
      role="group"
      aria-label="Theme selection"
      className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950"
    >
      <button
        type="button"
        aria-pressed={theme === "light"}
        onClick={() => applyTheme("light")}
        className={[
          "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors",
          theme === "light"
            ? "bg-white text-slate-900 shadow-2xs"
            : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100",
        ].join(" ")}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="h-3.5 w-3.5 text-amber-500"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2" />
          <path d="M12 20v2" />
          <path d="m4.93 4.93 1.41 1.41" />
          <path d="m17.66 17.66 1.41 1.41" />
          <path d="M2 12h2" />
          <path d="M20 12h2" />
          <path d="m6.34 17.66-1.41 1.41" />
          <path d="m19.07 4.93-1.41 1.41" />
        </svg>
        <span>Light</span>
      </button>

      <button
        type="button"
        aria-pressed={theme === "dark"}
        onClick={() => applyTheme("dark")}
        className={[
          "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors",
          theme === "dark"
            ? "bg-slate-900 text-emerald-400 shadow-2xs dark:bg-emerald-500 dark:text-slate-950"
            : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100",
        ].join(" ")}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="h-3.5 w-3.5"
        >
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
        <span>Dark</span>
      </button>
    </div>
  );
}
