// Shared default settings and schema used by BladeUI and demonstrators.
// Products may extend these or supply their own.

export const BASE_DEFAULTS = Object.freeze({
  theme: "dark",
  debugLogging: false,
});

export const BASE_SCHEMA = Object.freeze({
  theme: Object.freeze({ type: "string", enum: ["dark", "light", "system"] }),
  debugLogging: Object.freeze({ type: "boolean" }),
});
