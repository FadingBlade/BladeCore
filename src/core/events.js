// In-context event emitter. This is NOT cross-context messaging: events never
// leave the current JavaScript execution context (popup, service worker, ...).
// Use src/core/messaging.js to talk between contexts.
//
// Event payloads must never contain passwords, tokens or other secrets.

const EVENT_NAME = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/i;

export const CORE_EVENTS = Object.freeze([
  "core.started",
  "core.error",
  "settings.changed",
  "auth.connected",
  "auth.disconnected",
  "update.available",
  "notification.requested",
]);

export function createEventBus({ logger } = {}) {
  /** @type {Map<string, Set<Function>>} */
  const handlers = new Map();

  function check(name, handler) {
    if (typeof name !== "string" || !EVENT_NAME.test(name)) {
      throw new TypeError('Event names must look like "area.name".');
    }
    if (handler !== undefined && typeof handler !== "function") throw new TypeError("Handler must be a function.");
  }

  function on(name, handler) {
    check(name, handler);
    if (!handlers.has(name)) handlers.set(name, new Set());
    handlers.get(name).add(handler);
    return () => off(name, handler);
  }

  function once(name, handler) {
    check(name, handler);
    const wrapper = (payload) => {
      off(name, wrapper);
      return handler(payload);
    };
    return on(name, wrapper);
  }

  function off(name, handler) {
    check(name);
    const set = handlers.get(name);
    if (!set) return false;
    const removed = set.delete(handler);
    if (!set.size) handlers.delete(name);
    return removed;
  }

  /**
   * Call every handler. A throwing (or rejecting) handler is logged and does
   * not stop the others. Returns the number of handlers invoked. Async handler
   * rejections are caught but not awaited, so emit stays synchronous.
   */
  function emit(name, payload) {
    check(name);
    const set = handlers.get(name);
    if (!set) return 0;
    let count = 0;
    for (const handler of Array.from(set)) {
      count += 1;
      try {
        const result = handler(payload);
        if (result && typeof result.catch === "function") {
          result.catch((err) => logger?.error("Event handler rejected", { event: name, error: err }));
        }
      } catch (err) {
        logger?.error("Event handler threw", { event: name, error: err });
      }
    }
    return count;
  }

  return { on, once, off, emit, listenerCount: (name) => handlers.get(name)?.size ?? 0 };
}
