// String helpers. Pure functions only.

/** Normalize to NFC, strip control characters, and trim. */
export function normalizeString(value) {
  if (typeof value !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return value.normalize("NFC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

/** Truncate to maxLength characters, appending an ellipsis when shortened. */
export function truncate(value, maxLength = 200) {
  const text = typeof value === "string" ? value : String(value);
  if (!Number.isInteger(maxLength) || maxLength < 1) throw new RangeError("maxLength must be a positive integer");
  if (text.length <= maxLength) return text;
  if (maxLength === 1) return "…";
  return text.slice(0, maxLength - 1) + "…";
}
