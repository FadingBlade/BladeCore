// Shared setup for every BladeTest context (popup, options, service worker).
// Each context builds its own logger, event bus and settings handle: nothing
// is shared in memory between contexts. They coordinate only through
// chrome.storage and validated runtime messages.

import { createLogger } from "../vendor/bladecore/logging/index.js";
import { createEventBus } from "../vendor/bladecore/core/index.js";
import { createStorage, BASE_DEFAULTS, BASE_SCHEMA } from "../vendor/bladecore/storage/index.js";
import { randomId } from "../vendor/bladecore/utilities/ids.js";

export const NAMESPACE = "bladetest";
export const THEME_STORAGE_KEY = `${NAMESPACE}:s:theme`;

export const DEFAULTS = Object.freeze({
  ...BASE_DEFAULTS,
  apiTestEnabled: false, // network feature is opt-in and off by default
  apiTestUrl: "",
});

export const SCHEMA = Object.freeze({
  ...BASE_SCHEMA,
  apiTestEnabled: { type: "boolean" },
  apiTestUrl: { type: "string", maxLength: 200 },
});

export function createContext(moduleName) {
  const logger = createLogger({ module: moduleName });
  const events = createEventBus({ logger });
  const settings = createStorage({ namespace: NAMESPACE, area: "local", defaults: DEFAULTS, schema: SCHEMA, version: 1, logger, events });
  return { logger, events, settings };
}

/** Apply the stored debug-logging preference to a logger. Never throws. */
export async function syncLogLevel(ctx) {
  try {
    ctx.logger.setLevel((await ctx.settings.get("debugLogging")) ? "debug" : "info");
  } catch (err) {
    // Keep the default level if storage is unavailable.
  }
}

/**
 * Turn an error into a short user message plus a reference ID. The technical
 * details go to the (redacted, local-only) log under the same reference; the
 * user never sees a stack trace.
 */
export function reportError(ctx, err, fallback = "Something went wrong.") {
  const ref = randomId(3);
  ctx.logger.error("Operation failed", { ref, error: err });
  const message = err && typeof err.userMessage === "string" ? err.userMessage : err && err.name === "StorageError" ? err.message : fallback;
  return `${message} (Reference ${ref})`;
}

/** Keep an open page in sync when another context changes the theme. */
export function watchTheme(apply) {
  if (!globalThis.chrome?.storage?.onChanged) return;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[THEME_STORAGE_KEY]) apply(changes[THEME_STORAGE_KEY].newValue ?? DEFAULTS.theme);
  });
}

/** Offer a JSON object as a file download from an extension page. */
export function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
