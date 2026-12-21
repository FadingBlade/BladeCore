# Changelog

All notable changes follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - unreleased

First implementation of the BladeCore specification. Not yet released: browser testing in Chrome, Edge and Brave is not yet recorded (see `docs/BROWSER_TESTING.md`), and the license and security contact are pending owner confirmation.

### Added
- Core modules: lifecycle, compatibility, event bus, validated runtime messaging.
- Storage with namespacing, schema validation, sequential migrations, export/import.
- BladeUI: tokens, dark/light/system themes, accessible components, reduced-motion support.
- API client with HTTPS enforcement, host allowlist, timeouts, abort support and normalized errors.
- Optional authentication: provider interface, development-only mock, PKCE helpers, BAC adapter skeleton (unconfigured by design), session store.
- Logging with redaction and sanitized diagnostics export.
- Version and release-metadata utilities.
- Python tooling: manifest/package validator, deterministic packager with checksum and build report, manifest inspector.
- BladeTest demonstrator extension and a minimal example extension.
- JavaScript unit tests, Python unit and integration tests, and an optional Chromium smoke test.
- Documentation set under `docs/`.

### Known limitations
- Content-script packaging of BladeCore modules is not implemented.
- Production BAC integration requires server details that have not been provided.
