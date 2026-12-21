// Tiny DOM helper used by every BladeUI component.
//
// Security: text is always inserted with createTextNode / textContent, never
// innerHTML, so untrusted strings cannot become markup. Event handlers are
// attached with addEventListener (inline on* attributes are forbidden by the
// extension CSP and by BladeCore rules).

import { randomId } from "../../utilities/ids.js";

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name === "class") el.className = value;
    else if (name === "on") {
      for (const [evt, fn] of Object.entries(value)) el.addEventListener(evt, fn);
    } else if (name.startsWith("on")) {
      throw new TypeError("Inline event handler attributes are not allowed; use { on: { click } }.");
    } else if (value === true) el.setAttribute(name, "");
    else el.setAttribute(name, String(value));
  }
  append(el, children);
  return el;
}

export function append(parent, children) {
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

/** Unique DOM id for label/aria associations. */
export function uid(prefix = "blade") {
  return `${prefix}-${randomId(4)}`;
}
