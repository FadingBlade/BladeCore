import { h, button, setButtonLoading, card, alert, toggle, textInput } from "../../vendor/bladecore/ui/index.js";
import { sendRequest, supportsNotifications } from "../../vendor/bladecore/core/index.js";
import { validateUrl } from "../../vendor/bladecore/utilities/validation.js";
import { reportError } from "../context.js";

export function buildNetworkTab(ctx) {
  const { settings, toaster } = ctx;
  const result = h("div", { "aria-live": "polite" });
  const showResult = (node) => result.replaceChildren(node);

  // ---- API connectivity test (disabled by default, never automatic) ----
  const enabled = toggle({ label: "Enable the API connectivity test" });
  const url = textInput({
    label: "Development endpoint (base URL)",
    placeholder: "https://your-dev-endpoint.example",
    hint: "The test requests GET /health on this server. Use https, or http on localhost for local development. No FadingBlade endpoint is built in.",
  });
  const runBtn = button({ label: "Run connectivity test", variant: "primary" });

  async function load() {
    try {
      enabled.input.checked = await settings.get("apiTestEnabled");
      url.input.value = await settings.get("apiTestUrl");
    } catch (err) {
      showResult(alert({ kind: "danger", message: reportError(ctx, err, "Settings could not be loaded.") }));
    }
    sync();
  }
  function sync() {
    runBtn.disabled = !enabled.input.checked;
    url.input.disabled = !enabled.input.checked;
  }

  enabled.input.addEventListener("change", async () => {
    sync();
    try {
      await settings.set("apiTestEnabled", enabled.input.checked);
    } catch (err) {
      enabled.input.checked = !enabled.input.checked;
      sync();
      toaster.show({ kind: "danger", message: reportError(ctx, err, "The setting could not be saved.") });
    }
  });

  runBtn.addEventListener("click", async () => {
    const check = validateUrl(url.input.value.trim(), { allowLocalHttp: true });
    if (!check.ok) {
      showResult(alert({ kind: "warning", message: check.error }));
      return;
    }
    if (!navigator.onLine) {
      showResult(alert({ kind: "warning", title: "Offline", message: "You appear to be offline. Local features still work; try the test again when you are connected." }));
      return;
    }
    setButtonLoading(runBtn, true);
    try {
      // Ask for the optional host permission FIRST: it must run directly inside the
      // click so the browser treats it as a user gesture.
      const origins = [`${check.url.protocol}//${check.url.hostname}/*`];
      let granted = false;
      try {
        granted = (await chrome.permissions.contains({ origins })) || (await chrome.permissions.request({ origins }));
      } catch (err) {
        ctx.logger.warn("Permission request failed", { error: err });
      }
      if (!granted) {
        showResult(alert({ kind: "info", title: "Permission not granted", message: "The test was not run. BladeTest only contacts a server you explicitly approve." }));
        return;
      }
      try {
        await settings.set("apiTestUrl", url.input.value.trim());
        const outcome = await sendRequest("api.test", { url: check.url.toString() }, { timeoutMs: 15000 });
        showResult(
          outcome.ok
            ? alert({ kind: "success", message: "The server responded successfully." })
            : alert({ kind: outcome.code === "permission" || outcome.code === "disabled" ? "warning" : "danger", title: outcome.code, message: outcome.message })
        );
      } catch (err) {
        showResult(alert({ kind: "danger", message: reportError(ctx, err, "The background worker did not respond.") }));
      }
    } finally {
      setButtonLoading(runBtn, false);
      sync();
    }
  });

  // ---- Optional permission: notifications ----
  const notifyResult = h("div", { "aria-live": "polite" });
  const notifyBtn = button({
    label: "Enable notifications (optional permission)",
    onClick: async () => {
      let granted = false;
      try {
        granted = await chrome.permissions.request({ permissions: ["notifications"] });
      } catch (err) {
        ctx.logger.warn("Notification permission request failed", { error: err });
      }
      if (!granted) {
        notifyResult.replaceChildren(alert({ kind: "info", title: "Not enabled", message: "Notifications were not allowed. Everything else keeps working." }));
        return;
      }
      if (!supportsNotifications()) {
        notifyResult.replaceChildren(alert({ kind: "warning", message: "Permission granted, but this browser context does not expose the notifications API. Reload the extension and try again." }));
        return;
      }
      chrome.notifications.create({ type: "basic", iconUrl: chrome.runtime.getURL("assets/icon-128.png"), title: "BladeTest", message: "Notifications are enabled." });
      notifyResult.replaceChildren(alert({ kind: "success", message: "Notifications are enabled." }));
    },
  });

  const root = h("div", { class: "bt-stack" },
    card({
      title: "API connectivity test",
      children: [
        alert({ kind: "info", message: "Off by default. Nothing contacts the network unless you turn this on and press the button." }),
        h("div", { class: "blade-divider" }),
        enabled.element,
        h("div", { class: "bt-inline-form" }, url.element, runBtn),
        result,
      ],
    }),
    card({
      title: "Optional permissions",
      children: [
        h("p", {}, "BladeTest requests extra access only when you use a feature that needs it, and degrades gracefully if you decline."),
        h("div", { class: "bt-actions" }, notifyBtn),
        notifyResult,
      ],
    })
  );
  load();
  return root;
}
