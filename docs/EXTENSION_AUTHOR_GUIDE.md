# Extension author guide

How to build a new FadingBlade extension on BladeCore. The finished example is `examples/minimal-extension/`; the full-featured one is `demo/BladeTest/`.

## 1. Create the extension repository

Each extension has its own repository, manifest, version, permissions and store listing. BladeCore is **not** a dependency you install; you check out the BladeCore tag you pinned and run its Python tools against your project. No Node.js or npm is needed.

```text
my-extension/
├── manifest.json
├── bladecore.json
├── assets/            icons
└── src/
    ├── background.js  (only if you need a service worker)
    ├── popup.html / popup.js / popup.css
    └── options.html / options.js
```

Do not create `vendor/bladecore/` by hand and do not commit it: the tools generate it.

## 2. Create a Manifest V3 manifest

```json
{
  "manifest_version": 3,
  "name": "My Extension",
  "version": "1.0.0",
  "description": "One honest sentence.",
  "action": { "default_popup": "src/popup.html" },
  "permissions": ["storage"],
  "content_security_policy": { "extension_pages": "script-src 'self'; object-src 'self'" }
}
```

Rules enforced by `validate.py`: Manifest V3 only; background must be a `service_worker`; no `update_url`; no broad hosts (`<all_urls>`, `*://*/*`, `https://*/*`) in `host_permissions` or content-script matches; the CSP may not contain `unsafe-eval`, `unsafe-inline` or remote sources; every referenced file must exist.

## 3. Declare a pinned BladeCore version

`bladecore.json` (next to `manifest.json`; it is not shipped in the package):

```json
{ "product": "MyExtension", "bladeCoreVersion": "1.0.0", "modules": ["ui", "storage"] }
```

`modules` are the ones you import directly; their dependencies (for example `utilities`) are added automatically. The tools refuse to package if the checked-out BladeCore `VERSION` differs from your pin. Bump the pin deliberately, re-run your tests, and note it in your changelog.

## 4. Import shared modules

Packaging copies modules to `vendor/bladecore/<module>/`, preserving their relative layout. Import with paths relative to the importing file:

```js
import { createStorage } from "../vendor/bladecore/storage/index.js";
import { BLADECORE_VERSION } from "../vendor/bladecore/version.js";   // generated
```

For unpacked development run `python /path/to/BladeCore/tools/package.py --project . --sync-vendor` once (and after changing the pin); `vendor/bladecore/` is git-ignored.

## 5. Use BladeUI

Link the four stylesheets in this order from every page, and set `data-theme` on `<html>`:

```html
<html lang="en" data-theme="dark">
<link rel="stylesheet" href="../vendor/bladecore/ui/tokens.css">
<link rel="stylesheet" href="../vendor/bladecore/ui/themes.css">
<link rel="stylesheet" href="../vendor/bladecore/ui/base.css">
<link rel="stylesheet" href="../vendor/bladecore/ui/components.css">
<script type="module" src="popup.js"></script>
```

No inline scripts or handlers (the CSP forbids them). Build UI with the component functions, and use `{ on: { click } }` for listeners. Use CSS variables (`var(--blade-primary)`) in your own CSS, never hard-coded colours. Call `initTheme(settings)` on load and `applyTheme()` on change. See `demo/BladeTest/src/tabs/components-tab.js` for every component.

## 6. Store settings

```js
const settings = createStorage({
  namespace: "myext", defaults: { theme: "dark", greeting: "Hello" },
  schema: { theme: { type: "string", enum: ["dark", "light", "system"] }, greeting: { type: "string", maxLength: 40 } },
  version: 1,
});
```

Add `migrations` when the schema changes (bump `version`; see the API reference). Keep secrets, history and page content out of settings. Use `area: "sync"` only for small, sync-appropriate preferences.

## 7. Register events

```js
const events = createEventBus({ logger });
events.on("settings.changed", ({ key }) => refresh(key));
```

Events stay inside one context. For anything that must cross contexts, use storage or messaging.

## 8. Use runtime messaging safely

In the service worker, at top level (not inside an async function):

```js
const router = createMessageRouter({
  handlers: { "notes.count": { validate: (p) => (p === null ? null : "no payload"), handle: async () => countNotes() } },
  runtimeId: chrome.runtime.id, extensionOrigin: chrome.runtime.getURL(""), logger,
});
router.listen();
```

From a page: `await sendRequest("notes.count")`. Checklist: every message type is allowlisted; every payload is validated; authorization lives in the handler; content scripts are refused unless you opt in with `allowContentScripts` and validate defensively; no secrets in messages; handlers are idempotent because the worker may restart mid-request; durable state lives in storage, not memory.

## 9. Add optional permissions

Declare them in the manifest (`optional_permissions`, `optional_host_permissions`) and request them from a click handler **before any other `await`**, so the browser sees a user gesture:

```js
button.addEventListener("click", async () => {
  const granted = await chrome.permissions.request({ origins: ["https://api.example.com/*"] });
  if (!granted) return showUnavailableState();   // degrade gracefully
});
```

Check the capability with `getCapabilityReport()` or `supportsNotifications()` and show a clear unavailable state if missing. BladeTest's Network tab is a working example, including denial handling.

## 10. Add optional BAC authentication

Ship guest mode first: every feature must work without an account, and `connect()` must only run from an explicit user action. Start with `createAuthManager({ provider: createMockProvider() })` in development (and label it as a mock in the UI). The production adapter cannot be enabled until the real BAC details are confirmed; see `BAC_INTEGRATION.md`. Never store tokens in settings or log them.

## 11. Validate and package

```text
python /path/to/BladeCore/tools/validate.py --project .
python /path/to/BladeCore/tools/package.py --project . --output dist
```

Fix every error and read every warning. The build report in `dist/` lists the BladeCore modules and every file with its SHA-256. Check that the ZIP contains no tests, docs or notes (the tool excludes `tests/`, `docs/`, markdown, dotfiles, key files and `bladecore.json`).

## 12. Test in Chrome, Edge and Brave

Follow `docs/BROWSER_TESTING.md` and adapt `demo/BladeTest/tests/manual-test-plan.md`. Test the **unzipped release package**, not just your working copy. Do not claim support for a browser you did not test.

## 13. Publish a release

Follow `docs/RELEASE_PROCESS.md`: bump versions and changelog, pin a tested BladeCore, validate, package, test the ZIP in all three browsers, upload to the Chrome Web Store and Edge Add-ons, and attach the ZIP, checksum and build report to a GitHub Release. Update your store privacy disclosures to match the manifest exactly.
