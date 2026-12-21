import { h, button, setButtonLoading, card, alert, badge } from "../../vendor/bladecore/ui/index.js";
import { createAuthManager, createMockProvider } from "../../vendor/bladecore/auth/index.js";
import { reportError } from "../context.js";

// Account screen backed by the MOCK provider. No credentials are entered, no
// network request is made, and no real BAC endpoint exists in this extension.
export function buildAccountTab(ctx) {
  const auth = createAuthManager({ provider: createMockProvider({ delayMs: 300 }), events: ctx.events, logger: ctx.logger });
  const statusBox = h("div", { "aria-live": "polite" });
  const connectBtn = button({ label: "Connect (mock account)", variant: "primary" });
  const disconnectBtn = button({ label: "Disconnect" });

  async function refresh() {
    try {
      const status = await auth.getStatus();
      const connected = status.state === "connected";
      const profile = connected ? await auth.getProfile() : null;
      statusBox.replaceChildren(
        h("p", {}, badge({ kind: connected ? "success" : "info", text: connected ? "Connected (mock)" : "Guest mode" })),
        h("p", { class: "blade-muted" }, connected ? `Signed in as: ${profile.displayName}` : "You are using BladeTest as a guest. Every local feature works without an account."),
        status.lastError ? alert({ kind: "warning", message: status.lastError.message }) : null
      );
      connectBtn.hidden = connected;
      disconnectBtn.hidden = !connected;
    } catch (err) {
      statusBox.replaceChildren(alert({ kind: "danger", message: reportError(ctx, err, "Account state could not be read.") }));
    }
  }

  connectBtn.addEventListener("click", async () => {
    setButtonLoading(connectBtn, true);
    try {
      await auth.connect();
    } catch (err) {
      ctx.toaster.show({ kind: "warning", message: err.code ? `Sign-in did not complete (${err.code}).` : "Sign-in did not complete." });
    } finally {
      setButtonLoading(connectBtn, false);
      await refresh();
    }
  });
  disconnectBtn.addEventListener("click", async () => {
    try {
      await auth.disconnect();
      ctx.toaster.show({ kind: "success", message: "Disconnected. Back in guest mode." });
    } catch (err) {
      ctx.toaster.show({ kind: "danger", message: reportError(ctx, err, "Could not disconnect.") });
    }
    await refresh();
  });

  const root = h("div", { class: "bt-stack" },
    alert({ kind: "warning", title: "Mock provider", message: "Development only. This screen simulates a sign-in so the framework can be tested. It does not contact Blade Account Card and handles no real credentials." }),
    card({ title: "Account", children: [statusBox, h("div", { class: "bt-actions" }, connectBtn, disconnectBtn)] }),
    card({
      title: "Production BAC",
      children: [h("p", { class: "blade-muted" }, "Not configured. The real BAC endpoints, client ID, scopes and token format must be confirmed before the production adapter can be enabled. See docs/BAC_INTEGRATION.md in the BladeCore repository.")],
    })
  );
  refresh();
  return root;
}
