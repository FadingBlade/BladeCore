// Optional authentication layer.
//
// Guest mode is the default and requires no network. Account connection is
// always user-initiated (connect() is only called from an explicit action).
//
// Provider contract (implemented by the BAC adapter and the mock):
//   {
//     id: string,
//     isMock: boolean,                       // true for development-only providers
//     connect(): Promise<{ profile: { displayName: string }, scopes: string[],
//                          expiresAt: number|null, secrets?: object }>,
//     disconnect(session): Promise<void>     // best-effort server-side revoke
//   }
// `secrets` (tokens) are stored only by the session store and are never returned
// by the manager, emitted in events or logged.

import { createSessionStore } from "./session-store.js";

export class AuthError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "AuthError";
    this.code = code; // "cancelled" | "denied" | "network" | "not_configured" | "expired" | "failed"
  }
}

/**
 * Development-only provider. It performs NO network access and handles NO real
 * credentials. Anything using it must be labelled as a mock in the UI.
 */
export function createMockProvider({ shouldFail = null, delayMs = 0 } = {}) {
  return {
    id: "mock-development-only",
    isMock: true,
    async connect() {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      if (shouldFail) throw new AuthError(shouldFail, "Mock failure for testing.");
      return {
        profile: { displayName: "Mock User (development only)" },
        scopes: ["mock.read"],
        expiresAt: null,
      };
    },
    async disconnect() {},
  };
}

/**
 * Auth manager. States: "guest" -> "connecting" -> "connected" -> "guest".
 * A failed or cancelled connect returns to "guest" with `lastError` set.
 * Connected state is derived from the session store, so it survives a service
 * worker restart when chrome.storage.session exists.
 */
export function createAuthManager({ provider, sessionStore = createSessionStore(), events, logger, now = () => Date.now() } = {}) {
  if (!provider) throw new TypeError("An auth provider is required.");
  let connecting = false;
  let lastError = null;

  async function currentSession() {
    const session = await sessionStore.load();
    if (!session) return null;
    if (session.expiresAt !== null && session.expiresAt !== undefined && session.expiresAt <= now()) {
      await sessionStore.clear();
      lastError = new AuthError("expired", "Your session expired.");
      events?.emit("auth.disconnected", { reason: "expired" });
      return null;
    }
    return session;
  }

  async function getStatus() {
    if (connecting) return { state: "connecting", isMock: provider.isMock, lastError: null };
    const session = await currentSession();
    return {
      state: session ? "connected" : "guest",
      isMock: provider.isMock,
      lastError: lastError ? { code: lastError.code, message: lastError.message } : null,
    };
  }

  async function connect() {
    if (connecting) throw new AuthError("failed", "A sign-in is already in progress.");
    connecting = true;
    lastError = null;
    try {
      const result = await provider.connect();
      await sessionStore.save({
        providerId: provider.id,
        profile: { displayName: String(result.profile?.displayName ?? "") },
        scopes: Array.isArray(result.scopes) ? result.scopes.map(String) : [],
        expiresAt: result.expiresAt ?? null,
        secrets: result.secrets ?? null,
      });
      events?.emit("auth.connected", { providerId: provider.id });
      logger?.info("Account connected", { providerId: provider.id, mock: provider.isMock });
      connecting = false; // so the returned status reflects the stored session
      return await getStatus();
    } catch (err) {
      lastError = err instanceof AuthError ? err : new AuthError("failed", "Sign-in failed.");
      logger?.warn("Account connect failed", { code: lastError.code });
      throw lastError;
    } finally {
      connecting = false;
    }
  }

  async function disconnect() {
    const session = await sessionStore.load();
    try {
      if (session) await provider.disconnect(session);
    } catch (err) {
      // Revocation is best-effort; local material is always cleared below.
      logger?.warn("Provider disconnect failed; clearing local session anyway");
    }
    await sessionStore.clear();
    lastError = null;
    events?.emit("auth.disconnected", { reason: "user" });
    logger?.info("Account disconnected");
  }

  async function getProfile() {
    const session = await currentSession();
    return session ? { ...session.profile } : null;
  }

  async function hasScope(scope) {
    const session = await currentSession();
    return Boolean(session && session.scopes.includes(scope));
  }

  /** For use by the API client only (privileged contexts). Never expose to content scripts. */
  async function getAuthHeader() {
    const session = await currentSession();
    const token = session?.secrets?.accessToken;
    return token ? `Bearer ${token}` : null;
  }

  return { getStatus, connect, disconnect, getProfile, hasScope, getAuthHeader };
}
