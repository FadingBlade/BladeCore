# BladeCore

<div align="center">

**FADING BLADE · SOFTWARE**

[Organization](https://github.com/FadingBlade) · [Repository](https://github.com/FadingBlade/BladeCore) · [Report an issue](https://github.com/FadingBlade/BladeCore/issues)

</div>

---

BladeCore is the shared, locally bundled foundation for FadingBlade browser extensions. It provides a common UI design system (BladeUI), namespaced settings storage with migrations, an in-context event emitter, validated runtime messaging, lifecycle and compatibility helpers, a safe HTTPS API client, an optional authentication adapter, local logging and diagnostics, version/release metadata utilities, and Python tooling to validate and package extensions.

**Version:** see `VERSION` (`1.0.0`, unreleased). **Status:** implementation complete and tested in Chromium; manual results for Google Chrome, Microsoft Edge and Brave are **not yet recorded** (`docs/BROWSER_TESTING.md`), so those browsers are not yet claimed as verified.

## What BladeCore is not

- Not a browser extension. It is never installed on its own.
- Not a remotely hosted runtime. Each extension bundles the exact BladeCore modules it uses.
- Not an updater. Browser stores update extensions; BladeCore never downloads or executes code.
- Not a telemetry or account service. No network connection or account is required for any core feature.

## Supported browsers

Google Chrome, Microsoft Edge and Brave (desktop), Manifest V3, one Chromium-first codebase using the `chrome.*` namespace.
Cross-browser results are recorded in `docs/BROWSER_TESTING.md`; a browser is only claimed as supported once a result is recorded there.

## Requirements

- Python 3.9+ (validation, packaging, tests). No third-party Python packages.
- A Chromium-based browser to load extensions.
- Node.js is **not** required. (If present, `tests/run_tests.py` additionally runs the JavaScript unit tests with Node's built-in test runner.)

## Repository layout

```text
src/         BladeCore modules (core, ui, storage, api, auth, logging, updates, utilities)
tools/       Python tooling: validate.py, package.py, inspect_manifest.py, common.py
tests/       Unit, integration and fixture files; run_tests.py is the entry point
demo/        BladeTest, the demonstrator extension
examples/    Minimal extension showing the integration pattern
docs/        Architecture, API reference, author guide, security model, release process
```

## Common commands

```text
python tests/run_tests.py                                   # Python tests (+ JS tests if Node is installed)
python tools/validate.py --project demo/BladeTest           # validate
python tools/package.py --project demo/BladeTest            # package to dist/ (ZIP, .sha256, build report)
python tools/package.py --project demo/BladeTest --output dist
python tools/inspect_manifest.py demo/BladeTest/manifest.json
node tests/browser/chromium_smoke.cjs                       # optional: Chromium browser smoke test (needs Node + Playwright)
```

Exit code `0` means success; anything else is a validation or packaging failure. Warnings are printed but do not fail a run.

## Load an unpacked extension

1. Package it: `python tools/package.py --project demo/BladeTest`. This creates the folder `dist/BladeTest-1.0.0`.
2. Open `chrome://extensions` (Chrome), `edge://extensions` (Edge) or `brave://extensions` (Brave) and enable Developer mode.
3. Choose **Load unpacked** and select `dist/BladeTest-1.0.0`.

To edit a project in place instead, run the package command once with `--sync-vendor` to copy the bundled BladeCore modules into the project's git-ignored `vendor/bladecore/`, then load the project folder itself.

## Create a new extension

See `docs/EXTENSION_AUTHOR_GUIDE.md`.

## Documentation

`docs/ARCHITECTURE.md`, `docs/API_REFERENCE.md`, `docs/EXTENSION_AUTHOR_GUIDE.md`, `docs/SECURITY_MODEL.md`, `docs/BAC_INTEGRATION.md`, `docs/BROWSER_TESTING.md`, `docs/RELEASE_PROCESS.md`. Also `SECURITY.md`, `PRIVACY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`.

## License

No license has been selected yet. The specification recommends MIT but requires the project owner to confirm. A `LICENSE` file will be added only after confirmation.


---

<div align="center">

**A Fading Blade project**

[GitHub Organization](https://github.com/FadingBlade) · [All repositories](https://github.com/orgs/FadingBlade/repositories)

</div>
