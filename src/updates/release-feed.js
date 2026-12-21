// Release metadata validation and comparison.
// This module never downloads or executes code. It only validates data that
// the caller already obtained (for example from a user-activated, allowlisted
// API call) and reports whether a newer release exists. Installing updates is
// the browser store's job.

import { isPlainObject } from "../utilities/validation.js";
import { compareVersions, parseVersion } from "./version.js";

const CHANNELS = ["stable", "beta"];
const REQUIRED_STRINGS = ["product", "version", "bladeCoreVersion", "minimumBladeCoreVersion", "releaseChannel"];

/**
 * Validate a single release metadata object.
 * Returns { ok: true, value } with a normalized copy, or { ok: false, errors }.
 */
export function validateReleaseMetadata(meta) {
  const errors = [];
  if (!isPlainObject(meta)) return { ok: false, errors: ["Release metadata must be an object."] };
  for (const key of REQUIRED_STRINGS) {
    if (typeof meta[key] !== "string" || !meta[key]) errors.push(`${key} is required and must be a string.`);
  }
  for (const key of ["version", "bladeCoreVersion", "minimumBladeCoreVersion"]) {
    if (typeof meta[key] === "string" && !parseVersion(meta[key])) errors.push(`${key} is not a valid semantic version.`);
  }
  if (meta.manifestVersion !== 3) errors.push("manifestVersion must be 3.");
  if (typeof meta.releaseChannel === "string" && !CHANNELS.includes(meta.releaseChannel)) {
    errors.push(`releaseChannel must be one of ${CHANNELS.join(", ")}.`);
  }
  if (errors.length) return { ok: false, errors };
  // Copy only known fields so unexpected data is never passed on to UI code.
  const value = {
    product: meta.product,
    version: meta.version,
    bladeCoreVersion: meta.bladeCoreVersion,
    minimumBladeCoreVersion: meta.minimumBladeCoreVersion,
    manifestVersion: 3,
    releaseChannel: meta.releaseChannel,
  };
  return { ok: true, value };
}

/**
 * Compare installed metadata against a published release.
 * Returns { updateAvailable, compatible, reasons }.
 * "compatible" means the release does not require a newer BladeCore than the
 * installed one, which matters only for tooling and diagnostics display.
 */
export function compareRelease(installed, published) {
  const a = validateReleaseMetadata(installed);
  const b = validateReleaseMetadata(published);
  if (!a.ok || !b.ok) {
    return { ok: false, errors: [...(a.errors || []), ...(b.errors || [])] };
  }
  if (a.value.product !== b.value.product) {
    return { ok: false, errors: ["Release is for a different product."] };
  }
  const reasons = [];
  const updateAvailable = compareVersions(b.value.version, a.value.version) > 0;
  const compatible = compareVersions(a.value.bladeCoreVersion, b.value.minimumBladeCoreVersion) >= 0;
  if (!compatible) reasons.push(`Requires BladeCore ${b.value.minimumBladeCoreVersion} or newer.`);
  return { ok: true, updateAvailable, compatible, reasons };
}
