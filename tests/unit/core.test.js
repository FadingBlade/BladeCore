import test from "node:test";
import assert from "node:assert/strict";
import { createEventBus } from "../../src/core/events.js";
import { createLifecycle } from "../../src/core/lifecycle.js";
import { createMessageRouter, sendRequest, createEnvelope, MessageError } from "../../src/core/messaging.js";
import { getCapabilityReport, supportsNotifications, supportsOffscreenDocuments } from "../../src/core/compatibility.js";
import { createLogger } from "../../src/logging/logger.js";

test("events: on, once, off and unsubscribe", () => {
  const bus = createEventBus();
  const seen = [];
  const unsub = bus.on("core.started", (p) => seen.push(["on", p]));
  bus.once("core.started", (p) => seen.push(["once", p]));
  assert.equal(bus.emit("core.started", 1), 2);
  assert.equal(bus.emit("core.started", 2), 1);
  assert.deepEqual(seen, [["on", 1], ["once", 1], ["on", 2]]);
  unsub();
  assert.equal(bus.emit("core.started", 3), 0);
  assert.equal(bus.listenerCount("core.started"), 0);
});

test("events: a throwing handler does not break others and is logged", async () => {
  const logger = createLogger({ module: "t" });
  const bus = createEventBus({ logger });
  let ran = false;
  bus.on("core.error", () => { throw new Error("boom"); });
  bus.on("core.error", () => { ran = true; });
  bus.on("core.error", async () => { throw new Error("async boom"); });
  bus.emit("core.error", {});
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(ran, true);
  assert.equal(logger.getEntries().filter((e) => e.level === "error").length, 2);
});

test("events: invalid names and handlers are rejected", () => {
  const bus = createEventBus();
  assert.throws(() => bus.on("bad name", () => {}), TypeError);
  assert.throws(() => bus.on("nodot", () => {}), TypeError);
  assert.throws(() => bus.on("a.b", "nope"), TypeError);
});

test("lifecycle: start is idempotent and stop resets", async () => {
  let starts = 0;
  const lc = createLifecycle({ name: "t", onStart: async () => { starts += 1; } });
  await Promise.all([lc.start(), lc.start()]);
  await lc.start();
  assert.equal(starts, 1);
  assert.equal(lc.isStarted(), true);
  await lc.stop();
  assert.equal(lc.isStarted(), false);
});

test("lifecycle: failed start leaves it stopped and can retry", async () => {
  let fail = true;
  const lc = createLifecycle({ onStart: async () => { if (fail) throw new Error("x"); } });
  await assert.rejects(lc.start());
  assert.equal(lc.isStarted(), false);
  fail = false;
  await lc.start();
  assert.equal(lc.isStarted(), true);
});

const ORIGIN = "chrome-extension://abc/";
const page = { id: "abc", url: `${ORIGIN}popup.html` };
function router(extra = {}) {
  return createMessageRouter({
    runtimeId: "abc",
    extensionOrigin: ORIGIN,
    handlers: {
      "settings.get": {
        validate: (p) => (p && typeof p.key === "string" ? null : "key required"),
        handle: (p) => ({ value: p.key }),
      },
      "content.hello": {
        allowContentScripts: true,
        validate: () => null,
        handle: () => "hi",
      },
      "boom.now": { validate: () => null, handle: () => { throw new Error("secret detail"); } },
      ...extra,
    },
  });
}

test("messaging: valid request from extension page succeeds", async () => {
  const id = "0123456789abcdef";
  const res = await router().handleMessage({ type: "settings.get", requestId: id, payload: { key: "theme" } }, page);
  assert.deepEqual(res, { ok: true, requestId: id, data: { value: "theme" } });
});

test("messaging: unknown types, bad payloads and bad envelopes are rejected", async () => {
  const r = router();
  const id = "0123456789abcdef";
  assert.equal((await r.handleMessage({ type: "nope.nope", requestId: id, payload: null }, page)).error.code, "unknown_type");
  assert.equal((await r.handleMessage({ type: "settings.get", requestId: id, payload: {} }, page)).error.code, "invalid_payload");
  assert.equal((await r.handleMessage({ type: "settings.get", requestId: "x", payload: {} }, page)).error.code, "invalid_message");
  assert.equal((await r.handleMessage("string", page)).error.code, "invalid_message");
});

test("messaging: content scripts and foreign senders cannot run privileged types", async () => {
  const r = router();
  const id = "0123456789abcdef";
  const cs = { id: "abc", tab: { id: 1 }, url: "https://evil.example/" };
  const foreign = { id: "other", url: `${ORIGIN}popup.html` };
  assert.equal((await r.handleMessage({ type: "settings.get", requestId: id, payload: { key: "a" } }, cs)).error.code, "forbidden");
  assert.equal((await r.handleMessage({ type: "settings.get", requestId: id, payload: { key: "a" } }, foreign)).error.code, "forbidden");
  assert.equal((await r.handleMessage({ type: "content.hello", requestId: id, payload: null }, cs)).ok, true);
});

test("messaging: handler errors do not leak details", async () => {
  const res = await router().handleMessage({ type: "boom.now", requestId: "0123456789abcdef", payload: null }, page);
  assert.equal(res.error.code, "handler_error");
  assert.ok(!JSON.stringify(res).includes("secret detail"));
});

test("messaging: sendRequest resolves data, rejects on error and times out", async () => {
  const ok = { runtime: { sendMessage: async (env) => ({ ok: true, requestId: env.requestId, data: 5 }) } };
  assert.equal(await sendRequest("a.b", null, { chromeApi: ok }), 5);

  const bad = { runtime: { sendMessage: async (env) => ({ ok: false, requestId: env.requestId, error: { code: "forbidden", message: "no" } }) } };
  await assert.rejects(sendRequest("a.b", null, { chromeApi: bad }), (e) => e instanceof MessageError && e.code === "forbidden");

  const mismatch = { runtime: { sendMessage: async () => ({ ok: true, requestId: "other", data: 1 }) } };
  await assert.rejects(sendRequest("a.b", null, { chromeApi: mismatch }), (e) => e.code === "bad_response");

  const hang = { runtime: { sendMessage: () => new Promise(() => {}) } };
  await assert.rejects(sendRequest("a.b", null, { chromeApi: hang, timeoutMs: 20 }), (e) => e.code === "timeout");

  await assert.rejects(sendRequest("a.b", null, { chromeApi: {} }), (e) => e.code === "unsupported");
  assert.throws(() => createEnvelope("Bad Type"), TypeError);
});

test("compatibility: reports only what exists", () => {
  const fake = { runtime: { sendMessage() {}, getManifest: () => ({ manifest_version: 3 }) }, storage: { local: {} } };
  const report = getCapabilityReport(fake);
  assert.equal(report.manifestVersion, 3);
  assert.equal(report.apis.storageLocal, true);
  assert.equal(report.apis.storageSync, false);
  assert.equal(report.apis.runtimeMessaging, true);
  assert.equal(supportsNotifications(fake), false);
  assert.equal(supportsOffscreenDocuments(fake), false);
  assert.equal(supportsNotifications({}), false);
});

test("logger: redacts secrets, strips URL queries, bounds buffer, debug off by default", () => {
  const log = createLogger({ module: "t", maxEntries: 3 });
  log.debug("hidden");
  assert.equal(log.getEntries().length, 0);
  log.info("calling https://api.example/path?token=abc#frag with Bearer abc.def.ghi", {
    accessToken: "SECRET1",
    nested: { password: "SECRET2", statusCode: 500 },
    jwt: "eyJhbGciOi.eyJzdWIiOiIx.sig",
  });
  const [e] = log.getEntries();
  const text = JSON.stringify(e);
  for (const s of ["SECRET1", "SECRET2", "token=abc", "#frag", "abc.def.ghi"]) assert.ok(!text.includes(s), s);
  assert.equal(e.context.nested.statusCode, 500);
  for (let i = 0; i < 5; i += 1) log.info(`m${i}`);
  assert.equal(log.getEntries().length, 3);
  assert.equal(log.child("other").getEntries().length, 3); // shared buffer
  const diag = log.exportDiagnostics({ refreshToken: "SECRET3" });
  assert.ok(!JSON.stringify(diag).includes("SECRET3"));
});
