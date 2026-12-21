// BladeTest options page. Each tab is a separate module in ./tabs/.

import { BLADECORE_VERSION } from "../vendor/bladecore/version.js";
import { h, alert, badge, tabs, createToaster, initTheme, applyTheme } from "../vendor/bladecore/ui/index.js";
import { createContext, reportError, syncLogLevel, watchTheme } from "./context.js";
import { buildSettingsTab } from "./tabs/settings-tab.js";
import { buildEventsTab } from "./tabs/events-tab.js";
import { buildNetworkTab } from "./tabs/network-tab.js";
import { buildAccountTab } from "./tabs/account-tab.js";
import { buildDiagnosticsTab } from "./tabs/diagnostics-tab.js";
import { buildComponentsTab } from "./tabs/components-tab.js";

const ctx = createContext("options");
const app = document.getElementById("app");

async function render() {
  const toaster = createToaster();
  ctx.toaster = toaster;
  await syncLogLevel(ctx);
  await initTheme(ctx.settings);
  watchTheme((theme) => applyTheme(theme));

  const sections = [
    { id: "settings", label: "Settings", panel: buildSettingsTab(ctx) },
    { id: "events", label: "Events & logging", panel: buildEventsTab(ctx) },
    { id: "network", label: "Network & permissions", panel: buildNetworkTab(ctx) },
    { id: "account", label: "Account", panel: buildAccountTab(ctx) },
    { id: "diagnostics", label: "Diagnostics", panel: buildDiagnosticsTab(ctx) },
    { id: "components", label: "Components", panel: buildComponentsTab(ctx) },
  ];
  const nav = tabs({ tabs: sections, label: "BladeTest sections" });

  app.replaceChildren(
    h("div", { class: "bt-header" },
      h("h1", {}, "BladeTest"),
      h("div", { class: "bt-actions" }, badge({ kind: "info", text: `BladeCore ${BLADECORE_VERSION}` }), badge({ kind: "info", text: "Developer demonstrator" }))
    ),
    nav.element
  );
}

render().catch((err) => {
  app.replaceChildren(alert({ kind: "danger", message: reportError(ctx, err, "BladeTest could not start.") }));
});
