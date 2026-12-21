import { BLADECORE_VERSION } from "../../vendor/bladecore/version.js";
import { h, button, setButtonLoading, card, alert, badge } from "../../vendor/bladecore/ui/index.js";
import { getCapabilityReport, sendRequest } from "../../vendor/bladecore/core/index.js";
import { createStorage } from "../../vendor/bladecore/storage/index.js";
import { validateReleaseMetadata } from "../../vendor/bladecore/updates/index.js";
import { compareVersions } from "../../vendor/bladecore/updates/version.js";
import { downloadJson, reportError } from "../context.js";

const API_LABELS = {
  storageLocal: "chrome.storage.local",
  storageSync: "chrome.storage.sync",
  storageSession: "chrome.storage.session",
  runtimeMessaging: "Runtime messaging",
  alarms: "chrome.alarms (needs permission)",
  notifications: "chrome.notifications (optional permission)",
  offscreenDocuments: "Offscreen documents (needs permission)",
  identity: "chrome.identity (needs permission)",
  optionalPermissions: "Optional permissions API",
  systemTheme: "System theme detection",
};

function table(headers, rows) {
  return h("table", { class: "bt-table" },
    h("thead", {}, h("tr", {}, headers.map((t) => h("th", { scope: "col" }, t)))),
    h("tbody", {}, rows.map((cells) => h("tr", {}, cells.map((c) => h("td", {}, c)))))
  );
}

const status = (ok, yes = "Available", no = "Not available") => badge({ kind: ok ? "success" : "warning", text: ok ? yes : no });

export function buildDiagnosticsTab(ctx) {
  const body = h("div", { class: "bt-stack", "aria-live": "polite" });
  const refreshBtn = button({ label: "Run checks", variant: "primary" });
  const exportBtn = button({ label: "Export diagnostics" });
  let latest = null;

  async function probeStorage() {
    // Uses a separate namespace so the user's settings are never touched.
    const probe = createStorage({ namespace: "bladetest-probe", defaults: { probe: "none" }, schema: { probe: { type: "string" } } });
    try {
      await probe.set("probe", "ok");
      return (await probe.get("probe")) === "ok";
    } catch (err) {
      return false;
    } finally {
      try { await probe.clearNamespace(); } catch (err) { /* nothing to clean up */ }
    }
  }

  async function run() {
    setButtonLoading(refreshBtn, true);
    try {
      const manifest = chrome.runtime.getManifest();
      const caps = getCapabilityReport();
      let worker = null;
      let workerStatus = null;
      try {
        workerStatus = await sendRequest("runtime.status", null, { timeoutMs: 4000 });
        worker = await sendRequest("diagnostics.get", null, { timeoutMs: 4000 });
      } catch (err) {
        ctx.logger.warn("Worker diagnostics unavailable", { code: err.code });
      }
      const meta = { product: "BladeTest", version: manifest.version, bladeCoreVersion: BLADECORE_VERSION, minimumBladeCoreVersion: "1.0.0", manifestVersion: 3, releaseChannel: "stable" };
      const metaCheck = validateReleaseMetadata(meta);
      const compat = [
        ["Manifest V3", caps.manifestVersion === 3],
        ["chrome.storage.local available", caps.apis.storageLocal],
        ["Settings write/read probe (separate namespace)", await probeStorage()],
        ["Runtime messaging available", caps.apis.runtimeMessaging],
        ["Background worker responds to a validated message", workerStatus !== null],
        ["Release metadata is valid", metaCheck.ok],
        ["Bundled BladeCore meets the declared minimum", compareVersions(BLADECORE_VERSION, meta.minimumBladeCoreVersion) >= 0],
      ];
      latest = { caps, compat: compat.map(([name, ok]) => ({ name, ok })), worker, workerStatus };

      const browser = caps.browser;
      body.replaceChildren(
        card({
          title: "Browser",
          children: [
            table(["Item", "Value"], [
              ["Browser (from client hints)", browser.name === "unknown" ? "Unknown (not reliably detectable)" : `${browser.name} ${browser.version ?? ""}`.trim()],
              ["BladeTest version", manifest.version],
              ["BladeCore version (bundled)", BLADECORE_VERSION],
              ["Manifest version", String(caps.manifestVersion ?? "unknown")],
            ]),
          ],
        }),
        card({ title: "API capability report", children: [table(["API", "Status"], Object.entries(API_LABELS).map(([key, label]) => [label, status(caps.apis[key])]))] }),
        card({ title: "Framework compatibility report", children: [table(["Check", "Result"], compat.map(([name, ok]) => [name, status(ok, "Pass", "Fail")]))] }),
        card({
          title: "Background worker",
          children: [worker ? h("p", {}, `Responding. Worker starts this browser session: ${workerStatus.workerStarts ?? "not tracked"}.`) : alert({ kind: "warning", message: "The background worker did not respond. This page's own checks above still ran." })],
        })
      );
    } catch (err) {
      body.replaceChildren(alert({ kind: "danger", message: reportError(ctx, err, "Diagnostics could not run.") }));
    } finally {
      setButtonLoading(refreshBtn, false);
    }
  }

  refreshBtn.addEventListener("click", run);
  exportBtn.addEventListener("click", () => {
    if (!latest) {
      ctx.toaster.show({ kind: "warning", message: "Run the checks first." });
      return;
    }
    // exportDiagnostics redacts secrets and strips URL queries. Review before sharing anyway.
    downloadJson("bladetest-diagnostics.json", {
      page: ctx.logger.exportDiagnostics({ capabilities: latest.caps, compatibility: latest.compat }),
      worker: latest.worker,
    });
    ctx.toaster.show({ kind: "info", message: "Diagnostics saved to a file on this device. Nothing was sent anywhere." });
  });

  run();
  return h("div", { class: "bt-stack" },
    h("div", { class: "bt-actions" }, refreshBtn, exportBtn),
    alert({ kind: "info", message: "Diagnostics are generated locally and exported only when you press Export. They are sanitized, but review the file before sharing it." }),
    body
  );
}
