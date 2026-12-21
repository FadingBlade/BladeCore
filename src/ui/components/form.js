import { h, uid } from "./dom.js";

function field({ label, hint, control, id }) {
  const hintId = hint ? `${id}-hint` : null;
  if (hintId) control.setAttribute("aria-describedby", hintId);
  return h(
    "div",
    { class: "blade-field" },
    h("label", { class: "blade-label", for: id }, label),
    control,
    hint ? h("div", { class: "blade-hint", id: hintId }, hint) : null
  );
}

/** Text input with a real <label>. Returns { element, input }. */
export function textInput({ label, value = "", type = "text", placeholder, hint, disabled = false, onInput } = {}) {
  const id = uid("input");
  const input = h("input", { class: "blade-input", id, type, value, placeholder, on: onInput ? { input: onInput } : {} });
  input.disabled = disabled;
  return { element: field({ label, hint, control: input, id }), input };
}

export function textarea({ label, value = "", rows = 4, hint, disabled = false, onInput } = {}) {
  const id = uid("textarea");
  const control = h("textarea", { class: "blade-textarea", id, rows, on: onInput ? { input: onInput } : {} });
  control.value = value;
  control.disabled = disabled;
  return { element: field({ label, hint, control, id }), input: control };
}

/** Native <select> (keyboard and screen reader accessible by default). options: [{ value, label }] */
export function select({ label, options, value, hint, disabled = false, onChange } = {}) {
  const id = uid("select");
  const control = h(
    "select",
    { class: "blade-select", id, on: onChange ? { change: onChange } : {} },
    options.map((o) => h("option", { value: o.value }, o.label))
  );
  if (value !== undefined) control.value = value;
  control.disabled = disabled;
  return { element: field({ label, hint, control, id }), input: control };
}

export function checkbox({ label, checked = false, disabled = false, onChange } = {}) {
  const input = h("input", { type: "checkbox", on: onChange ? { change: onChange } : {} });
  input.checked = checked;
  input.disabled = disabled;
  return { element: h("label", { class: "blade-check" }, input, h("span", {}, label)), input };
}

/** Toggle switch built on a native checkbox with role="switch". */
export function toggle({ label, checked = false, disabled = false, onChange } = {}) {
  const input = h("input", { type: "checkbox", role: "switch", on: onChange ? { change: onChange } : {} });
  input.checked = checked;
  input.disabled = disabled;
  return { element: h("label", { class: "blade-switch" }, input, h("span", {}, label)), input };
}

/** Settings row: title and description on the left, a control on the right. */
export function settingsRow({ title, description, control } = {}) {
  return h(
    "div",
    { class: "blade-row" },
    h("div", { class: "blade-row__text" }, h("div", { class: "blade-row__title" }, title), description ? h("div", { class: "blade-row__desc" }, description) : null),
    control
  );
}
