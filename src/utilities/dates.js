// Date helpers. Pure functions only.

/** Current time as an ISO 8601 UTC string. A Date may be injected for tests. */
export function nowIso(date = new Date()) {
  return date.toISOString();
}

/** Format a date for display using the user's locale. Returns "" for invalid input. */
export function formatDateTime(value, locale) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
