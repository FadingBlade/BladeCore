// Test helpers shared by JS unit tests. Run with Node's built-in test runner
// (optional; the project itself never requires Node).

/** In-memory stand-in for a chrome.storage area (promise API). */
export function createFakeArea({ failWith } = {}) {
  const data = new Map();
  return {
    data,
    async get(keys) {
      if (failWith) throw failWith;
      const out = {};
      if (keys === null || keys === undefined) {
        for (const [k, v] of data) out[k] = structuredClone(v);
      } else {
        for (const k of Array.isArray(keys) ? keys : [keys]) if (data.has(k)) out[k] = structuredClone(data.get(k));
      }
      return out;
    },
    async set(items) {
      if (failWith) throw failWith;
      for (const [k, v] of Object.entries(items)) data.set(k, structuredClone(v));
    },
    async remove(keys) {
      if (failWith) throw failWith;
      for (const k of Array.isArray(keys) ? keys : [keys]) data.delete(k);
    },
  };
}
