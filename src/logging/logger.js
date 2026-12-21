// Structured, local-only logging.
//
// Security notes:
//  - Nothing here transmits data. Entries live in a bounded in-memory buffer.
//  - Every message and context value is redacted before it is stored, so the
//    buffer and any diagnostic export never contain secrets.
//  - Debug level is off unless explicitly enabled.
//  - The buffer is per execution context (a service worker restart clears it).

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

// Keys containing these words are always redacted. "code" and "state" are
// matched only as whole keys (OAuth callback parameters) so that harmless
// keys such as "statusCode" or "errorCode" stay readable in diagnostics.
const SENSITIVE_KEY = /(token|secret|password|passwd|authorization|cookie|verifier|session|api[-_]?key|credential)|^(code|state)$/i;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const URL_IN_TEXT = /\b(?:https?|chrome-extension|moz-extension):\/\/[^\s"'<>)]+/gi;

/** Strip query string, fragment and credentials from a URL string. */
export function sanitizeUrl(text) {
  try {
    const url = new URL(text);
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch (err) {
    return "[invalid-url]";
  }
}

/** Redact secrets from free text. */
export function redactText(text) {
  if (typeof text !== "string") return text;
  return text
    .replace(BEARER, "$1 [REDACTED]")
    .replace(JWT, "[REDACTED]")
    .replace(URL_IN_TEXT, (u) => sanitizeUrl(u));
}

/** Deeply redact a value. Cycles and excessive depth are cut off. */
export function redactValue(value, depth = 0, seen = new WeakSet()) {
  if (typeof value === "string") return redactText(value);
  if (value === null || typeof value !== "object") return value;
  if (depth > 5) return "[Truncated]";
  if (seen.has(value)) return "[Circular]";
  seen.add(value);
  if (value instanceof Error) return { name: value.name, message: redactText(value.message) };
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactValue(v, depth + 1, seen));
  const out = {};
  for (const [key, val] of Object.entries(value).slice(0, 50)) {
    out[key] = SENSITIVE_KEY.test(key) ? "[REDACTED]" : redactValue(val, depth + 1, seen);
  }
  return out;
}

/**
 * Create a logger. Child loggers created with logger.child(name) share the
 * same buffer and level so one diagnostics export covers every module.
 */
export function createLogger({ module = "app", level = "info", maxEntries = 500, now = () => new Date() } = {}) {
  const state = { level, entries: [], maxEntries, now };
  return makeLogger(module, state);
}

function makeLogger(module, state) {
  function write(levelName, message, context) {
    if (LEVELS[levelName] < LEVELS[state.level]) return;
    const entry = {
      timestamp: state.now().toISOString(),
      level: levelName,
      module,
      message: String(redactText(String(message))).slice(0, 1000),
    };
    if (context !== undefined) entry.context = redactValue(context);
    state.entries.push(entry);
    if (state.entries.length > state.maxEntries) state.entries.splice(0, state.entries.length - state.maxEntries);
  }
  return {
    debug: (m, c) => write("debug", m, c),
    info: (m, c) => write("info", m, c),
    warn: (m, c) => write("warn", m, c),
    error: (m, c) => write("error", m, c),
    child: (name) => makeLogger(name, state),
    setLevel(next) {
      if (!(next in LEVELS)) throw new RangeError(`Unknown log level: ${next}`);
      state.level = next;
    },
    getLevel: () => state.level,
    getEntries: () => state.entries.map((e) => ({ ...e })),
    clear() {
      state.entries.length = 0;
    },
    /**
     * Sanitized diagnostic report. Extra data (such as a capability report)
     * is redacted the same way. The report stays local until the user exports
     * it, and should be reviewed before sharing.
     */
    exportDiagnostics(extra = {}) {
      return {
        generatedAt: state.now().toISOString(),
        note: "Sanitized locally. Review before sharing.",
        extra: redactValue(extra),
        entries: state.entries.map((e) => ({ ...e })),
      };
    },
  };
}
