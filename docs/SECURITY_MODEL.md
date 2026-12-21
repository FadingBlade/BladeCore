# Security model

## Assumptions (threat model)

- Web page content is hostile; content scripts may see hostile DOM.
- Network responses may be malformed or compromised.
- Extension messages may be forged by an untrusted context.
- Imported settings files may be malformed or malicious.
- Service workers can stop at any moment.
- The local device may be compromised independently of the extension.

## Controls and where they are implemented

| Control | Implementation | Tested by |
|---|---|---|
| Least privilege | BladeTest requests `storage` only at install; `notifications` and host access are optional and requested on demand. `validate.py` rejects broad host patterns and `update_url` | `test_validation.py`, `test_bladetest.py` |
| Strict message allowlist | `createMessageRouter` rejects unknown types, invalid envelopes and bad payloads | `core.test.js`, browser smoke ("worker rejects unknown types...") |
| Sender checks in the privileged receiver | `classifySender` requires `sender.id === runtime.id` and an extension-origin URL; content scripts are refused unless a handler opts in | `core.test.js` |
| No leaking of handler internals | Handler exceptions return a generic `handler_error` | `core.test.js` |
| Input and response validation | `validateValue`, `validateResponse`, storage schemas, `validateReleaseMetadata` | unit tests |
| HTTPS and host allowlist | `createApiClient` requires https (loopback http only with `allowLocalHttp`), an explicit allowlist, rejects paths that change host, refuses redirects, sends no cookies | `api-auth.test.js` |
| No remote code, no `eval` | Extension CSP `script-src 'self'`; validator rejects remote imports/scripts, `eval`, `new Function`, string timers, inline scripts and handlers | `test_validation.py` |
| No secrets in logs | `redactText`/`redactValue` redact tokens, bearer values, JWTs, sensitive keys and URL query/fragment | `core.test.js`, browser smoke (export check) |
| Tokens kept out of settings and exports | Session store is separate; exports contain preferences only | `api-auth.test.js` |
| Safe DOM building | BladeUI never uses `innerHTML`; inline `on*` attributes throw | code review, validator warns on `innerHTML` use |
| Safe import | `importSettings` parses data only, validates every key against the schema, rejects unknown/prototype keys, writes nothing if any value is invalid | `storage-utils.test.js`, browser smoke |
| Authorization not in the UI only | The `api.test` handler re-checks the stored enabled flag and host permission itself | code review |

## Residual risks and limitations

- **Local compromise.** Anything in extension storage, including `chrome.storage.session`, can be read by malware running as the same OS user or by someone with the unlocked device. Keep token lifetimes short and do not store secrets in `local`/`sync`.
- **Static scanning is heuristic.** `validate.py` catches common mistakes, not deliberate evasion. Review dependencies and code.
- **Sender URL.** Context classification uses `sender.id` and `sender.url`, which the browser supplies; do not accept messages from `externally_connectable` origins without a separate review.
- **Diagnostics.** Redaction is pattern-based. Free-form text that looks like neither a token nor a URL is not detected, so review exports before sharing.
- **Redirects.** The API client refuses redirects entirely; servers that legitimately redirect must be addressed at their final URL.
- **chrome.identity** behaviour is not verified in Edge and Brave (see `BAC_INTEGRATION.md`).

## Privacy defaults

No analytics, telemetry, advertising, history or page-content collection; no network request unless a user-activated feature needs it; no account requirement; no automatic diagnostic upload. See `PRIVACY.md`. Each extension must publish its own accurate disclosure.
