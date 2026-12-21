# API reference

In an extension, modules are imported from `vendor/bladecore/<module>/index.js` (relative to the importing file). In this repository the same files live under `src/<module>/`. Utilities have no index; import the file you need (`utilities/validation.js`, `strings.js`, `ids.js`, `dates.js`).

"Contexts" lists where a module can run: **SW** service worker, **Page** popup/options/new-tab pages, **CS** content script (BladeCore modules are ES modules; see ARCHITECTURE.md, deferred items).

---

## core

Import: `vendor/bladecore/core/index.js`. Contexts: SW, Page. Permissions: none unless noted.

### `createLifecycle({ name, logger, onStart, onStop })`
Returns `{ start(), stop(), isStarted(), name }`. `start()` is idempotent and concurrent calls share one in-flight start; a failed start leaves the lifecycle stopped and can be retried. `onStart`/`onStop` may be async. It creates no timers. Persist important state yourself; do not treat memory as the source of truth in a service worker.

### `createEventBus({ logger })`
Returns `{ on(name, handler) -> unsubscribe, once(name, handler) -> unsubscribe, off(name, handler) -> boolean, emit(name, payload) -> number, listenerCount(name) }`.
Event names must look like `area.name` (else `TypeError`). A handler that throws or rejects is logged and does not stop other handlers; `emit` returns the number of handlers invoked. `CORE_EVENTS` lists the suggested names. In-context only. Never put secrets in payloads.

```js
const events = createEventBus({ logger });
const off = events.on("settings.changed", ({ key }) => render(key));
events.emit("settings.changed", { key: "theme" });
```

### Messaging
Envelope: `{ type, requestId, payload }`. Types match `area.name` with camelCase segments; `requestId` is 8-64 lowercase hex characters; `payload` is an object or null.
Response: `{ ok: true, requestId, data }` or `{ ok: false, requestId, error: { code, message } }`.

**`createMessageRouter({ handlers, runtimeId, extensionOrigin, logger })`** (privileged receiver, normally the service worker). `handlers` maps type to `{ validate(payload) -> string|null, handle(payload, { sender, origin }) -> data, allowContentScripts?: boolean }`. Returns `{ handleMessage(message, sender) -> Promise<response>, listen(chromeApi?), hasType(type) }`.
Response error codes: `invalid_message`, `unknown_type`, `forbidden` (sender not an extension page, or a content script without `allowContentScripts`), `invalid_payload`, `handler_error` (details are never leaked). Call `listen()` synchronously at the top level of the worker. Throws `TypeError` on malformed handler definitions and `MessageError("unsupported")` if `chrome.runtime.onMessage` is missing.

**`sendRequest(type, payload = null, { timeoutMs = 5000, chromeApi })`** resolves with `data` or rejects with `MessageError` whose `code` is `timeout`, `transport`, `bad_response`, `unsupported`, or the error code the receiver returned.

**`createEnvelope(type, payload, requestId)`**, **`validateEnvelope(message) -> string|null`**, **`classifySender(sender, runtimeId, extensionOrigin) -> "extension-page"|"content-script"|"external"`**.

```js
// service worker, top level
createMessageRouter({
  handlers: { "settings.ping": { validate: (p) => (p === null ? null : "no payload"), handle: () => "pong" } },
  runtimeId: chrome.runtime.id, extensionOrigin: chrome.runtime.getURL(""), logger,
}).listen();
// popup
await sendRequest("settings.ping");
```
Security: authorization happens in the receiver. Do not send secrets to content scripts. A request in flight when the worker dies is lost; retry idempotent requests.

### Compatibility
`getCapabilityReport(root?) -> { manifestVersion, browser: { name, version }, apis: { storageLocal, storageSync, storageSession, runtimeMessaging, alarms, notifications, offscreenDocuments, identity, optionalPermissions, systemTheme } }`; `detectBrowser()` (client hints, `"unknown"` when not reliable); and booleans `supportsStorage`, `supportsSyncStorage`, `supportsSessionStorage`, `supportsRuntimeMessaging`, `supportsAlarms`, `supportsNotifications`, `supportsOffscreenDocuments`, `supportsIdentity`, `supportsOptionalPermissions`, `supportsSystemTheme`. They return `false` rather than throwing when an API or its permission is absent.

---

## storage

Import: `vendor/bladecore/storage/index.js`. Contexts: SW, Page. Permission: `storage`.

### `createStorage({ namespace, area = "local", defaults, schema, version = 1, migrations, logger, events, storageArea })`
- `namespace`: `[a-z][a-z0-9_-]{0,63}` (else `StorageError("invalid")`). Keys are stored as `<namespace>:s:<key>`; the schema version as `<namespace>:__schemaVersion`.
- `schema`: `{ key: { type: "string"|"boolean"|"number"|"integer"|"object"|"array", enum?, minLength?, maxLength?, min?, max? } }`. Inferred from `defaults` if omitted. Defaults are validated at creation.
- `area`: `"local"` (default) or `"sync"` (small quotas; only for small, sync-appropriate preferences).
- `storageArea`: inject a `chrome.storage`-compatible area (used in tests).

Methods (all async): `get(key)`, `set(key, value)`, `remove(key)`, `getAll()`, `clearNamespace()` (removes only this namespace, including the version), `resetToDefaults()` (removes values, keeps the version), `exportSettings()`, `importSettings(objectOrJson)` (validates everything first; writes nothing if any value is invalid; max 100 KB as string), `init()`.
Errors: `StorageError` with `code` `unavailable` | `invalid` | `quota` | `unknown`; `MigrationError`. Stored values that fail validation are ignored in favour of the default but never deleted. `set`/`remove` emit `settings.changed` with `{ key }` (no value) when an `events` bus is supplied.

**Migrations:** `migrations = { 2: (values) => newValues, ... }`. Steps run sequentially in memory; storage is written once, only if all succeed, so a failure (or data from a newer schema) leaves existing data untouched and throws `MigrationError`. Never wipe settings to recover.

```js
const settings = createStorage({ namespace: "myext", defaults: { theme: "dark" }, schema: { theme: { type: "string", enum: ["dark", "light"] } } });
await settings.set("theme", "light");
```
Security: do not store secrets, browsing history or page content here.

`planMigration(values, storedVersion, targetVersion, migrations)` is the pure planner; `BASE_DEFAULTS`/`BASE_SCHEMA` provide `theme` and `debugLogging`.

---

## ui

Import: `vendor/bladecore/ui/index.js` plus the stylesheets `tokens.css`, `themes.css`, `base.css`, `components.css` linked from HTML in that order. Contexts: Page. Permissions: none.

Theme: set `data-theme="dark" | "light" | "system"` on `<html>`. `applyTheme(theme, doc?) -> effectiveTheme`; `initTheme(storage, doc?)` reads `theme` from a storage handle and applies it (falls back to dark if storage fails); `THEMES`.

Components (all return DOM elements and build text with text nodes, never `innerHTML`):
`h(tag, attrs, ...children)` (`{ on: { click } }` for listeners; `on*` attributes throw), `button({ label, variant, type, disabled, loading, onClick })`, `setButtonLoading(el, bool)`, `iconButton({ label, icon, onClick })` (label required), `card({ title, headingLevel, children })`, `panel(children)`, `divider()`, `spinner({ label })`, `textInput`, `textarea`, `select`, `checkbox`, `toggle` (each returns `{ element, input }`), `settingsRow({ title, description, control })`, `tabs({ tabs, selected, label, onChange })` (WAI-ARIA tabs with arrow/Home/End keys), `alert({ kind, message, title })`, `badge({ kind, text })` (status always has icon and text), `emptyState`, `createToaster(parent) -> { show({ message, kind, timeoutMs }) }` (errors persist until dismissed), `openDialog({ title, body, actions, dismissValue }) -> Promise` and `confirmDialog({ title, message, confirmLabel, cancelLabel, danger }) -> Promise<boolean>` (native `<dialog>`; focus trapped, Escape closes, focus restored), `withTooltip(target, text)`.
Variants: button `primary|secondary|quiet|danger`; kinds `info|success|warning|danger`.
Accessibility: native controls, visible focus, labelled fields, `prefers-reduced-motion` honoured, status never by colour alone. Contrast ratios for both themes were computed against WCAG thresholds when the themes were written.

---

## api

Import: `vendor/bladecore/api/index.js`. Contexts: SW, Page. Permissions: host permissions (preferably optional) for cross-origin hosts, unless the server's CORS allows the request.

### `createApiClient({ baseUrl, allowedHosts, timeoutMs = 10000, allowLocalHttp = false, fetchImpl, getAuthHeader, logger })`
Throws `ValidationError` at creation if `baseUrl` is not https (loopback http only with `allowLocalHttp`), `allowedHosts` is empty, or the base host is not listed. Returns `{ request(method, path, opts), get, post, put, patch, delete, baseUrl }`.
Options per call: `body` (JSON), `headers`, `signal` (`AbortSignal`), `timeoutMs`. Paths must start with a single `/` and may not change host. Requests send no cookies, refuse redirects and are never retried. Responses over 2M characters are rejected. `204` and empty bodies return `null`.
Errors (all extend `ApiError` with `.code` and a user-safe `.userMessage`): `NetworkError` (`network`), `TimeoutError` (`timeout`), `AbortedError` (`aborted`), `HttpError` (`http`, has `.status`), `ParseError` (`parse`), `ValidationError` (`validation`), `PermissionError` (`permission`), `AuthenticationError` (`authentication`). The last two are provided for callers; the client itself raises the others.
Logging records method, origin+path and error code only. Never authorization headers, query strings or bodies.

`validateResponse(schema, data)` returns only the schema's fields, or throws `ValidationError`. Mark optional fields `{ optional: true }`.

---

## auth

Import: `vendor/bladecore/auth/index.js`. Contexts: SW, Page (not content scripts). Permissions: `identity` only for the real adapter's default redirect handling.

- `createAuthManager({ provider, sessionStore, events, logger, now })` -> `{ getStatus(), connect(), disconnect(), getProfile(), hasScope(scope), getAuthHeader() }`. `getStatus()` returns `{ state: "guest"|"connecting"|"connected", isMock, lastError }`. Expired sessions are cleared and return to guest. `getAuthHeader()` is for the API client in a privileged context only. Emits `auth.connected` / `auth.disconnected` without tokens.
- `createMockProvider({ shouldFail, delayMs })`: **development only**. No network, no credentials. `isMock` is `true`.
- `createBacProvider(config)`: production adapter skeleton; throws `AuthError("not_configured")` until fully configured. See `BAC_INTEGRATION.md`.
- `createSessionStore({ storageArea })`: `chrome.storage.session` or memory only; `isPersistent()` tells which.
- PKCE: `generateCodeVerifier()`, `codeChallengeS256(verifier)`, `generateState()`, `buildAuthorizationUrl({...})`, `parseAuthorizationCallback(url, { redirectUri, expectedState })` (exact redirect match, state check, handles cancel/denial). `OAuthCallbackError.reason` is `cancelled|denied|state_mismatch|bad_redirect|missing_code|provider_error`.
- `AuthError.code`: `cancelled|denied|network|not_configured|expired|failed`.

---

## logging

Import: `vendor/bladecore/logging/index.js`. Contexts: all. Permissions: none.

`createLogger({ module, level = "info", maxEntries = 500 })` -> `{ debug, info, warn, error, child(name), setLevel, getLevel, getEntries, clear, exportDiagnostics(extra) }`. Entries are `{ timestamp, level, module, message, context? }`, redacted before storage, bounded, local only, debug off by default. `exportDiagnostics` returns `{ generatedAt, note, extra, entries }` with `extra` redacted too. Also `redactText`, `redactValue`, `sanitizeUrl`. Redaction is pattern-based (see SECURITY_MODEL.md); review exports before sharing.

---

## updates

Import: `vendor/bladecore/updates/index.js`. Contexts: all. Pure functions; no network, no code download.

`parseVersion(text) -> object|null`, `compareVersions(a, b) -> -1|0|1` (throws `TypeError` on invalid input; full semver precedence including prerelease), `isNewer(candidate, current)`, `validateReleaseMetadata(meta) -> { ok, value | errors }` (copies only known fields), `compareRelease(installed, published) -> { ok, updateAvailable, compatible, reasons }`.

---

## utilities

Pure helpers, any context. `validation.js`: `isPlainObject`, `safeJsonParse(text, { maxLength })` -> `{ ok, value | error }`, `parseUrl`, `validateUrl(text, { allowLocalHttp })` (rejects non-https, credentials), `validateValue(rule, value, path)`. `strings.js`: `normalizeString`, `truncate`. `ids.js`: `randomBytes(n)`, `randomId(bytes = 16)` (Web Crypto; throws if unavailable). `dates.js`: `nowIso`, `formatDateTime`.

---

## Python tools

| Command | Purpose | Exit codes |
|---|---|---|
| `python tools/validate.py --project DIR [--json]` / `--dir DIR` | Stage in a temp directory (or use `DIR` as is) and validate manifest, permissions, CSP, file references, HTML, JS imports and patterns, secrets, dev-only files | 0 ok, 1 errors, 2 usage |
| `python tools/package.py --project DIR [--output DIR] [--sync-vendor]` | Validate, build the deterministic ZIP, verify it, write `.sha256` and build report | 0 ok, 1 failure, 2 usage |
| `python tools/inspect_manifest.py MANIFEST [--json]` | Print identity, entry points, permissions and warnings | 0 ok, 1 problems, 2 unreadable |
| `python tests/run_tests.py [--allow-skip-js]` | Python tests, plus JS tests when Node is installed | 0 pass, 1 fail (a skipped JS suite fails unless `--allow-skip-js`) |
