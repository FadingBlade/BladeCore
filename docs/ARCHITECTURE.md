# Architecture

BladeCore is a shared **source** framework. Each extension copies the exact modules it needs into its own package at build time (`vendor/bladecore/`). Nothing is loaded from a server at runtime, and a new BladeCore release never changes an already-released extension.

## Layers

1. **Product extension**: manifest, pages, features, permissions.
2. **BladeCore public API**: each module's `index.js` (see `API_REFERENCE.md`).
3. **BladeCore modules**: `core`, `ui`, `storage`, `api`, `auth`, `logging`, `updates`, `utilities`.
4. **Browser APIs**: `chrome.storage`, `chrome.runtime`, and others only when permissioned.
5. **Optional services**: BAC and other HTTPS APIs, used only when a feature the user activated needs them.

## Dependency direction

```text
ui ──────────────► utilities
storage ─────────► utilities
core ────────────► utilities
api ─────────────► utilities
auth ────────────► utilities
updates ─────────► utilities
logging            (no dependencies)
```

Rules (enforced by review and by the packaging tool's import checks): product code imports BladeCore, never the reverse; UI does not import auth; storage does not import api; logging never transmits; there are no cycles. `tools/common.py::module_closure` reads these imports to decide which modules to bundle.

## Execution contexts

| Context | Lifetime | What it may do | State |
|---|---|---|---|
| Service worker | Stopped and restarted by the browser at any time | Privileged logic, message handling, network via the API client | None in memory is authoritative |
| Popup | Closed when it loses focus | Short-lived UI | Reads settings on open |
| Options page | Open until the tab closes | Settings UI, diagnostics | Reads settings on open |
| Content script | Per page, untrusted data | (BladeTest has none) | Never receives secrets |

JavaScript variables are **not** shared between contexts. Contexts cooperate through `chrome.storage` (durable state) and validated `chrome.runtime` messages (requests). The in-context `core/events.js` bus never crosses contexts.

### Service-worker behaviour

- Listeners that the browser needs at wake-up are registered synchronously at top level (`router.listen()` in `demo/BladeTest/src/background.js`).
- A request in flight when the worker is killed is lost; `sendRequest` then rejects with `transport` or `timeout`, and callers retry. Handlers should be idempotent.
- BladeTest persists a start counter in `chrome.storage.session`, so a restart is observable. In-memory log buffers are cleared on restart by design.
- No `setInterval` polling; scheduled work would use `chrome.alarms` with the `alarms` permission.

## Packaging

`tools/package.py` stages product files plus the required BladeCore modules, validates the staged tree, builds a deterministic ZIP, verifies it by re-extracting and re-validating, then writes a SHA-256 file and a build report. It copies and reads files only; it never executes extension code. The pinned BladeCore version lives in the product's `bladecore.json` (not in `manifest.json`, because browsers warn about unknown manifest keys).

## Decisions and trade-offs

| Decision | Reason | Trade-off |
|---|---|---|
| Source framework, bundled per extension | Independence, no remote code, store-compliant | Each product must be rebuilt to adopt fixes |
| Plain ES modules, no bundler | Spec requirement; simple review | Module files are shipped individually (more files in the ZIP) |
| `bladecore.json` beside the manifest | Avoids unknown-key warnings | One more file to maintain |
| Static validator uses regexes plus a small comment stripper, not a JS parser | No dependencies | Heuristic: a determined author can evade it. It is a guard rail, not a proof |
| Session tokens only in `chrome.storage.session` or memory | Never persisted to disk | Sign-in is lost when the browser closes |
| `chrome.*` namespace only | Spec; all three browsers support it | No Firefox support |

## Deferred or not implemented

- **Content-script packaging.** Content scripts cannot be declared as ES modules in the manifest. The packaging tool validates content-script file references but does not produce classic-script builds of BladeCore modules. A product that needs shared code in a content script must use dynamic `import()` through `web_accessible_resources` or a hand-written classic script. Not needed by BladeTest, so deferred.
- **Production BAC integration.** Requires real server facts; see `BAC_INTEGRATION.md`.
- **`LICENSE` file.** Awaiting the owner's confirmation (see `README.md`).
