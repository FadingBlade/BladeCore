import { h } from "./dom.js";

// Each kind has a text label and an icon glyph so status is never conveyed by
// color alone.
const KINDS = {
  info: { icon: "ℹ", word: "Info" },
  success: { icon: "✓", word: "Success" },
  warning: { icon: "⚠", word: "Warning" },
  danger: { icon: "✕", word: "Error" },
};

function kindOf(kind) {
  if (!(kind in KINDS)) throw new RangeError(`Unknown kind: ${kind}`);
  return KINDS[kind];
}

/** Inline alert. Errors use role="alert"; other kinds use role="status". */
export function alert({ kind = "info", message, title } = {}) {
  const k = kindOf(kind);
  return h(
    "div",
    { class: `blade-alert blade-alert--${kind}`, role: kind === "danger" ? "alert" : "status" },
    h("span", { class: "blade-alert__icon", "aria-hidden": "true" }, k.icon),
    h("div", {}, h("strong", {}, `${title ?? k.word}: `), message)
  );
}

export function badge({ kind = "info", text } = {}) {
  const k = kindOf(kind);
  return h("span", { class: `blade-badge blade-badge--${kind}` }, h("span", { "aria-hidden": "true" }, k.icon), text);
}

export function emptyState({ title, message, action } = {}) {
  return h("div", { class: "blade-empty" }, h("p", { class: "blade-empty__title" }, title), message ? h("p", {}, message) : null, action ?? null);
}

/**
 * Toast region. Create one per page and call show(). The region is a polite
 * live region. Toasts are dismissible and never auto-dismiss errors, so they
 * cannot disappear before being read.
 */
export function createToaster(parent = document.body) {
  const region = h("div", { class: "blade-toast-region", role: "region", "aria-label": "Notifications" });
  const live = h("div", { "aria-live": "polite" });
  region.appendChild(live);
  parent.appendChild(region);

  function show({ message, kind = "info", timeoutMs = 5000 } = {}) {
    const node = alert({ kind, message });
    const close = h("button", { class: "blade-icon-btn", type: "button", "aria-label": "Dismiss notification", on: { click: () => remove() } }, h("span", { "aria-hidden": "true" }, "×"));
    node.appendChild(close);
    let timer = null;
    function remove() {
      if (timer) clearTimeout(timer);
      node.remove();
    }
    live.appendChild(node);
    if (kind !== "danger" && timeoutMs > 0) timer = setTimeout(remove, timeoutMs);
    return remove;
  }
  return { show, element: region };
}
