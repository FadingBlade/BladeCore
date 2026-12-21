// Small, pure validation helpers. No browser APIs are used here so the
// module runs in every extension context and under plain Node for tests.

export function isPlainObject(value) {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Parse JSON without throwing. Returns { ok: true, value } or { ok: false, error }.
 * Rejects input larger than maxLength to avoid parsing hostile huge payloads.
 */
export function safeJsonParse(text, { maxLength = 1_000_000 } = {}) {
  if (typeof text !== "string") return { ok: false, error: "Input must be a string." };
  if (text.length > maxLength) return { ok: false, error: "Input is too large." };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (err) {
    return { ok: false, error: "Input is not valid JSON." };
  }
}

/**
 * Parse a URL string. Returns a URL object or null. Never throws.
 */
export function parseUrl(text) {
  if (typeof text !== "string") return null;
  try {
    return new URL(text);
  } catch (err) {
    return null;
  }
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Validate a URL for network use. HTTPS is required unless allowLocalHttp is
 * true AND the host is a loopback address (documented local development mode).
 * Embedded credentials are always rejected.
 */
export function validateUrl(text, { allowLocalHttp = false } = {}) {
  const url = parseUrl(text);
  if (!url) return { ok: false, error: "Not a valid URL." };
  if (url.username || url.password) return { ok: false, error: "URLs with credentials are not allowed." };
  if (url.protocol === "https:") return { ok: true, url };
  if (url.protocol === "http:" && allowLocalHttp && LOCAL_HOSTS.has(url.hostname)) {
    return { ok: true, url };
  }
  return { ok: false, error: "Only HTTPS URLs are allowed." };
}

/**
 * Minimal schema validation. A schema maps keys to rules:
 *   { type: "string"|"boolean"|"number"|"integer"|"object"|"array",
 *     enum?: [...], minLength?, maxLength?, min?, max? }
 * Returns { ok: true } or { ok: false, errors: [...] }.
 */
export function validateValue(rule, value, path = "value") {
  const errors = [];
  if (!isPlainObject(rule) || typeof rule.type !== "string") {
    return { ok: false, errors: [`${path}: invalid schema rule`] };
  }
  switch (rule.type) {
    case "string":
      if (typeof value !== "string") errors.push(`${path}: must be a string`);
      else {
        if (rule.minLength !== undefined && value.length < rule.minLength) errors.push(`${path}: too short`);
        if (rule.maxLength !== undefined && value.length > rule.maxLength) errors.push(`${path}: too long`);
      }
      break;
    case "boolean":
      if (typeof value !== "boolean") errors.push(`${path}: must be a boolean`);
      break;
    case "number":
    case "integer":
      if (typeof value !== "number" || !Number.isFinite(value)) errors.push(`${path}: must be a finite number`);
      else {
        if (rule.type === "integer" && !Number.isInteger(value)) errors.push(`${path}: must be an integer`);
        if (rule.min !== undefined && value < rule.min) errors.push(`${path}: below minimum`);
        if (rule.max !== undefined && value > rule.max) errors.push(`${path}: above maximum`);
      }
      break;
    case "object":
      if (!isPlainObject(value)) errors.push(`${path}: must be an object`);
      break;
    case "array":
      if (!Array.isArray(value)) errors.push(`${path}: must be an array`);
      break;
    default:
      errors.push(`${path}: unknown type "${rule.type}"`);
  }
  if (!errors.length && Array.isArray(rule.enum) && !rule.enum.includes(value)) {
    errors.push(`${path}: must be one of ${rule.enum.join(", ")}`);
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}
