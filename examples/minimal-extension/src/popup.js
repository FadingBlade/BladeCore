// A complete BladeCore extension popup in about 20 lines:
// namespaced settings storage + BladeUI components + theming.
import { createStorage, BASE_DEFAULTS, BASE_SCHEMA } from "../vendor/bladecore/storage/index.js";
import { h, card, select, initTheme, applyTheme } from "../vendor/bladecore/ui/index.js";

const settings = createStorage({ namespace: "minimalexample", defaults: BASE_DEFAULTS, schema: BASE_SCHEMA });
await initTheme(settings);

const theme = select({
  label: "Theme",
  options: [{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }],
  value: await settings.get("theme"),
  onChange: async (event) => {
    await settings.set("theme", event.target.value); // persisted in chrome.storage.local
    applyTheme(event.target.value);
  },
});

document.getElementById("app").append(h("h1", {}, "Minimal example"), card({ title: "Appearance", children: [theme.element] }));
