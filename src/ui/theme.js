// Theme application. The theme name is stored by the product through
// BladeCore storage (key "theme"); this module only applies it to a document.

export const THEMES = Object.freeze(["dark", "light", "system"]);

/**
 * Apply a theme by setting data-theme on <html>. Unknown values fall back to
 * dark. "system" is handled entirely by CSS (prefers-color-scheme), so no
 * script has to stay running to follow OS changes. If matchMedia is missing
 * (so the system preference cannot be read), "system" falls back to dark and
 * the function reports the effective theme.
 */
export function applyTheme(theme, doc = document) {
  let effective = THEMES.includes(theme) ? theme : "dark";
  if (effective === "system" && typeof globalThis.matchMedia !== "function") effective = "dark";
  doc.documentElement.setAttribute("data-theme", effective);
  return effective;
}

/** Read the theme from storage (or defaults) and apply it. */
export async function initTheme(storage, doc = document) {
  let theme = "dark";
  try {
    theme = await storage.get("theme");
  } catch (err) {
    // Storage failure must never break rendering; stay on the default theme.
  }
  return applyTheme(theme, doc);
}
