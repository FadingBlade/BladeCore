// Storage for authentication session material (tokens).
//
// Security notes:
//  - Session material is kept in chrome.storage.session when available: it is
//    held in memory only, cleared when the browser closes, and by default is
//    accessible only to trusted extension contexts (not content scripts).
//  - If chrome.storage.session is unavailable, session material is kept in
//    memory only and is lost when the context ends. We deliberately do NOT
//    fall back to chrome.storage.local, which persists to disk.
//  - Tokens are never written to general settings, logs, events or exports.
//  - Residual risk: any extension storage can be read by malware running as
//    the same OS user or by someone with the unlocked device. Keep token
//    lifetimes short.

const KEY = "bladecore:auth:session";

export function createSessionStore({ storageArea } = {}) {
  let memory = null;
  const area = () => storageArea ?? globalThis.chrome?.storage?.session ?? null;

  return {
    /** True when session material survives a service-worker restart. */
    isPersistent: () => area() !== null,
    async save(session) {
      const a = area();
      if (!a) {
        memory = structuredClone(session);
        return;
      }
      await a.set({ [KEY]: session });
    },
    async load() {
      const a = area();
      if (!a) return memory ? structuredClone(memory) : null;
      const result = await a.get(KEY);
      return result[KEY] ?? null;
    },
    /** Remove all local session material (used on disconnect). */
    async clear() {
      memory = null;
      const a = area();
      if (a) await a.remove(KEY);
    },
  };
}
