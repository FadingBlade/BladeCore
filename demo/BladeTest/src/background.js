// BladeTest service worker (privileged context).
//
// Lifecycle notes:
//  - The browser may stop this worker at any time and restart it on the next
//    event. Nothing here is the source of truth: settings live in
//    chrome.storage.local and the wake counter lives in chrome.storage.session.
//  - The message listener is registered SYNCHRONOUSLY at top level (the
//    router.listen() call below). Registering it inside an async function would
//    miss the event that woke the worker.
//  - In-memory values (the log buffer, startedAt) are lost on restart by design.

import { createMessageRouter, getCapabilityReport } from "../vendor/bladecore/core/index.js";
import { createApiClient, ApiError } from "../vendor/bladecore/api/index.js";
import { validateUrl } from "../vendor/bladecore/utilities/validation.js";
import { createContext, syncLogLevel, NAMESPACE } from "./context.js";

const ctx = createContext("worker");
const startedAt = Date.now();
const WAKE_KEY = `${NAMESPACE}:runtime:workerStarts`;

// Persist a wake counter so a worker restart is observable from the UI.
async function recordStart() {
  try {
    const store = chrome.storage.session;
    if (!store) return null;
    const current = (await store.get(WAKE_KEY))[WAKE_KEY] ?? 0;
    await store.set({ [WAKE_KEY]: current + 1 });
    return current + 1;
  } catch (err) {
    ctx.logger.warn("Could not record worker start", { error: err });
    return null;
  }
}

async function readWakeCount() {
  try {
    return chrome.storage.session ? (await chrome.storage.session.get(WAKE_KEY))[WAKE_KEY] ?? null : null;
  } catch (err) {
    return null;
  }
}

const noPayload = (p) => (p === null ? null : "This request takes no payload.");

// Explicit allowlist of actions. Anything not listed is rejected, and none of
// them accept messages from content scripts (this extension has none).
const handlers = {
  "runtime.status": {
    validate: noPayload,
    handle: async () => ({ startedAt, uptimeMs: Date.now() - startedAt, workerStarts: await readWakeCount() }),
  },

  "diagnostics.get": {
    validate: noPayload,
    handle: async () => ctx.logger.exportDiagnostics({ capabilities: getCapabilityReport() }),
  },

  // Opt-in connectivity test. Authorization is enforced HERE, not just in the
  // UI: the feature must be enabled in stored settings, the URL must be
  // HTTPS (or loopback http for local development), and the user must have
  // granted the optional host permission for that origin.
  "api.test": {
    validate: (p) => {
      if (!p || typeof p.url !== "string" || p.url.length > 200) return "url is required";
      return validateUrl(p.url, { allowLocalHttp: true }).ok ? null : "url must be https (or loopback http)";
    },
    handle: async (payload) => {
      if (!(await ctx.settings.get("apiTestEnabled"))) {
        return { ok: false, code: "disabled", message: "The API test is turned off in settings." };
      }
      const url = validateUrl(payload.url, { allowLocalHttp: true }).url;
      const origins = [`${url.protocol}//${url.hostname}/*`];
      if (!(await chrome.permissions.contains({ origins }))) {
        return { ok: false, code: "permission", message: "Permission for this server has not been granted." };
      }
      try {
        const api = createApiClient({
          baseUrl: url.origin,
          allowedHosts: [url.host],
          allowLocalHttp: true,
          timeoutMs: 8000,
          logger: ctx.logger,
        });
        // The path is fixed for the demo; this extension has no other endpoints.
        const body = await api.get("/health");
        return { ok: true, status: "reachable", sample: body && typeof body === "object" ? Object.keys(body).slice(0, 5) : null };
      } catch (err) {
        if (err instanceof ApiError) return { ok: false, code: err.code, message: err.userMessage };
        ctx.logger.error("Unexpected API test failure", { error: err });
        return { ok: false, code: "unknown", message: "The test could not be completed." };
      }
    },
  },
};

const router = createMessageRouter({
  handlers,
  runtimeId: chrome.runtime.id,
  extensionOrigin: chrome.runtime.getURL(""),
  logger: ctx.logger,
});
router.listen(); // synchronous top-level registration

chrome.runtime.onInstalled.addListener((details) => {
  ctx.logger.info("Extension installed or updated", { reason: details.reason });
});

// Re-read the debug preference when it changes (the worker may be asleep
// when it changes; syncLogLevel also runs on every start below).
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[`${NAMESPACE}:s:debugLogging`]) syncLogLevel(ctx);
});

recordStart();
syncLogLevel(ctx);
ctx.logger.info("Service worker started");
