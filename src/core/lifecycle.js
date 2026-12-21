// Predictable startup/shutdown conventions for popup, options and service
// worker contexts.
//
// Lifecycle notes:
//  - A service worker can be stopped at any time. Nothing started here is
//    assumed to survive; persist important state to storage as you go and
//    rebuild transient state in the start hook.
//  - Event listeners that the browser needs at wake-up (chrome.runtime.onMessage,
//    chrome.alarms.onAlarm, ...) must be registered synchronously at the top
//    level of the worker script, NOT inside an async start hook.
//  - start() is idempotent: repeated calls share one in-flight start.
//  - No polling loops are created here. Use chrome.alarms for scheduled work.

export function createLifecycle({ name = "app", logger, onStart, onStop } = {}) {
  let started = false;
  let starting = null;

  async function start() {
    if (started) return;
    if (starting) return starting;
    starting = (async () => {
      try {
        if (onStart) await onStart();
        started = true;
        logger?.info(`${name} started`);
      } catch (err) {
        started = false;
        logger?.error(`${name} failed to start`, { error: err });
        throw err;
      } finally {
        starting = null;
      }
    })();
    return starting;
  }

  async function stop() {
    if (starting) {
      try {
        await starting;
      } catch (err) {
        // start already failed and logged; nothing to stop
      }
    }
    if (!started) return;
    try {
      if (onStop) await onStop();
    } finally {
      started = false;
      logger?.info(`${name} stopped`);
    }
  }

  return { start, stop, isStarted: () => started, name };
}
