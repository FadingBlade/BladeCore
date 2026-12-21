import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient, validateResponse, HttpError, TimeoutError, NetworkError, ParseError, ValidationError, AbortedError } from "../../src/api/index.js";
import {
  createAuthManager, createMockProvider, createBacProvider, createSessionStore, AuthError,
  generateCodeVerifier, codeChallengeS256, generateState, buildAuthorizationUrl, parseAuthorizationCallback,
} from "../../src/auth/index.js";
import { createEventBus } from "../../src/core/events.js";
import { createLogger } from "../../src/logging/logger.js";
import { createFakeArea } from "./helpers.js";

const BASE = "https://approved.example";
const mk = (fetchImpl, extra = {}) => createApiClient({ baseUrl: BASE, allowedHosts: ["approved.example"], fetchImpl, ...extra });
const okJson = (obj, status = 200) => async () => ({ ok: status < 400, status, text: async () => JSON.stringify(obj) });

test("api: construction enforces https and allowlist", () => {
  assert.throws(() => createApiClient({ baseUrl: "http://approved.example", allowedHosts: ["approved.example"] }), ValidationError);
  assert.throws(() => createApiClient({ baseUrl: BASE, allowedHosts: [] }), ValidationError);
  assert.throws(() => createApiClient({ baseUrl: BASE }), ValidationError);
  assert.throws(() => createApiClient({ baseUrl: BASE, allowedHosts: ["other.example"] }), ValidationError);
  assert.doesNotThrow(() => createApiClient({ baseUrl: "http://localhost:8787", allowedHosts: ["localhost:8787"], allowLocalHttp: true }));
  assert.throws(() => createApiClient({ baseUrl: "http://evil.example", allowedHosts: ["evil.example"], allowLocalHttp: true }), ValidationError);
});

test("api: success path sends safe request options", async () => {
  let seen;
  const api = mk(async (url, init) => { seen = { url, init }; return { ok: true, status: 200, text: async () => '{"ok":true}' }; });
  assert.deepEqual(await api.get("/health?x=1"), { ok: true });
  assert.equal(seen.url, `${BASE}/health?x=1`);
  assert.equal(seen.init.credentials, "omit");
  assert.equal(seen.init.redirect, "error");
  const post = await mk(async (u, i) => { seen = { u, i }; return { ok: true, status: 200, text: async () => "{}" }; }).post("/x", { a: 1 });
  assert.deepEqual(post, {});
  assert.equal(seen.i.body, '{"a":1}');
  assert.equal(seen.i.headers["Content-Type"], "application/json");
});

test("api: paths cannot change the host", async () => {
  const api = mk(okJson({}));
  for (const bad of ["//evil.example/x", "https://evil.example/x", "relative", "/\\evil.example", "@evil.example"]) {
    await assert.rejects(api.get(bad), ValidationError, bad);
  }
});

test("api: http errors, parse errors, network errors are normalized", async () => {
  await assert.rejects(mk(okJson({ secret: "body" }, 500)).get("/x"), (e) => e instanceof HttpError && e.status === 500 && !JSON.stringify(e.details).includes("secret"));
  await assert.rejects(mk(async () => ({ ok: true, status: 200, text: async () => "<html>" })).get("/x"), ParseError);
  await assert.rejects(mk(async () => { throw new TypeError("Failed to fetch"); }).get("/x"), NetworkError);
  assert.equal(await mk(async () => ({ ok: true, status: 204, text: async () => "" })).get("/x"), null);
});

test("api: timeout and caller abort are distinguished", async () => {
  const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
  await assert.rejects(mk(hang, { timeoutMs: 20 }).get("/x"), TimeoutError);
  const ctl = new AbortController();
  const p = mk(hang).get("/x", { signal: ctl.signal });
  ctl.abort();
  await assert.rejects(p, AbortedError);
  const pre = new AbortController();
  pre.abort();
  await assert.rejects(mk(hang).get("/x", { signal: pre.signal }), AbortedError);
});

test("api: auth header is sent but never logged; logs omit query strings", async () => {
  const logger = createLogger({ module: "api" });
  let header;
  const api = mk(async (u, init) => { header = init.headers.Authorization; return { ok: false, status: 401, text: async () => "" }; }, { logger, getAuthHeader: async () => "Bearer SUPERSECRET" });
  await assert.rejects(api.get("/me?token=abc"), HttpError);
  assert.equal(header, "Bearer SUPERSECRET");
  const dump = JSON.stringify(logger.getEntries());
  assert.ok(!dump.includes("SUPERSECRET") && !dump.includes("token=abc"));
});

test("api: no automatic retries", async () => {
  let calls = 0;
  await assert.rejects(mk(async () => { calls += 1; throw new TypeError("x"); }).post("/x", {}), NetworkError);
  assert.equal(calls, 1);
});

test("api: response validation keeps only schema fields", () => {
  const schema = { name: { type: "string" }, n: { type: "integer", optional: true } };
  assert.deepEqual(validateResponse(schema, { name: "a", extra: "<script>" }), { name: "a" });
  assert.throws(() => validateResponse(schema, { name: 5 }), ValidationError);
  assert.throws(() => validateResponse(schema, {}), ValidationError);
  assert.throws(() => validateResponse(schema, null), ValidationError);
});

test("pkce: RFC 7636 test vector and generated value shapes", async () => {
  assert.equal(await codeChallengeS256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  assert.match(generateCodeVerifier(), /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(generateState(), generateState());
  await assert.rejects(codeChallengeS256("short"), TypeError);
});

test("pkce: authorization URL and strict callback validation", () => {
  const url = new URL(buildAuthorizationUrl({ authorizationEndpoint: "https://idp.example/authorize", clientId: "cid", redirectUri: "https://ext.example/cb", scopes: ["a", "b"], state: "S", codeChallenge: "C" }));
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("scope"), "a b");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.throws(() => buildAuthorizationUrl({ authorizationEndpoint: "http://idp.example/a", clientId: "c", redirectUri: "r", state: "s", codeChallenge: "c" }), TypeError);

  const opts = { redirectUri: "https://ext.example/cb", expectedState: "S" };
  assert.deepEqual(parseAuthorizationCallback("https://ext.example/cb?code=abc&state=S", opts), { code: "abc" });
  const reason = (u) => { try { parseAuthorizationCallback(u, opts); } catch (e) { return e.reason; } return "no-error"; };
  assert.equal(reason(undefined), "cancelled");
  assert.equal(reason("https://ext.example/cb?code=abc&state=WRONG"), "state_mismatch");
  assert.equal(reason("https://ext.example/cb?code=abc"), "state_mismatch");
  assert.equal(reason("https://evil.example/cb?code=abc&state=S"), "bad_redirect");
  assert.equal(reason("https://ext.example/other?code=abc&state=S"), "bad_redirect");
  assert.equal(reason("https://ext.example/cb?error=access_denied&state=S"), "denied");
  assert.equal(reason("https://ext.example/cb?error=server_error&state=S"), "provider_error");
  assert.equal(reason("https://ext.example/cb?state=S"), "missing_code");
});

test("auth: guest by default, mock connect/disconnect transitions and events", async () => {
  const events = createEventBus();
  const seen = [];
  events.on("auth.connected", (p) => seen.push(["connected", p]));
  events.on("auth.disconnected", (p) => seen.push(["disconnected", p]));
  const auth = createAuthManager({ provider: createMockProvider(), sessionStore: createSessionStore({ storageArea: createFakeArea() }), events });
  assert.deepEqual(await auth.getStatus(), { state: "guest", isMock: true, lastError: null });
  assert.equal(await auth.getProfile(), null);
  assert.equal(await auth.hasScope("mock.read"), false);
  const status = await auth.connect();
  assert.equal(status.state, "connected");
  assert.equal(status.isMock, true);
  assert.match((await auth.getProfile()).displayName, /Mock/);
  assert.equal(await auth.hasScope("mock.read"), true);
  assert.equal(await auth.hasScope("other"), false);
  await auth.disconnect();
  assert.equal((await auth.getStatus()).state, "guest");
  assert.deepEqual(seen.map((s) => s[0]), ["connected", "disconnected"]);
  assert.ok(!JSON.stringify(seen).toLowerCase().includes("token"));
});

test("auth: failures return to guest with a coded error; expiry returns to guest", async () => {
  const store = createSessionStore({ storageArea: createFakeArea() });
  const auth = createAuthManager({ provider: createMockProvider({ shouldFail: "denied" }), sessionStore: store });
  await assert.rejects(auth.connect(), (e) => e instanceof AuthError && e.code === "denied");
  const st = await auth.getStatus();
  assert.equal(st.state, "guest");
  assert.equal(st.lastError.code, "denied");

  let now = 1000;
  const provider = { id: "p", isMock: true, connect: async () => ({ profile: { displayName: "x" }, scopes: [], expiresAt: 2000 }), disconnect: async () => {} };
  const a2 = createAuthManager({ provider, sessionStore: createSessionStore({ storageArea: createFakeArea() }), now: () => now });
  await a2.connect();
  assert.equal((await a2.getStatus()).state, "connected");
  now = 2500;
  const expired = await a2.getStatus();
  assert.equal(expired.state, "guest");
  assert.equal(expired.lastError.code, "expired");
});

test("auth: disconnect clears local secrets even if revoke fails; tokens only via getAuthHeader", async () => {
  const area = createFakeArea();
  const provider = { id: "p", isMock: false, connect: async () => ({ profile: { displayName: "u" }, scopes: ["s"], expiresAt: null, secrets: { accessToken: "TOKEN123" } }), disconnect: async () => { throw new Error("offline"); } };
  const auth = createAuthManager({ provider, sessionStore: createSessionStore({ storageArea: area }) });
  const status = await auth.connect();
  assert.ok(!JSON.stringify(status).includes("TOKEN123"));
  assert.equal(await auth.getAuthHeader(), "Bearer TOKEN123");
  await auth.disconnect();
  assert.equal(area.data.size, 0);
  assert.equal(await auth.getAuthHeader(), null);
});

test("auth: session store never falls back to persistent storage", async () => {
  const store = createSessionStore(); // no chrome in Node => memory only
  assert.equal(store.isPersistent(), false);
  await store.save({ a: 1 });
  assert.deepEqual(await store.load(), { a: 1 });
  await store.clear();
  assert.equal(await store.load(), null);
});

test("bac adapter: refuses to run without real configuration (nothing invented)", () => {
  assert.throws(() => createBacProvider({}), (e) => e instanceof AuthError && e.code === "not_configured");
  assert.throws(() => createBacProvider({ clientId: "x" }), AuthError);
});

test("bac adapter: full flow against an injected test server and browser", async () => {
  let authUrl;
  let exchanged;
  const provider = createBacProvider({
    authorizationEndpoint: "https://idp.example/authorize",
    clientId: "cid",
    redirectUri: "https://ext.example/cb",
    scopes: ["profile"],
    launchWebAuthFlow: async ({ url }) => { authUrl = new URL(url); return `https://ext.example/cb?code=CODE1&state=${authUrl.searchParams.get("state")}`; },
    exchangeCode: async (args) => { exchanged = args; return { profile: { displayName: "T" }, scopes: ["profile"], expiresAt: null, secrets: { accessToken: "t" } }; },
  });
  const result = await provider.connect();
  assert.equal(result.profile.displayName, "T");
  assert.equal(exchanged.code, "CODE1");
  assert.equal(authUrl.searchParams.get("code_challenge"), await codeChallengeS256(exchanged.codeVerifier));

  const bad = createBacProvider({
    authorizationEndpoint: "https://idp.example/authorize", clientId: "c", redirectUri: "https://ext.example/cb", scopes: [],
    launchWebAuthFlow: async () => "https://ext.example/cb?code=X&state=forged",
    exchangeCode: async () => { throw new Error("should not be called"); },
  });
  await assert.rejects(bad.connect(), (e) => e instanceof AuthError && e.code === "failed");
  const cancelled = createBacProvider({
    authorizationEndpoint: "https://idp.example/authorize", clientId: "c", redirectUri: "https://ext.example/cb", scopes: [],
    launchWebAuthFlow: async () => { throw new Error("user closed window"); }, exchangeCode: async () => ({}),
  });
  await assert.rejects(cancelled.connect(), (e) => e.code === "cancelled");
});
