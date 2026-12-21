// Feature detection for Chrome, Edge and Brave. Prefer detecting an API over
// guessing from the user agent. Detection never pretends an API exists: each
// helper returns false when the API (or the permission that exposes it) is
// missing. Helpers read the global `chrome` lazily so tests can inject a fake.

function api(root) {
  return root ?? globalThis.chrome;
}

const has = (obj, ...path) => {
  let cur = obj;
  for (const key of path) {
    if (cur === undefined || cur === null || !(key in Object(cur))) return false;
    cur = cur[key];
  }
  return cur !== undefined && cur !== null;
};

export const supportsStorage = (root) => has(api(root), "storage", "local");
export const supportsSyncStorage = (root) => has(api(root), "storage", "sync");
export const supportsSessionStorage = (root) => has(api(root), "storage", "session");
export const supportsRuntimeMessaging = (root) => has(api(root), "runtime", "sendMessage");
export const supportsAlarms = (root) => has(api(root), "alarms", "create");
export const supportsNotifications = (root) => has(api(root), "notifications", "create");
export const supportsOffscreenDocuments = (root) => has(api(root), "offscreen", "createDocument");
export const supportsIdentity = (root) => has(api(root), "identity", "launchWebAuthFlow");
export const supportsOptionalPermissions = (root) => has(api(root), "permissions", "request");

/** Whether the "system" theme option can be implemented (needs matchMedia). */
export function supportsSystemTheme() {
  return typeof globalThis.matchMedia === "function";
}

/**
 * Report every detected capability. Safe to call in any context.
 * Browser name is derived from userAgentData brands only when present; the
 * result is "unknown" rather than a guess.
 */
export function getCapabilityReport(root) {
  const c = api(root);
  return {
    manifestVersion: typeof c?.runtime?.getManifest === "function" ? c.runtime.getManifest()?.manifest_version ?? null : null,
    browser: detectBrowser(),
    apis: {
      storageLocal: supportsStorage(c),
      storageSync: supportsSyncStorage(c),
      storageSession: supportsSessionStorage(c),
      runtimeMessaging: supportsRuntimeMessaging(c),
      alarms: supportsAlarms(c),
      notifications: supportsNotifications(c),
      offscreenDocuments: supportsOffscreenDocuments(c),
      identity: supportsIdentity(c),
      optionalPermissions: supportsOptionalPermissions(c),
      systemTheme: supportsSystemTheme(),
    },
  };
}

/**
 * Best-effort browser identification from User-Agent Client Hints. Brave
 * deliberately hides itself in many contexts, so "unknown" is a valid answer.
 */
export function detectBrowser() {
  const brands = globalThis.navigator?.userAgentData?.brands;
  if (!Array.isArray(brands)) return { name: "unknown", version: null };
  const order = ["Microsoft Edge", "Brave", "Google Chrome"];
  for (const name of order) {
    const hit = brands.find((b) => b.brand === name);
    if (hit) return { name, version: hit.version ?? null };
  }
  const chromium = brands.find((b) => b.brand === "Chromium");
  return chromium ? { name: "Chromium-based", version: chromium.version ?? null } : { name: "unknown", version: null };
}
