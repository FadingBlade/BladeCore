// Blade Account Card (BAC) adapter: the production integration boundary.
//
// STATUS: NOT CONFIGURED. The real BAC server details have not been provided
// to this project, so nothing here is invented. The adapter refuses to run
// until a complete configuration is supplied, and the token exchange (whose
// request/response format and claim validation rules are BAC-specific) must be
// injected by the integrator. See docs/BAC_INTEGRATION.md for the list of
// facts that need confirmation.
//
// What IS implemented here is the standard, server-independent part of the
// flow: PKCE verifier/challenge, state, authorization URL, and strict callback
// validation (exact redirect URI, state match, denial/cancel handling).

import { AuthError } from "./auth-provider.js";
import {
  OAuthCallbackError,
  buildAuthorizationUrl,
  codeChallengeS256,
  generateCodeVerifier,
  generateState,
  parseAuthorizationCallback,
} from "./oauth-pkce.js";

const REQUIRED = ["authorizationEndpoint", "clientId", "redirectUri", "scopes", "exchangeCode"];

/**
 * config = {
 *   authorizationEndpoint, clientId, redirectUri, scopes: string[],     // all from BAC; requires confirmation
 *   exchangeCode: async ({ code, codeVerifier, redirectUri }) =>
 *       ({ profile, scopes, expiresAt, secrets })                       // BAC-specific; MUST validate issuer,
 *                                                                       // audience and expiry per the real protocol
 *   revoke?: async (session) => void,
 *   launchWebAuthFlow?: ({ url, interactive }) => Promise<string|undefined>   // injectable; defaults to chrome.identity
 * }
 */
export function createBacProvider(config = {}) {
  const missing = REQUIRED.filter((k) => config[k] === undefined || config[k] === null || config[k] === "");
  if (missing.length) {
    throw new AuthError("not_configured", `BAC integration is not configured (missing: ${missing.join(", ")}). Real BAC details require confirmation.`);
  }

  // Browser-specific redirect handling is isolated here. chrome.identity
  // behavior can differ between Chrome, Edge and Brave, so it is injectable
  // and must be verified in each browser (docs/BROWSER_TESTING.md).
  async function launch(url) {
    if (config.launchWebAuthFlow) return config.launchWebAuthFlow({ url, interactive: true });
    const identity = globalThis.chrome?.identity;
    if (!identity?.launchWebAuthFlow) throw new AuthError("not_configured", "Sign-in is not supported in this browser.");
    return identity.launchWebAuthFlow({ url, interactive: true });
  }

  return {
    id: "bac",
    isMock: false,
    async connect() {
      const verifier = generateCodeVerifier();
      const state = generateState();
      const url = buildAuthorizationUrl({
        authorizationEndpoint: config.authorizationEndpoint,
        clientId: config.clientId,
        redirectUri: config.redirectUri,
        scopes: config.scopes,
        state,
        codeChallenge: await codeChallengeS256(verifier),
      });
      let callbackUrl;
      try {
        callbackUrl = await launch(url);
      } catch (err) {
        if (err instanceof AuthError) throw err;
        throw new AuthError("cancelled", "Sign-in was cancelled.");
      }
      let code;
      try {
        ({ code } = parseAuthorizationCallback(callbackUrl, { redirectUri: config.redirectUri, expectedState: state }));
      } catch (err) {
        if (err instanceof OAuthCallbackError) {
          throw new AuthError(err.reason === "cancelled" ? "cancelled" : err.reason === "denied" ? "denied" : "failed", err.message);
        }
        throw err;
      }
      try {
        return await config.exchangeCode({ code, codeVerifier: verifier, redirectUri: config.redirectUri });
      } catch (err) {
        if (err instanceof AuthError) throw err;
        if (err?.code === "network") throw new AuthError("network", "Could not reach the account service.");
        throw new AuthError("failed", "Sign-in could not be completed.");
      }
    },
    async disconnect(session) {
      if (config.revoke) await config.revoke(session);
    },
  };
}
