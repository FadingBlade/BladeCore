import { h, button, card, select, toggle, settingsRow, alert, confirmDialog, applyTheme } from "../../vendor/bladecore/ui/index.js";
import { supportsSystemTheme } from "../../vendor/bladecore/core/index.js";
import { downloadJson, reportError } from "../context.js";

export function buildSettingsTab(ctx) {
  const { settings, toaster } = ctx;
  const root = h("div", { class: "bt-stack" });
  const status = h("div", { "aria-live": "polite" });

  const options = [{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }];
  if (supportsSystemTheme()) options.push({ value: "system", label: "System (follow OS)" });
  const theme = select({ label: "Theme", options });
  const debug = toggle({ label: "Debug logging" });

  async function load() {
    try {
      theme.input.value = await settings.get("theme");
      debug.input.checked = await settings.get("debugLogging");
      status.replaceChildren();
    } catch (err) {
      status.replaceChildren(alert({ kind: "danger", message: reportError(ctx, err, "Settings could not be loaded.") }));
    }
  }

  theme.input.addEventListener("change", async () => {
    try {
      await settings.set("theme", theme.input.value);
      applyTheme(theme.input.value);
      toaster.show({ kind: "success", message: "Theme saved." });
    } catch (err) {
      await load();
      toaster.show({ kind: "danger", message: reportError(ctx, err, "The theme could not be saved.") });
    }
  });

  debug.input.addEventListener("change", async () => {
    try {
      await settings.set("debugLogging", debug.input.checked);
      ctx.logger.setLevel(debug.input.checked ? "debug" : "info");
      toaster.show({ kind: "success", message: `Debug logging ${debug.input.checked ? "on" : "off"}.` });
    } catch (err) {
      await load();
      toaster.show({ kind: "danger", message: reportError(ctx, err, "The setting could not be saved.") });
    }
  });

  const exportBtn = button({
    label: "Export settings",
    onClick: async () => {
      try {
        downloadJson("bladetest-settings.json", await settings.exportSettings());
      } catch (err) {
        toaster.show({ kind: "danger", message: reportError(ctx, err, "Settings could not be exported.") });
      }
    },
  });

  const fileInput = h("input", { type: "file", accept: "application/json,.json", class: "blade-visually-hidden", id: "bt-import-file", tabindex: "-1" });
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (!file) return;
    if (file.size > 100_000) {
      toaster.show({ kind: "danger", message: "That file is too large to be a settings export." });
      return;
    }
    try {
      // Imported text is parsed as data and validated key by key; nothing in it is ever executed.
      const result = await settings.importSettings(await file.text());
      await load();
      applyTheme(await settings.get("theme"));
      toaster.show({ kind: "success", message: `Imported ${result.imported} settings.` });
    } catch (err) {
      toaster.show({ kind: "danger", message: reportError(ctx, err, "The file could not be imported.") });
    }
  });
  const importBtn = button({ label: "Import settings…", onClick: () => fileInput.click() });

  const resetBtn = button({
    label: "Reset to defaults",
    variant: "danger",
    onClick: async () => {
      if (!(await confirmDialog({ title: "Reset all settings?", message: "This restores every BladeTest setting to its default. It cannot be undone.", confirmLabel: "Reset settings", danger: true }))) return;
      try {
        await settings.resetToDefaults();
        await load();
        applyTheme(await settings.get("theme"));
        ctx.logger.setLevel("info");
        toaster.show({ kind: "success", message: "Settings were reset to defaults." });
      } catch (err) {
        toaster.show({ kind: "danger", message: reportError(ctx, err, "Settings could not be reset.") });
      }
    },
  });

  root.append(
    status,
    card({
      title: "Preferences",
      children: [
        settingsRow({ title: "Theme", description: "Dark is the default.", control: theme.element }),
        settingsRow({ title: "Debug logging", description: "Off by default. Entries stay on this device.", control: debug.element }),
      ],
    }),
    card({
      title: "Backup and reset",
      children: [
        h("p", { class: "blade-muted" }, "Exports contain preferences only: no tokens, no account data."),
        h("div", { class: "bt-actions" }, exportBtn, importBtn, fileInput, resetBtn),
      ],
    })
  );
  load();
  return root;
}
