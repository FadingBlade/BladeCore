// Schema migrations for namespaced settings.
//
// Contract:
//  - `migrations` maps a target version number to a function that receives a
//    plain-object copy of the stored values and returns the migrated values.
//    Example: { 2: (v) => ({ ...v, theme: v.darkMode ? "dark" : "light" }) }
//  - Steps run sequentially from (storedVersion + 1) to targetVersion.
//  - All steps run in memory on a copy. Storage is written once, only if
//    every step succeeds, so a failing migration leaves the user's existing
//    data and stored version untouched. Settings are never wiped to recover.
//  - Write migrations to be idempotent where practical.

export class MigrationError extends Error {
  constructor(message, { fromVersion, failedVersion, cause } = {}) {
    super(message);
    this.name = "MigrationError";
    this.fromVersion = fromVersion;
    this.failedVersion = failedVersion;
    this.cause = cause;
  }
}

/**
 * Compute migrated values without touching storage.
 * Returns { values, fromVersion, toVersion, changed }.
 */
export function planMigration(values, storedVersion, targetVersion, migrations = {}) {
  if (!Number.isInteger(targetVersion) || targetVersion < 1) throw new TypeError("targetVersion must be a positive integer.");
  const from = Number.isInteger(storedVersion) && storedVersion >= 0 ? storedVersion : 0;
  if (from > targetVersion) {
    throw new MigrationError(`Stored schema version ${from} is newer than this build supports (${targetVersion}).`, {
      fromVersion: from,
      failedVersion: from,
    });
  }
  let current = { ...values };
  for (let v = from + 1; v <= targetVersion; v += 1) {
    const step = migrations[v];
    if (step === undefined) continue; // no data change needed for this version
    if (typeof step !== "function") throw new MigrationError(`Migration ${v} is not a function.`, { fromVersion: from, failedVersion: v });
    try {
      const next = step({ ...current });
      if (next === null || typeof next !== "object" || Array.isArray(next)) {
        throw new TypeError("Migration must return an object.");
      }
      current = next;
    } catch (cause) {
      throw new MigrationError(`Migration to version ${v} failed. Existing settings were left unchanged.`, {
        fromVersion: from,
        failedVersion: v,
        cause,
      });
    }
  }
  return { values: current, fromVersion: from, toVersion: targetVersion, changed: from !== targetVersion };
}
