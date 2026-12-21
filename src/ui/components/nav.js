import { h, uid } from "./dom.js";

/**
 * Accessible tabs (WAI-ARIA tabs pattern): roving tabindex, Left/Right/Home/End
 * keys, role=tablist/tab/tabpanel. Panels are hidden with the `hidden`
 * attribute so inactive content is not reachable by keyboard.
 *
 * tabs: [{ id, label, panel: HTMLElement }]
 * Returns { element, select(id), selected() }.
 */
export function tabs({ tabs: items, selected = items[0]?.id, label = "Sections", onChange } = {}) {
  const base = uid("tabs");
  const list = h("div", { class: "blade-tablist", role: "tablist", "aria-label": label });
  const root = h("div", {}, list);
  const buttons = new Map();
  const panels = new Map();
  let current = selected;

  for (const t of items) {
    const tabId = `${base}-tab-${t.id}`;
    const panelId = `${base}-panel-${t.id}`;
    const btn = h("button", { class: "blade-tab", type: "button", role: "tab", id: tabId, "aria-controls": panelId, on: { click: () => select(t.id, true) } }, t.label);
    const panel = h("div", { role: "tabpanel", id: panelId, "aria-labelledby": tabId, tabindex: "0" }, t.panel);
    buttons.set(t.id, btn);
    panels.set(t.id, panel);
    list.appendChild(btn);
    root.appendChild(panel);
  }

  list.addEventListener("keydown", (event) => {
    const ids = items.map((t) => t.id);
    const i = ids.indexOf(current);
    let next = null;
    if (event.key === "ArrowRight") next = ids[(i + 1) % ids.length];
    else if (event.key === "ArrowLeft") next = ids[(i - 1 + ids.length) % ids.length];
    else if (event.key === "Home") next = ids[0];
    else if (event.key === "End") next = ids[ids.length - 1];
    if (next !== null) {
      event.preventDefault();
      select(next, true);
    }
  });

  function select(id, moveFocus = false) {
    if (!buttons.has(id)) throw new RangeError(`Unknown tab: ${id}`);
    current = id;
    for (const [tid, btn] of buttons) {
      const active = tid === id;
      btn.setAttribute("aria-selected", String(active));
      btn.tabIndex = active ? 0 : -1;
      panels.get(tid).hidden = !active;
    }
    if (moveFocus) buttons.get(id).focus();
    onChange?.(id);
  }

  select(current);
  return { element: root, select: (id) => select(id, false), selected: () => current };
}
