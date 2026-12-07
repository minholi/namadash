import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";

const KEY = "namadash:theme";
const listeners = new Set<() => void>();
const media = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;

function systemTheme(): Theme {
  return media?.matches ? "dark" : "light";
}

export function getThemePreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
}

/** Reflete a preferência no `<html>`, no `<meta name="color-scheme">` e na UI nativa do navegador. */
function apply() {
  if (typeof document === "undefined") return;
  const preference = getThemePreference();
  const resolved = preference === "system" ? systemTheme() : preference;
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.style.colorScheme = preference === "system" ? "light dark" : preference;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", preference === "system" ? "light dark" : preference);
  listeners.forEach((listener) => listener());
}

export function setThemePreference(preference: ThemePreference) {
  try {
    if (preference === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, preference);
  } catch {
    // modo privado: a escolha vale para esta sessão
  }
  apply();
}

/** Sistema → claro → escuro → sistema. */
export function cycleTheme() {
  const preference = getThemePreference();
  setThemePreference(preference === "system" ? "light" : preference === "light" ? "dark" : "system");
}

function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

const currentTheme = (): Theme => (document.documentElement.classList.contains("dark") ? "dark" : "light");

/** Tema resolvido (claro ou escuro), usado também pelos gráficos do A2UI. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, currentTheme, () => "light");
}

/** Preferência escolhida: "system", "light" ou "dark". */
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, getThemePreference, () => "system");
}

if (media) {
  media.addEventListener("change", () => {
    if (getThemePreference() === "system") apply();
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) apply();
  });
  apply();
}
