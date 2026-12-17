// The only module that reads or writes browser storage. Call it from effects or
// event handlers only (never during render), so server rendering stays in step.

export type Theme = "dark" | "light";

const THEME_KEY = "case-closed:theme";

export function loadTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null;
  }
}

export function saveTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage can be blocked; the theme then lasts for this visit only.
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle("dark", theme === "dark");
}
