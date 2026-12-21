# Release process

BladeCore and every extension are versioned independently with Semantic Versioning (MAJOR: breaking public API, MINOR: compatible feature, PATCH: compatible fix). Browser stores deliver updates; BladeCore never downloads or runs replacement code.

## Releasing BladeCore

1. Update `VERSION`, `package.json` (metadata) and `CHANGELOG.md`.
2. Run `python tests/run_tests.py` (all suites must pass; do not accept a skipped JS suite) and, if you have Node and Playwright, `node tests/browser/chromium_smoke.cjs`.
3. Run `python tools/validate.py --project demo/BladeTest` and `python tools/package.py --project demo/BladeTest`.
4. Complete the manual browser matrix in `BROWSER_TESTING.md` for Chrome, Edge and Brave. Do not release claiming support for a browser with no recorded result.
5. Tag `vX.Y.Z` and publish a GitHub Release containing: source archive, changelog entry, known limitations, the BladeTest ZIP, its `.sha256` file, its build report, the browser test record, and links to `LICENSE` and `PRIVACY.md`.

## Releasing an extension

1. Pin a tested BladeCore version in `bladecore.json`. A BladeCore release never changes a shipped extension automatically; bump the pin deliberately and retest.
2. Bump `manifest.json` `version` and the extension changelog.
3. `python tools/validate.py --project <dir>`; fix every error and read every warning.
4. `python tools/package.py --project <dir> --output dist`. Confirm the build report lists only the BladeCore modules you intend to ship.
5. Install the **ZIP contents** in Chrome, Edge and Brave and run the manual checklist.
6. Upload the ZIP to the Chrome Web Store and Microsoft Edge Add-ons. Update each listing's privacy disclosures and permission justifications to match the manifest.
7. Publish the ZIP, checksum and build report on GitHub Releases for manual installation.

## Reproducibility

Packaging sorts paths, fixes ZIP timestamps and permissions, and records no absolute paths or build times. Two builds from the same sources on the same Python/zlib produce byte-identical ZIPs (tested). The only remaining nondeterminism is that DEFLATE output bytes may differ across zlib versions; file contents and the file list never differ. Compare the per-file hashes in the build report across machines if the ZIP hashes differ.

## Before the first public release

- [ ] Owner confirms the license; add `LICENSE` and update `README.md`/`package.json`.
- [ ] Set a private vulnerability reporting contact in `SECURITY.md`.
- [ ] Complete the browser matrix for all three browsers.
- [ ] Obtain real BAC details if account features are to ship (`BAC_INTEGRATION.md`).
