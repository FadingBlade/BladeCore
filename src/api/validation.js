import { isPlainObject, validateValue } from "../utilities/validation.js";
import { ValidationError } from "./errors.js";

/**
 * Validate a parsed network response against a simple schema (see
 * utilities/validation.js). Network data is untrusted: callers should use
 * this before using any field. Only fields named in the schema are returned,
 * so unexpected extra data never flows into UI code. Throws ValidationError.
 */
export function validateResponse(schema, data) {
  if (!isPlainObject(data)) throw new ValidationError("The server sent an unexpected response.", { reason: "not-an-object" });
  const out = {};
  for (const [key, rule] of Object.entries(schema)) {
    if (!(key in data)) {
      if (rule.optional) continue;
      throw new ValidationError("The server sent an unexpected response.", { reason: `missing:${key}` });
    }
    const result = validateValue(rule, data[key], key);
    if (!result.ok) throw new ValidationError("The server sent an unexpected response.", { reason: result.errors[0] });
    out[key] = data[key];
  }
  return out;
}
