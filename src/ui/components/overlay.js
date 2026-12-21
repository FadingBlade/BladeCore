import { h, uid } from "./dom.js";
import { button } from "./basic.js";

/**
 * Modal dialog built on the native <dialog> element: showModal() makes the
 * rest of the page inert, traps Tab focus inside the dialog and closes on
 * Escape. We add: an accessible name, initial focus, and focus restoration to
 * the element that opened it. Returns a Promise resolving to the value the
 * dialog was closed with (or `dismissValue` when dismissed with Escape).
 */
export function openDialog({ title, body, actions, dismissValue = null } = {}) {
  const previous = document.activeElement;
  const titleId = uid("dialog-title");
  const dlg = h("dialog", { class: "blade-dialog", "aria-labelledby": titleId });
  dlg.append(h("h2", { id: titleId }, title), body instanceof Node ? body : h("p", {}, body ?? ""));
  const bar = h("div", { class: "blade-dialog__actions" });
  for (const a of actions) {
    // returnValue is always a string, so values round-trip through JSON.
    bar.appendChild(button({ label: a.label, variant: a.variant ?? "secondary", onClick: () => dlg.close(JSON.stringify(a.value)) }));
  }
  dlg.appendChild(bar);
  document.body.appendChild(dlg);

  return new Promise((resolve) => {
    dlg.addEventListener("close", () => {
      const result = dlg.returnValue === "" ? dismissValue : JSON.parse(dlg.returnValue);
      dlg.remove();
      // Restore focus so keyboard users continue where they were.
      if (previous && typeof previous.focus === "function" && document.contains(previous)) previous.focus();
      resolve(result);
    });
    dlg.showModal();
    // Focus the safest action first (the first button is conventionally Cancel).
    dlg.querySelector("button")?.focus();
  });
}

/** Confirmation dialog resolving to true or false. Cancel is focused first. */
export function confirmDialog({ title, message, confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false } = {}) {
  return openDialog({
    title,
    body: message,
    dismissValue: false,
    actions: [
      { label: cancelLabel, value: false },
      { label: confirmLabel, value: true, variant: danger ? "danger" : "primary" },
    ],
  });
}

/** Keyboard-accessible tooltip: visible on hover and on keyboard focus. */
export function withTooltip(target, text) {
  const id = uid("tooltip");
  target.setAttribute("aria-describedby", id);
  return h("span", { class: "blade-tooltip-wrap" }, target, h("span", { class: "blade-tooltip", role: "tooltip", id }, text));
}
