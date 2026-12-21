# BladeTest manual test plan

Run this checklist in each of Google Chrome, Microsoft Edge and Brave, then record the results in `docs/BROWSER_TESTING.md`. Build first: `python tools/package.py --project demo/BladeTest`, then load `dist/BladeTest-1.0.0` unpacked.

For each step record: browser and version, operating system, date, expected result, actual result, pass/fail, notes.

| # | Step | Expected |
|---|---|---|
| 1 | Install unpacked | No errors on the extensions page; service worker listed as active |
| 2 | Open the popup | Shows BladeCore 1.0.0, "Guest mode", worker "Responding" |
| 3 | Open options (button in popup) | Opens in a tab with six sections |
| 4 | Change theme to Light, then System, then Dark | Applies immediately in popup and options; "saved" toast appears only after saving |
| 5 | Fully quit and restart the browser | Chosen theme is still applied |
| 6 | Settings > Reset to defaults > Cancel | Nothing changes |
| 7 | Settings > Reset to defaults > confirm | Theme returns to Dark; toast confirms |
| 8 | Disconnect the network (airplane mode) | Popup and options still work; API test reports "offline" |
| 9 | Network: enable the test, enter an endpoint, press Run, **deny** the permission prompt | "Permission not granted"; test not run |
| 10 | Repeat and **allow** (against a server you control, with `GET /health`) | Success or a categorised error (timeout, http, parse) |
| 11 | Press "Enable notifications", deny | "Not enabled"; rest of the extension unaffected |
| 12 | Press "Enable notifications", allow | Notification appears |
| 13 | `chrome://serviceworker-internals` (or the Service Worker link on the extensions page): stop the worker, then reopen the popup | Popup still shows "Responding"; "Worker starts" increased |
| 14 | Events: emit the demo event | "invoked 3 handlers"; two failures isolated |
| 15 | Events: write sample log entries | No secret values or URL queries in the log view |
| 16 | Account: connect, disconnect | Mock banner always visible; states change; no network traffic |
| 17 | Diagnostics: run checks | All compatibility checks Pass; capability report matches the browser |
| 18 | Diagnostics: export, open the file | Valid JSON; no secrets; "[REDACTED]" markers present |
| 19 | Keyboard only: Tab through the options page; Arrow keys on tabs; open and Escape a dialog | Visible focus; focus returns to the opener |
| 20 | Enable reduced motion in the OS | No spinner or transition animation beyond a single frame |
| 21 | Package, then load the **ZIP contents** (unzip first) | Same behaviour as the unpacked build |
| 22 | List the ZIP contents | No tests, docs, markdown, `bladecore.json` or dotfiles |

Brave-specific: also repeat steps 2, 9 and 10 with Brave Shields at default settings and note any blocked request.
