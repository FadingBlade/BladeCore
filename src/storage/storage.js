// Namespaced, validated settings storage on chrome.storage.
//
// Key layout (per namespace "bladetest"):
//   bladetest:s:<key>          a setting value
//   bladetest:__schemaVersion  integer schema version
//
// Security/privacy notes:
//  - Only validated settings are stored. Do not store secrets here; tokens
//    belong in the auth session store, never in general preferences, and are
//    never included in settings export.
//  - Do not store browsing history or page content.
//  - chrome.storage.sync has small quotas; use it only for small preferences.
//  - Imported settings are plain data validated against the schema. Nothing
//    in an import file is ever executed.

import { isPlainObject, safeJsonParse, validateValue } from "../utilities/validation.js";
import { MigrationError, planMigration } from "./migrations.js";

const NAMESPACE = /^[a-z][a-z0-9_-]{0,63}$/i;
const KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export class StorageError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = "StorageError";
    this.code = code; // "unavailable" | "invalid" | "quota" | "unknown"
    this.cause = cause;
  }
}

function inferSchema(defaults) {
  const schema = {};
  for (const [key, value] of Object.entries(defaults)) {
    const t = typeof value;
    schema[key] = { type: t === "number" ? "number" : t === "boolean" ? "boolean" : t === "string" ? "string" : Array.isArray(value) ? "array" : "object" };
  }
  return schema;
}

function wrap(err) {
  const message = err && err.message ? String(err.message) : "Storage operation failed.";
  if (/quota/i.test(message)) return new StorageError("quota", "Storage is full. Free up space or remove data.", err);
  return new StorageError("unknown", "Storage operation failed.", err);
}

/**
 * createStorage({ namespace, area, defaults, schema, version, migrations, logger, events, storageArea })
 *  - area: "local" (default) or "sync".
 *  - storageArea: inject a chrome.storage-compatible area (used by tests).
 *  - events: optional event bus; emits "settings.changed" with { key } only
 *    (values are not included).
 */
export function createStorage({
  namespace,
  area = "local",
  defaults = {},
  schema,
  version = 1,
  migrations = {},
  logger,
  events,
  storageArea,
} = {}) {
  if (typeof namespace !== "string" || !NAMESPACE.test(namespace)) throw new StorageError("invalid", "Invalid namespace.");
  if (area !== "local" && area !== "sync") throw new StorageError("invalid", 'area must be "local" or "sync".');
  if (!isPlainObject(defaults)) throw new StorageError("invalid", "defaults must be an object.");
  const rules = schema ?? inferSchema(defaults);
  for (const key of [...Object.keys(defaults), ...Object.keys(rules)]) {
    if (!KEY.test(key) || FORBIDDEN_KEYS.has(key)) throw new StorageError("invalid", `Invalid setting key: ${key}`);
  }
  for (const [key, value] of Object.entries(defaults)) {
    const result = validateValue(rules[key] ?? { type: "string" }, value, key);
    if (!result.ok) throw new StorageError("invalid", `Invalid default: ${result.errors[0]}`);
  }

  const prefix = `${namespace}:`;
  const valueKey = (key) => `${prefix}s:${key}`;
  const versionKey = `${prefix}__schemaVersion`;
  let ready = null;

  function backend() {
    const a = storageArea ?? globalThis.chrome?.storage?.[area];
    if (!a) throw new StorageError("unavailable", `chrome.storage.${area} is not available in this context.`);
    return a;
  }

  async function read(keys) {
    try {
      return await backend().get(keys);
    } catch (err) {
      throw err instanceof StorageError ? err : wrap(err);
    }
  }
  async function write(items) {
    try {
      await backend().set(items);
    } catch (err) {
      throw err instanceof StorageError ? err : wrap(err);
    }
  }
  async function erase(keys) {
    try {
      await backend().remove(keys);
    } catch (err) {
      throw err instanceof StorageError ? err : wrap(err);
    }
  }

  async function readNamespaceValues() {
    const all = await read(null);
    const values = {};
    const sPrefix = `${prefix}s:`;
    for (const [k, v] of Object.entries(all)) if (k.startsWith(sPrefix)) values[k.slice(sPrefix.length)] = v;
    return { values, storedVersion: all[versionKey], allKeys: Object.keys(all).filter((k) => k.startsWith(prefix)) };
  }

  function assertKey(key) {
    if (typeof key !== "string" || !KEY.test(key) || FORBIDDEN_KEYS.has(key)) throw new StorageError("invalid", "Invalid setting key.");
    if (!(key in rules)) throw new StorageError("invalid", `Unknown setting: ${key}`);
  }

  /**
   * Run migrations once per context. On failure the error is thrown and
   * storage is left exactly as it was; reads keep working from defaults.
   */
  function init() {
    if (!ready) {
      ready = (async () => {
        const { values, storedVersion } = await readNamespaceValues();
        if (storedVersion === version) return { migrated: false };
        // First run (no stored version and no values): just stamp the version.
        if (storedVersion === undefined && !Object.keys(values).length) {
          await write({ [versionKey]: version });
          return { migrated: false };
        }
        const plan = planMigration(values, storedVersion ?? 0, version, migrations);
        const items = { [versionKey]: version };
        for (const [k, v] of Object.entries(plan.values)) {
          if (k in rules && validateValue(rules[k], v, k).ok) items[valueKey(k)] = v;
          else logger?.warn("Dropping invalid migrated setting from write", { key: k });
        }
        await write(items);
        logger?.info("Settings migrated", { from: plan.fromVersion, to: plan.toVersion });
        return { migrated: true };
      })().catch((err) => {
        ready = null; // allow a later retry after the cause is fixed
        logger?.error("Settings initialization failed", { error: err });
        throw err;
      });
    }
    return ready;
  }

  async function get(key) {
    assertKey(key);
    await init();
    const stored = (await read(valueKey(key)))[valueKey(key)];
    if (stored === undefined) return defaults[key];
    const check = validateValue(rules[key], stored, key);
    if (!check.ok) {
      // Keep the stored data (never silently wipe); just don't use it.
      logger?.warn("Stored setting failed validation; using default", { key });
      return defaults[key];
    }
    return stored;
  }

  async function set(key, value) {
    assertKey(key);
    const check = validateValue(rules[key], value, key);
    if (!check.ok) throw new StorageError("invalid", check.errors[0]);
    await init();
    await write({ [valueKey(key)]: value });
    events?.emit("settings.changed", { key });
  }

  async function remove(key) {
    assertKey(key);
    await init();
    await erase(valueKey(key));
    events?.emit("settings.changed", { key });
  }

  async function getAll() {
    await init();
    const { values } = await readNamespaceValues();
    const out = { ...defaults };
    for (const [k, v] of Object.entries(values)) {
      if (k in rules && validateValue(rules[k], v, k).ok) out[k] = v;
    }
    return out;
  }

  /** Remove every key in this namespace, including the schema version. */
  async function clearNamespace() {
    const { allKeys } = await readNamespaceValues();
    if (allKeys.length) await erase(allKeys);
    ready = null;
    events?.emit("settings.changed", { key: null });
  }

  /** Reset settings to defaults but keep the schema version. */
  async function resetToDefaults() {
    await init();
    const { allKeys } = await readNamespaceValues();
    const valueKeys = allKeys.filter((k) => k.startsWith(`${prefix}s:`));
    if (valueKeys.length) await erase(valueKeys);
    events?.emit("settings.changed", { key: null });
  }

  /** Export non-sensitive preferences as a plain object. */
  async function exportSettings() {
    return { format: "bladecore-settings", namespace, schemaVersion: version, settings: await getAll() };
  }

  /**
   * Validate and apply imported settings (object or JSON string). Every value
   * is validated first; if anything is invalid nothing is written.
   */
  async function importSettings(input) {
    let data = input;
    if (typeof input === "string") {
      const parsed = safeJsonParse(input, { maxLength: 100_000 });
      if (!parsed.ok) throw new StorageError("invalid", parsed.error);
      data = parsed.value;
    }
    if (!isPlainObject(data) || data.format !== "bladecore-settings" || data.namespace !== namespace) {
      throw new StorageError("invalid", "This file is not a settings export for this extension.");
    }
    if (data.schemaVersion !== version) throw new StorageError("invalid", "Unsupported settings version.");
    if (!isPlainObject(data.settings)) throw new StorageError("invalid", "Settings are missing.");
    const items = {};
    for (const [key, value] of Object.entries(data.settings)) {
      if (FORBIDDEN_KEYS.has(key) || !(key in rules)) throw new StorageError("invalid", `Unknown setting: ${key}`);
      const check = validateValue(rules[key], value, key);
      if (!check.ok) throw new StorageError("invalid", check.errors[0]);
      items[valueKey(key)] = value;
    }
    await init();
    if (Object.keys(items).length) await write(items);
    events?.emit("settings.changed", { key: null });
    return { imported: Object.keys(items).length };
  }

  return { init, get, set, remove, getAll, clearNamespace, resetToDefaults, exportSettings, importSettings, namespace, version };
}

export { MigrationError };
