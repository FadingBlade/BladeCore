# Browser testing

BladeCore targets Google Chrome, Microsoft Edge and Brave (desktop, Manifest V3). **Cross-browser support may only be claimed for a browser once a manual result is recorded below.** Chrome-only or Chromium-only results do not count for the others.

## How to test

1. `python tools/package.py --project demo/BladeTest`
2. Load `dist/BladeTest-1.0.0` unpacked:
   - Chrome: `chrome://extensions`, Developer mode, Load unpacked.
   - Edge: `edge://extensions`, Developer mode, Load unpacked.
   - Brave: `brave://extensions`, Developer mode, Load unpacked.
3. Follow `demo/BladeTest/tests/manual-test-plan.md` and record each step in the table below (browser and version, OS, date, expected, actual, pass/fail, notes, screenshot links).
4. Also install from the unzipped release ZIP and repeat the smoke steps (plan steps 21 and 22).

Brave: repeat the network steps with Shields at defaults and note any blocked requests.

## Automated smoke test (Chromium only)

`node tests/browser/chromium_smoke.cjs [extension-dir] [screenshot-dir]` loads the unpacked extension in Playwright's bundled Chromium, headless. It needs Node.js and Playwright; the project itself does not.

| Field | Value |
|---|---|
| Browser | Chromium 158.0.8127.107 (Playwright bundled build; **not** Chrome, Edge or Brave) |
| OS | Linux (container) |
| Date | 2026-12-20 |
| Extension | BladeTest 1.0.0 packaged from this repository |
| Result | 22 of 22 checks passed |

Checks covered: popup content and guest indicator; popup-to-worker validated messaging; default dark theme; theme change persisted to `chrome.storage.local`; **service worker stopped and restarted on the next message** (start counter 1 to 2); worker rejects unknown types, bad payloads and invalid envelopes; theme applied on the options page; tab keyboard navigation; event-handler failure isolation and log redaction; API test disabled by default; offline behaviour (browser set offline); permission denial path (**simulated** by stubbing `chrome.permissions.request`, because automation cannot answer the real prompt); mock account connect/disconnect; all seven framework compatibility checks passing; capability report matching real API presence; diagnostics export free of secret values; component showcase and dialog focus restoration; reset confirmation (cancel and confirm); settings import rejecting invalid files and accepting valid ones; `system` theme following `prefers-color-scheme`; reduced motion disabling animation; **theme persisting across closing and reopening the browser** (same profile directory); no page errors, console errors or CSP violations.

Not covered by automation: the real browser permission prompts, notifications actually appearing, the installed-from-store flow, and every behaviour in Chrome, Edge and Brave specifically.

## Manual results

Status key: **NOT RUN** means no test has been performed. Nothing below is a pass until someone records it.

| Browser | Version | OS | Date | Tester | Result | Notes |
|---|---|---|---|---|---|---|
| Google Chrome | | | | | NOT RUN | |
| Microsoft Edge | | | | | NOT RUN | |
| Brave | | | | | NOT RUN | |

### Detailed log (copy one block per browser)

| Step | Test case | Expected | Actual | Pass/Fail | Notes / screenshot |
|---|---|---|---|---|---|
| 1 | Install unpacked | No errors; worker active | | | |
| 2 | Popup | BladeCore 1.0.0, Guest mode, worker Responding | | | |
| 3 | Options page | Six sections | | | |
| 4 | Theme change | Applies; persists | | | |
| 5 | Browser restart | Theme persists | | | |
| 6-7 | Reset (cancel, confirm) | Unchanged / defaults | | | |
| 8 | Offline | Local features work; API test says offline | | | |
| 9 | Deny optional permission | Graceful, test not run | | | |
| 10 | Allow permission, run test | Success or categorised error | | | |
| 11-12 | Notifications deny / allow | Graceful / notification shown | | | |
| 13 | Stop service worker, reopen popup | Responds; start counter increases | | | |
| 14-15 | Events, logging | Isolation; redaction | | | |
| 16 | Mock account | Labelled mock; connect/disconnect | | | |
| 17-18 | Diagnostics, export | All Pass; no secrets | | | |
| 19-20 | Keyboard, reduced motion | Focus visible; no animation | | | |
| 21-22 | Install from ZIP contents; ZIP listing | Same behaviour; no dev files | | | |

## Known browser differences to watch

- `chrome.identity.launchWebAuthFlow` redirect behaviour and redirect URL format may differ in Edge and Brave; unverified.
- Brave may hide itself from User-Agent Client Hints, so BladeTest can show "Chromium-based" instead of "Brave". The capability report uses feature detection, not the browser name, for this reason.
- Brave Shields may block requests the API test makes to a development host.
- `chrome.storage.session` requires Chrome 102 or later (the manifest declares `minimum_chrome_version` 102 as the API floor, which is not a tested range).
