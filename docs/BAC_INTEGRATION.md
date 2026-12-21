# BAC (Blade Account Card) integration

**Status: not integrated.** No BAC server details have been provided, so none are assumed. BladeCore ships a provider interface, a mock provider for development, and a production adapter skeleton that **refuses to run until it is configured**.

## What exists

| File | Purpose |
|---|---|
| `src/auth/auth-provider.js` | `createAuthManager` (guest, connecting, connected states), `AuthError`, and `createMockProvider` (development only, no network, no credentials) |
| `src/auth/oauth-pkce.js` | Standards-based helpers: PKCE verifier and S256 challenge (verified against the RFC 7636 test vector), `state`, authorization URL builder, strict callback validation |
| `src/auth/bac-adapter.js` | `createBacProvider(config)`: runs the authorization-code flow using injected configuration and an injected `exchangeCode` function |
| `src/auth/session-store.js` | Session material in `chrome.storage.session` or memory; never in persistent storage |

## What must be confirmed before production use

Do not guess these. Obtain them from the BAC owner and record them in this file.

1. Does BAC support OAuth 2.0 Authorization Code with PKCE (S256)? If not, the adapter cannot be used as is.
2. Authorization endpoint and token endpoint URLs.
3. The registered **client ID** and the exact **redirect URI(s)**. For `chrome.identity.launchWebAuthFlow` the redirect is normally `https://<extension-id>.chromiumapp.org/...`. Extension IDs differ between unpacked and store builds and between stores, so each needs registering.
4. Available scopes, and the minimum set each product needs.
5. Token response format and lifetimes; whether refresh tokens are issued and how they are protected.
6. Token claim rules to validate: issuer, audience, expiry, and any others (for example signing keys / JWKS location, if tokens are JWTs).
7. A revocation endpoint, if any, for disconnect.
8. Profile endpoint or claims for the display name.
9. Whether `chrome.identity` works for BAC in Edge and Brave; otherwise a different redirect handler is needed (the adapter accepts an injected `launchWebAuthFlow` for this reason).

## Integration points

```js
import { createAuthManager, createBacProvider } from "./vendor/bladecore/auth/index.js";

const provider = createBacProvider({
  authorizationEndpoint, clientId, redirectUri, scopes,   // from BAC (unconfirmed)
  exchangeCode: async ({ code, codeVerifier, redirectUri }) => {
    // POST to the BAC token endpoint with createApiClient (allowlisted host).
    // VALIDATE issuer, audience and expiry according to the real BAC protocol here.
    return { profile: { displayName }, scopes, expiresAt, secrets: { accessToken } };
  },
  revoke: async (session) => { /* optional */ },
});
const auth = createAuthManager({ provider, events, logger });
```

`exchangeCode` is intentionally left to the integrator because the request and response formats are BAC-specific. Add `host_permissions` (preferably optional) for the token endpoint only.

## Guest-mode guarantees

- Every extension starts as a guest; `connect()` runs only from an explicit user action.
- Disconnect clears session material and returns to guest without touching other settings, even if server-side revocation fails.
- The mock provider is labelled "development only" in code and in BladeTest's UI.
- Tokens are not placed in events, logs, settings or exports (tested).
