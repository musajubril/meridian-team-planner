"use client";

import { useEffect } from "react";
import { Moon, Sun } from "lucide-react";

const STORAGE_KEY = "color-scheme";

function getSystemScheme(): "light" | "dark" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function getStoredScheme(): "light" | "dark" | null {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === "light" || val === "dark" ? val : null;
  } catch {
    return null;
  }
}

function applySchemeToMeta(scheme: "light" | "dark" | null) {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = scheme ?? "light dark";
  }
}

/**
 * Two-state color-scheme toggle backed by `<meta name="color-scheme">`:
 * - Selects the opposite of the currently rendered scheme.
 * - If that target matches the OS preference, removes the stored override so the site
 *   reverts to following the system preference instead of pinning it.
 * - Syncs across browser tabs via the `storage` event.
 * - Never retroactively clears a stored override when the OS preference changes.
 */
export function ThemeToggle() {
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      const next =
        event.newValue === "light" || event.newValue === "dark"
          ? event.newValue
          : null;
      applySchemeToMeta(next);
    };

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const handleToggle = () => {
    const system = getSystemScheme();
    const stored = getStoredScheme();
    const currentlyRendered = stored ?? system;
    const target: "light" | "dark" = currentlyRendered === "dark" ? "light" : "dark";

    if (target === system) {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Still update the active page scheme even when storage is blocked
      }
      applySchemeToMeta(null);
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, target);
      } catch {
        // Still update the active page scheme even when storage is blocked
      }
      applySchemeToMeta(target);
    }
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      className="btn-secondary inline-flex items-center justify-center w-9 h-9 cursor-pointer"
      title="Toggle light or dark color scheme"
    >
      <span className="theme-icon-to-dark items-center justify-center">
        <Moon className="w-4 h-4" aria-hidden="true" />
        <span className="visually-hidden">Switch to dark theme</span>
      </span>
      <span className="theme-icon-to-light items-center justify-center">
        <Sun className="w-4 h-4" aria-hidden="true" />
        <span className="visually-hidden">Switch to light theme</span>
      </span>
    </button>
  );
}
