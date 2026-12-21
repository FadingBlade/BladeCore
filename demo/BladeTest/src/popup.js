// BladeTest popup: a short-lived UI context. It holds no state of its own;
// settings come from storage and background status from a validated message.

import { BLADECORE_VERSION } from "../vendor/bladecore/version.js";
import { sendRequest, supportsSystemTheme } from "../vendor/bladecore/core/index.js";
import { createAuthManager, createMockProvider } from "../vendor/bladecore/auth/index.js";
import {
  h, button, badge, alert, card, select, createToaster, confirmDialog, initTheme, applyTheme,
} from "../vendor/bladecore/ui/index.js";
import { createContext, reportError, syncLogLevel, watchTheme } from "./context.js";

const ctx = createContext("popup");
const app = document.getElementById("app");

function themeOptions() {
  const options = [{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }];
  // Only offer "system" where it can actually be followed.
  if (supportsSystemTheme()) options.push({ value: "system", label: "System (follow OS)" });
  return options;
}

async function render() {
  const toaster = createToaster();
  await syncLogLevel(ctx);
  await initTheme(ctx.settings);
  watchTheme((theme) => applyTheme(theme));

  const auth = createAuthManager({ provider: createMockProvider(), events: ctx.events, logger: ctx.logger });
  let accountBadge;
  try {
    const status = await auth.getStatus();
    accountBadge = status.state === "connected" ? badge({ kind: "info", text: "Connected (mock)" }) : badge({ kind: "info", text: "Guest mode" });
  } catch (err) {
    accountBadge = badge({ kind: "warning", text: "Account state unknown" });
  }

  // ---- Theme ----
  let currentTheme = "dark";
  try {
    currentTheme = await ctx.settings.get("theme");
  } catch (err) {
    app.replaceChildren(alert({ kind: "danger", message: reportError(ctx, err, "Settings are unavailable.") }));
    return;
  }
  const themeSelect = select({
    label: "Theme",
    options: themeOptions(),
    value: currentTheme,
    hint: "Saved locally and applied everywhere in this extension.",
    onChange: async (event) => {
      const previous = currentTheme;
      const next = event.target.value;
      try {
        await ctx.settings.set("theme", next);
        currentTheme = next;
        applyTheme(next);
        // Success is shown only after the write actually succeeded.
        toaster.show({ kind: "success", message: `Theme saved: ${next}.` });
      } catch (err) {
        event.target.value = previous;
        toaster.show({ kind: "danger", message: reportError(ctx, err, "The theme could not be saved.") });
      }
    },
  });

  // ---- Background status (runtime messaging demonstration) ----
  const workerBox = h("dl", { class: "bt-kv" }, h("dt", {}, "Background"), h("dd", {}, "Checking…"));
  async function refreshWorker() {
    try {
      const status = await sendRequest("runtime.status", null, { timeoutMs: 4000 });
      const wakes = status.workerStarts === null ? "not tracked" : String(status.workerStarts);
      workerBox.replaceChildren(
        h("dt", {}, "Worker"), h("dd", {}, `Responding (${Math.round(status.uptimeMs / 1000)}s since start)`),
        h("dt", {}, "Worker starts"), h("dd", {}, wakes)
      );
    } catch (err) {
      ctx.logger.warn("Worker status request failed", { code: err.code });
      workerBox.replaceChildren(h("dt", {}, "Worker"), h("dd", {}, "No response. Local features still work."));
    }
  }

  // ---- Reset ----
  const resetBtn = button({
    label: "Reset to defaults",
    variant: "danger",
    onClick: async () => {
      const confirmed = await confirmDialog({
        title: "Reset all settings?",
        message: "This restores every BladeTest setting to its default. It cannot be undone.",
        confirmLabel: "Reset settings",
        danger: true,
      });
      if (!confirmed) return;
      try {
        await ctx.settings.resetToDefaults();
        currentTheme = await ctx.settings.get("theme");
        themeSelect.input.value = currentTheme;
        applyTheme(currentTheme);
        toaster.show({ kind: "success", message: "Settings were reset to defaults." });
      } catch (err) {
        toaster.show({ kind: "danger", message: reportError(ctx, err, "Settings could not be reset.") });
      }
    },
  });

  const optionsBtn = button({
    label: "Open full options",
    variant: "primary",
    onClick: () => chrome.runtime.openOptionsPage(),
  });

  app.replaceChildren(
    h("div", { class: "bt-header" }, h("h1", {}, "BladeTest"), accountBadge),
    h("dl", { class: "bt-kv" },
      h("dt", {}, "BladeCore"), h("dd", {}, BLADECORE_VERSION),
      h("dt", {}, "BladeTest"), h("dd", {}, chrome.runtime.getManifest().version),
      h("dt", {}, "Account"), h("dd", {}, "Guest mode needs no account; the optional account screen uses a mock provider.")),
    card({ title: "Appearance", children: [themeSelect.element] }),
    card({ title: "Background worker", children: [workerBox] }),
    h("div", { class: "bt-actions" }, optionsBtn, resetBtn)
  );
  refreshWorker();
}

render().catch((err) => {
  app.replaceChildren(alert({ kind: "danger", message: reportError(ctx, err, "BladeTest could not start.") }));
});
