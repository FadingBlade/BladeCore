# Contributing to BladeCore

## Conventions

- Plain JavaScript (ES modules), HTML, CSS and Python only. No frameworks, TypeScript, bundlers or Node build steps without owner approval.
- `chrome.*` namespace only; browser differences live in `src/core/compatibility.js`.
- No `eval`, `new Function`, inline event handlers or remote executable code.
- BladeCore modules never import product code. No circular imports.
- Never log or emit tokens, passwords or other secrets.
- Comment security-sensitive behavior and non-obvious lifecycle behavior.
- Do not claim a feature works unless it is implemented and tested.

## Workflow

1. Open an issue describing the change.
2. Make the change on a branch and add or update tests.
3. Run `python tests/run_tests.py` and `python tools/validate.py --project demo/BladeTest`.
4. Update docs and `CHANGELOG.md`.
5. Open a pull request.

## Security reports

Do not open public issues for vulnerabilities. See `SECURITY.md`.
