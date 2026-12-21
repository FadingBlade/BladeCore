# BladeTest

BladeTest is the BladeCore demonstrator: a Manifest V3 extension that exercises every shared module in a real browser. It is a developer tool, not a consumer product.

## What it shows

| Area | Where |
|---|---|
| BladeCore version, guest-mode indicator, theme selector, reset with confirmation, background status | Popup |
| Settings, export/import, debug logging, reset | Options > Settings |
| Event bus with failure isolation, redacted structured logging | Options > Events & logging |
| Opt-in API test (off by default), optional permission request and denial handling | Options > Network & permissions |
| Mock account connect/disconnect (clearly labelled mock) | Options > Account |
| Capability report, framework compatibility report, sanitized diagnostics export | Options > Diagnostics |
| Every BladeUI component | Options > Components |

## Run it unpacked

```text
python tools/package.py --project demo/BladeTest        # from the BladeCore repo root
```

Then in `chrome://extensions`, `edge://extensions` or `brave://extensions`, enable Developer mode, choose **Load unpacked**, and select `dist/BladeTest-1.0.0`.

To load `demo/BladeTest` directly while editing, run the same command with `--sync-vendor` once; it copies the bundled BladeCore modules into `demo/BladeTest/vendor/bladecore` (git-ignored).

## Security behaviour

- Install-time permissions: `storage` only. No host permissions, no content scripts.
- Optional: `notifications`, and host access to a server you enter, requested only when you press the relevant button.
- No telemetry, no page content access, no remote code. The API test sends a single `GET /health` to the endpoint you configure, only after you enable it and grant access.
- The account screen uses a mock provider. It contacts nothing and is labelled as a mock.

## Testing

See `tests/manual-test-plan.md` for the manual checklist and `docs/BROWSER_TESTING.md` in the repository root for recorded results.
