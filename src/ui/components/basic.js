import { h } from "./dom.js";

const VARIANTS = ["primary", "secondary", "quiet", "danger"];

/** Button. variant: primary | secondary | quiet | danger. */
export function button({ label, variant = "secondary", type = "button", disabled = false, loading = false, onClick } = {}) {
  if (!VARIANTS.includes(variant)) throw new RangeError(`Unknown button variant: ${variant}`);
  const el = h("button", { class: `blade-btn blade-btn--${variant}`, type, on: onClick ? { click: onClick } : {} }, label);
  el.dataset.label = label;
  if (disabled) el.disabled = true;
  if (loading) setButtonLoading(el, true);
  return el;
}

/**
 * Toggle a button's loading state. The button is disabled while loading (so
 * it cannot be double-activated), exposes aria-busy, and shows a spinner plus
 * the visible text "Loading" for assistive tech.
 */
export function setButtonLoading(el, loading) {
  if (loading) {
    if (el.getAttribute("aria-busy") === "true") return;
    el.setAttribute("aria-busy", "true");
    el.disabled = true;
    el.prepend(spinner({ label: "Loading" }));
  } else {
    el.removeAttribute("aria-busy");
    el.disabled = false;
    el.querySelector(":scope > .blade-spinner")?.remove();
  }
}

/** Icon button. `label` is required because it is the only accessible name. */
export function iconButton({ label, icon, onClick, disabled = false } = {}) {
  if (!label) throw new TypeError("iconButton requires an accessible label.");
  const el = h(
    "button",
    { class: "blade-icon-btn", type: "button", "aria-label": label, title: label, on: onClick ? { click: onClick } : {} },
    h("span", { "aria-hidden": "true" }, icon ?? "•")
  );
  if (disabled) el.disabled = true;
  return el;
}

export function card({ title, headingLevel = 2, children = [] } = {}) {
  const el = h("section", { class: "blade-card" });
  if (title) el.appendChild(h(`h${headingLevel}`, { class: "blade-card__title" }, title));
  for (const c of [].concat(children)) el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

export function panel(children = []) {
  const el = h("div", { class: "blade-panel" });
  for (const c of [].concat(children)) el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

export function divider() {
  return h("hr", { class: "blade-divider" });
}

/** Loading indicator with an accessible text alternative. */
export function spinner({ label = "Loading" } = {}) {
  return h("span", { class: "blade-spinner", role: "status" }, h("span", { class: "blade-visually-hidden" }, label));
}
