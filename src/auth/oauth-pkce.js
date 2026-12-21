// Generic OAuth 2.0 Authorization Code + PKCE helpers (RFC 6749, RFC 7636).
// These implement the public standards only. Nothing here knows about any
// specific server: endpoints, client IDs and scopes are always supplied by the
// caller. Cryptography uses Web Crypto; no custom crypto.

import { randomBytes } from "../utilities/ids.js";
import { validateUrl } from "../utilities/validation.js";

function base64Url(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 32 random bytes -> 43-character URL-safe verifier (RFC 7636 section 4.1). */
export function generateCodeVerifier() {
  return base64Url(randomBytes(32));
}

/** S256 challenge = BASE64URL(SHA-256(verifier)). */
export async function codeChallengeS256(verifier) {
  if (typeof verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new TypeError("Invalid code verifier.");
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/** Unguessable value for the OAuth `state` parameter (CSRF protection). */
export function generateState() {
  return base64Url(randomBytes(16));
}

/** Build the authorization request URL. All inputs come from the caller's configuration. */
export function buildAuthorizationUrl({ authorizationEndpoint, clientId, redirectUri, scopes = [], state, codeChallenge }) {
  const checked = validateUrl(authorizationEndpoint);
  if (!checked.ok) throw new TypeError(`authorizationEndpoint: ${checked.error}`);
  if (!clientId || !redirectUri || !state || !codeChallenge) throw new TypeError("Missing required authorization parameter.");
  const url = checked.url;
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  if (scopes.length) url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export class OAuthCallbackError extends Error {
  constructor(reason, message) {
    super(message);
    this.name = "OAuthCallbackError";
    this.reason = reason; // "cancelled" | "denied" | "state_mismatch" | "bad_redirect" | "missing_code" | "provider_error"
  }
}

/**
 * Validate the redirect the browser returned. The redirect URL must match the
 * registered redirectUri exactly (origin + path), the state must match, and an
 * authorization code must be present. Returns { code }.
 */
export function parseAuthorizationCallback(callbackUrl, { redirectUri, expectedState }) {
  if (!callbackUrl) throw new OAuthCallbackError("cancelled", "Sign-in was cancelled.");
  let url;
  let registered;
  try {
    url = new URL(callbackUrl);
    registered = new URL(redirectUri);
  } catch (err) {
    throw new OAuthCallbackError("bad_redirect", "Sign-in returned an invalid address.");
  }
  if (url.origin !== registered.origin || url.pathname !== registered.pathname) {
    throw new OAuthCallbackError("bad_redirect", "Sign-in returned to an unexpected address.");
  }
  const params = url.searchParams;
  if (!safeEqual(params.get("state") ?? "", expectedState ?? "")) {
    throw new OAuthCallbackError("state_mismatch", "Sign-in response could not be verified.");
  }
  const error = params.get("error");
  if (error) {
    throw new OAuthCallbackError(error === "access_denied" ? "denied" : "provider_error", error === "access_denied" ? "Sign-in was denied." : "Sign-in failed.");
  }
  const code = params.get("code");
  if (!code) throw new OAuthCallbackError("missing_code", "Sign-in did not return an authorization code.");
  return { code };
}
