// Showcase of every required BladeUI component.
import {
  h, button, setButtonLoading, iconButton, card, panel, divider, spinner, textInput, textarea, select,
  checkbox, toggle, settingsRow, tabs, alert, badge, emptyState, openDialog, withTooltip,
} from "../../vendor/bladecore/ui/index.js";

const section = (title, ...children) => card({ title, headingLevel: 3, children });

export function buildComponentsTab(ctx) {
  const loadingBtn = button({ label: "Loading button", variant: "primary" });
  loadingBtn.addEventListener("click", () => {
    setButtonLoading(loadingBtn, true);
    setTimeout(() => setButtonLoading(loadingBtn, false), 1500);
  });

  const dialogResult = h("p", { class: "blade-muted", role: "status" });
  const dialogBtn = button({
    label: "Open dialog",
    onClick: async () => {
      const value = await openDialog({
        title: "Example dialog",
        body: "Focus is trapped inside, Escape closes it, and focus returns to the button that opened it.",
        dismissValue: "dismissed",
        actions: [{ label: "Cancel", value: "cancelled" }, { label: "OK", value: "confirmed", variant: "primary" }],
      });
      dialogResult.textContent = `Dialog result: ${value}`;
    },
  });

  const toastBtn = button({
    label: "Show toasts",
    onClick: () => {
      ctx.toaster.show({ kind: "info", message: "An informational toast." });
      ctx.toaster.show({ kind: "success", message: "A success toast." });
      ctx.toaster.show({ kind: "warning", message: "A warning toast." });
      ctx.toaster.show({ kind: "danger", message: "An error toast stays until dismissed." });
    },
  });

  const nested = tabs({
    label: "Example tabs",
    tabs: [
      { id: "one", label: "One", panel: h("p", {}, "First panel. Use the arrow keys to move between tabs.") },
      { id: "two", label: "Two", panel: h("p", {}, "Second panel.") },
      { id: "three", label: "Three", panel: h("p", {}, "Third panel.") },
    ],
  });

  return h("div", { class: "bt-stack" },
    section("Buttons",
      h("div", { class: "bt-actions" },
        button({ label: "Primary", variant: "primary" }), button({ label: "Secondary" }), button({ label: "Quiet", variant: "quiet" }),
        button({ label: "Danger", variant: "danger" }), button({ label: "Disabled", disabled: true }), loadingBtn,
        iconButton({ label: "Settings (icon button)", icon: "⚙" }))),
    section("Cards, panels and dividers", panel(["A panel (elevated surface)."]), divider(), h("p", { class: "blade-muted" }, "This section is itself a card.")),
    section("Text inputs", textInput({ label: "Text input", placeholder: "Type here", hint: "Hint text is linked with aria-describedby." }).element, textarea({ label: "Textarea" }).element),
    section("Choices",
      select({ label: "Select", options: [{ value: "a", label: "Option A" }, { value: "b", label: "Option B" }] }).element,
      checkbox({ label: "Checkbox" }).element,
      h("div", {}, toggle({ label: "Toggle switch" }).element),
      settingsRow({ title: "Settings row", description: "Title, description and a control.", control: toggle({ label: "Enabled", checked: true }).element })),
    section("Tabs", nested.element),
    section("Dialog and toasts", h("div", { class: "bt-actions" }, dialogBtn, toastBtn), dialogResult),
    section("Alerts and badges",
      alert({ kind: "info", message: "Informational alert." }), alert({ kind: "success", message: "Success alert." }),
      alert({ kind: "warning", message: "Warning alert." }), alert({ kind: "danger", message: "Error alert." }),
      h("div", { class: "bt-actions" }, badge({ kind: "info", text: "Info" }), badge({ kind: "success", text: "Success" }), badge({ kind: "warning", text: "Warning" }), badge({ kind: "danger", text: "Error" }))),
    section("Loading, empty state and tooltip",
      h("div", { class: "bt-actions" }, spinner({ label: "Loading example" }), h("span", { class: "blade-muted" }, "Loading indicator")),
      emptyState({ title: "Nothing here yet", message: "Empty states explain what will appear and how to get started." }),
      withTooltip(button({ label: "Hover or focus me" }), "Keyboard-accessible tooltip"))
  );
}
