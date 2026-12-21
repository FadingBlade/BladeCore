import { h, button, card, alert } from "../../vendor/bladecore/ui/index.js";

export function buildEventsTab(ctx) {
  const { events, logger } = ctx;
  const received = h("ul", { "aria-live": "polite" });
  const summary = h("p", { class: "blade-muted", role: "status" }, "Nothing emitted yet.");
  let count = 0;

  // Three handlers on one event. The second throws and the third rejects:
  // the bus isolates both, so the first handler and the emit call still succeed.
  events.on("notification.requested", (payload) => {
    count += 1;
    received.appendChild(h("li", {}, `Handler A received: ${payload.message} (#${count})`));
  });
  events.on("notification.requested", () => {
    throw new Error("Handler B failed on purpose");
  });
  events.on("notification.requested", async () => {
    throw new Error("Handler C rejected on purpose");
  });

  const emitBtn = button({
    label: "Emit demo event",
    variant: "primary",
    onClick: () => {
      const invoked = events.emit("notification.requested", { message: "hello from the event bus" });
      summary.textContent = `emit() invoked ${invoked} handlers. Two failed on purpose; the failures were isolated and logged.`;
      renderLog();
    },
  });

  const logOut = h("pre", { class: "bt-pre", "aria-label": "Recent log entries", tabindex: "0" });
  function renderLog() {
    const recent = logger.getEntries().slice(-12);
    logOut.textContent = recent.length ? recent.map((e) => JSON.stringify(e)).join("\n") : "No log entries yet.";
  }

  const logBtn = button({
    label: "Write sample log entries",
    onClick: () => {
      logger.info("Sample info entry", { feature: "demo" });
      // The next entries contain secrets and URL queries. They are redacted before being stored.
      logger.warn("Calling https://api.example/path?token=SHOULD_NOT_APPEAR#frag with Bearer abc.def.ghi");
      logger.error("Sample failure", { accessToken: "SHOULD_NOT_APPEAR", statusCode: 503 });
      logger.debug("Debug entry (only recorded when debug logging is on)");
      renderLog();
    },
  });

  renderLog();
  return h("div", { class: "bt-stack" },
    card({
      title: "Event bus",
      children: [
        h("p", {}, "Events stay inside this page's JavaScript context. They are not messages to other contexts."),
        h("div", { class: "bt-actions" }, emitBtn),
        summary,
        received,
      ],
    }),
    card({
      title: "Structured logging",
      children: [
        h("p", {}, "Entries are redacted, bounded, kept in memory on this device and never transmitted."),
        h("div", { class: "bt-actions" }, logBtn),
        logOut,
        alert({ kind: "info", message: "The log buffer is per context and is cleared when this page closes." }),
      ],
    })
  );
}
