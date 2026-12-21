import test from "node:test";
import assert from "node:assert/strict";
import { createStorage, StorageError, MigrationError } from "../../src/storage/index.js";
import { createEventBus } from "../../src/core/events.js";
import { parseVersion, compareVersions, isNewer } from "../../src/updates/version.js";
import { validateReleaseMetadata, compareRelease } from "../../src/updates/release-feed.js";
import { safeJsonParse, validateUrl } from "../../src/utilities/validation.js";
import { truncate, normalizeString } from "../../src/utilities/strings.js";
import { randomId } from "../../src/utilities/ids.js";
import { createFakeArea } from "./helpers.js";

const SCHEMA = { theme: { type: "string", enum: ["dark", "light"] }, count: { type: "integer", min: 0 } };
const DEFAULTS = { theme: "dark", count: 0 };
const make = (area, extra = {}) =>
  createStorage({ namespace: "bladetest", defaults: DEFAULTS, schema: SCHEMA, storageArea: area, ...extra });

test("storage: defaults, set, get, remove", async () => {
  const s = make(createFakeArea());
  assert.equal(await s.get("theme"), "dark");
  await s.set("theme", "light");
  assert.equal(await s.get("theme"), "light");
  await s.remove("theme");
  assert.equal(await s.get("theme"), "dark");
  assert.deepEqual(await s.getAll(), DEFAULTS);
});

test("storage: namespacing keeps products separate and clearNamespace is scoped", async () => {
  const area = createFakeArea();
  const a = make(area);
  const b = createStorage({ namespace: "other", defaults: DEFAULTS, schema: SCHEMA, storageArea: area });
  await a.set("theme", "light");
  await b.set("theme", "dark");
  area.data.set("unrelated", 1);
  await a.clearNamespace();
  assert.equal(await a.get("theme"), "dark");
  assert.equal(await b.get("theme"), "dark");
  assert.ok(![...area.data.keys()].some((k) => k.startsWith("bladetest:s:")));
  assert.ok(area.data.has("unrelated"));
  assert.ok([...area.data.keys()].some((k) => k.startsWith("other:")));
});

test("storage: invalid values, unknown keys and bad namespaces are rejected", async () => {
  const s = make(createFakeArea());
  await assert.rejects(s.set("theme", "neon"), StorageError);
  await assert.rejects(s.set("count", 1.5), StorageError);
  await assert.rejects(s.set("count", -1), StorageError);
  await assert.rejects(s.set("nope", 1), StorageError);
  await assert.rejects(s.get("__proto__"), StorageError);
  assert.throws(() => createStorage({ namespace: "bad ns", defaults: {} }), StorageError);
  assert.throws(() => createStorage({ namespace: "ok", defaults: { theme: 5 }, schema: SCHEMA }), StorageError);
});

test("storage: invalid stored data is not used but also not wiped", async () => {
  const area = createFakeArea();
  const s = make(area);
  await s.init();
  area.data.set("bladetest:s:theme", "corrupt");
  assert.equal(await s.get("theme"), "dark");
  assert.equal(area.data.get("bladetest:s:theme"), "corrupt");
});

test("storage: quota errors are normalized, unavailable area is reported", async () => {
  const q = make(createFakeArea({ failWith: new Error("QUOTA_BYTES quota exceeded") }));
  await assert.rejects(q.set("theme", "light"), (e) => e.code === "quota");
  const none = createStorage({ namespace: "x", defaults: DEFAULTS, schema: SCHEMA });
  await assert.rejects(none.get("theme"), (e) => e.code === "unavailable");
});

test("storage: emits settings.changed without values", async () => {
  const events = createEventBus();
  const seen = [];
  events.on("settings.changed", (p) => seen.push(p));
  const s = make(createFakeArea(), { events });
  await s.set("theme", "light");
  assert.deepEqual(seen, [{ key: "theme" }]);
});

test("migrations: run sequentially and stamp the version", async () => {
  const area = createFakeArea();
  area.data.set("bladetest:__schemaVersion", 1);
  area.data.set("bladetest:s:darkMode", false);
  const s = createStorage({
    namespace: "bladetest",
    defaults: DEFAULTS,
    schema: { ...SCHEMA, darkMode: { type: "boolean" } },
    version: 3,
    storageArea: area,
    migrations: {
      2: (v) => ({ ...v, theme: v.darkMode ? "dark" : "light" }),
      3: (v) => ({ ...v, count: 7 }),
    },
  });
  assert.equal(await s.get("theme"), "light");
  assert.equal(await s.get("count"), 7);
  assert.equal(area.data.get("bladetest:__schemaVersion"), 3);
});

test("migrations: failure leaves data and version untouched", async () => {
  const area = createFakeArea();
  area.data.set("bladetest:__schemaVersion", 1);
  area.data.set("bladetest:s:theme", "light");
  const s = make(area, {
    version: 3,
    migrations: { 2: (v) => ({ ...v, count: 1 }), 3: () => { throw new Error("bad"); } },
  });
  await assert.rejects(s.get("theme"), MigrationError);
  assert.equal(area.data.get("bladetest:__schemaVersion"), 1);
  assert.equal(area.data.get("bladetest:s:theme"), "light");
  assert.equal(area.data.has("bladetest:s:count"), false);
});

test("migrations: data from a newer schema is refused, not overwritten", async () => {
  const area = createFakeArea();
  area.data.set("bladetest:__schemaVersion", 9);
  area.data.set("bladetest:s:theme", "light");
  await assert.rejects(make(area).get("theme"), MigrationError);
  assert.equal(area.data.get("bladetest:__schemaVersion"), 9);
});

test("export/import: round trip, validation, and nothing written on invalid input", async () => {
  const area = createFakeArea();
  const s = make(area);
  await s.set("theme", "light");
  const exported = await s.exportSettings();
  assert.deepEqual(exported.settings, { theme: "light", count: 0 });

  const t = make(createFakeArea());
  assert.deepEqual(await t.importSettings(JSON.stringify(exported)), { imported: 2 });
  assert.equal(await t.get("theme"), "light");

  const bad = { ...exported, settings: { theme: "light", count: "x" } };
  const u = make(createFakeArea());
  await assert.rejects(u.importSettings(bad), StorageError);
  assert.equal(await u.get("theme"), "dark");
  await assert.rejects(u.importSettings({ ...exported, namespace: "other" }), StorageError);
  await assert.rejects(u.importSettings({ ...exported, settings: { evil: 1 } }), StorageError);
  await assert.rejects(u.importSettings("{not json"), StorageError);
  await assert.rejects(u.importSettings(JSON.stringify({ ...exported, settings: JSON.parse('{"__proto__":{"x":1}}') })), StorageError);
});

test("version: parsing and precedence", () => {
  assert.equal(parseVersion("1.2"), null);
  assert.equal(parseVersion("01.2.3"), null);
  assert.deepEqual(parseVersion("1.2.3-beta.1+b5").prerelease, ["beta", "1"]);
  const ordered = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "1.0.1", "1.1.0", "2.0.0"];
  for (let i = 0; i < ordered.length - 1; i += 1) {
    assert.equal(compareVersions(ordered[i], ordered[i + 1]), -1, `${ordered[i]} < ${ordered[i + 1]}`);
    assert.equal(compareVersions(ordered[i + 1], ordered[i]), 1);
  }
  assert.equal(compareVersions("1.0.0+a", "1.0.0+b"), 0);
  assert.equal(compareVersions("1.10.0", "1.9.0"), 1);
  assert.equal(isNewer("1.0.1", "1.0.0"), true);
  assert.throws(() => compareVersions("x", "1.0.0"), TypeError);
});

test("release metadata: validation and comparison", () => {
  const meta = { product: "BladeTest", version: "1.0.0", bladeCoreVersion: "1.0.0", minimumBladeCoreVersion: "1.0.0", manifestVersion: 3, releaseChannel: "stable" };
  assert.equal(validateReleaseMetadata(meta).ok, true);
  assert.equal(validateReleaseMetadata({ ...meta, extra: "<script>" }).value.extra, undefined);
  assert.equal(validateReleaseMetadata({ ...meta, manifestVersion: 2 }).ok, false);
  assert.equal(validateReleaseMetadata({ ...meta, version: "latest" }).ok, false);
  assert.equal(validateReleaseMetadata({ ...meta, releaseChannel: "nightly" }).ok, false);
  assert.equal(validateReleaseMetadata(null).ok, false);
  const newer = { ...meta, version: "1.1.0", minimumBladeCoreVersion: "1.2.0" };
  const cmp = compareRelease(meta, newer);
  assert.equal(cmp.updateAvailable, true);
  assert.equal(cmp.compatible, false);
  assert.equal(compareRelease(meta, { ...meta, product: "Other" }).ok, false);
});

test("utilities: json, url, strings, ids", () => {
  assert.equal(safeJsonParse("{").ok, false);
  assert.equal(safeJsonParse("x".repeat(20), { maxLength: 5 }).ok, false);
  assert.deepEqual(safeJsonParse('{"a":1}'), { ok: true, value: { a: 1 } });
  assert.equal(validateUrl("https://a.example/x").ok, true);
  assert.equal(validateUrl("http://a.example").ok, false);
  assert.equal(validateUrl("http://localhost:8080").ok, false);
  assert.equal(validateUrl("http://localhost:8080", { allowLocalHttp: true }).ok, true);
  assert.equal(validateUrl("http://evil.example", { allowLocalHttp: true }).ok, false);
  assert.equal(validateUrl("https://user:pw@a.example").ok, false);
  assert.equal(validateUrl("javascript:alert(1)").ok, false);
  assert.equal(truncate("abcdef", 4), "abc…");
  assert.equal(truncate("abc", 4), "abc");
  assert.equal(normalizeString("  a\u0000b "), "ab");
  assert.match(randomId(), /^[a-f0-9]{32}$/);
  assert.notEqual(randomId(), randomId());
});
