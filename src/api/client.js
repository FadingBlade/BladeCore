// Safe HTTPS request wrapper.
//
// Security notes:
//  - Opt-in: nothing here runs until a feature calls it. No hidden requests.
//  - The destination must be HTTPS (loopback http only when allowLocalHttp is
//    set, for documented local development) and its host must be in the
//    explicit allowlist. Relative paths cannot change the host.
//  - Cross-origin redirects are refused (redirect: "error") so a response
//    cannot bounce a request, and its headers, to a non-allowlisted host.
//  - Cookies are never sent (credentials: "omit").
//  - Authorization headers are produced by an injected getAuthHeader() and
//    are never logged. Request/response bodies are never logged.
//  - Non-idempotent methods (POST/PATCH/DELETE) are never retried; this client
//    does not retry at all.
//  - Do not expose this client to content scripts as a generic fetch proxy.
//  - Host permissions: extension pages can call hosts the server allows via
//    CORS; add host_permissions (preferably optional) only if you need
//    cross-origin access beyond CORS.

import { validateUrl } from "../utilities/validation.js";
import { AbortedError, HttpError, NetworkError, ParseError, TimeoutError, ValidationError } from "./errors.js";

const MAX_RESPONSE_CHARS = 2_000_000;
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

export function createApiClient({
  baseUrl,
  allowedHosts,
  timeoutMs = 10_000,
  allowLocalHttp = false,
  fetchImpl,
  getAuthHeader,
  logger,
} = {}) {
  const checked = validateUrl(baseUrl, { allowLocalHttp });
  if (!checked.ok) throw new ValidationError(checked.error, { reason: "baseUrl" });
  if (!Array.isArray(allowedHosts) || allowedHosts.length === 0) {
    throw new ValidationError("An allowlist of API hosts is required.", { reason: "allowedHosts" });
  }
  const allowed = new Set(allowedHosts.map((h) => String(h).toLowerCase()));
  const base = checked.url;
  if (!allowed.has(base.host.toLowerCase()) && !allowed.has(base.hostname.toLowerCase())) {
    throw new ValidationError("The API host is not on the allowlist.", { reason: "host-not-allowed" });
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) throw new ValidationError("timeoutMs must be a positive integer.", { reason: "timeout" });

  function resolve(path) {
    if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
      throw new ValidationError("Request path must start with a single /.", { reason: "path" });
    }
    const url = new URL(path, base);
    if (url.origin !== base.origin) throw new ValidationError("Request path changed the host.", { reason: "path-origin" });
    return url;
  }

  async function request(method, path, { body, headers = {}, signal, timeoutMs: perCall } = {}) {
    method = String(method).toUpperCase();
    if (!METHODS.has(method)) throw new ValidationError("Unsupported HTTP method.", { reason: "method" });
    const url = resolve(path);
    const doFetch = fetchImpl ?? globalThis.fetch;
    if (typeof doFetch !== "function") throw new NetworkError({ reason: "fetch-unavailable" });

    const init = { method, headers: { Accept: "application/json", ...headers }, credentials: "omit", redirect: "error", cache: "no-store" };
    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    if (getAuthHeader) {
      const value = await getAuthHeader();
      if (value) init.headers.Authorization = value; // never logged
    }

    const controller = new AbortController();
    let timedOut = false;
    const limit = perCall ?? timeoutMs;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, limit);
    const onCallerAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener("abort", onCallerAbort, { once: true });
    }
    init.signal = controller.signal;

    // Log only method, host+path (no query), and outcome.
    const target = `${url.origin}${url.pathname}`;
    try {
      // A signal that is already aborted must not start a request at all.
      if (controller.signal.aborted) throw new AbortedError({ target });
      let response;
      try {
        response = await doFetch(url.toString(), init);
      } catch (err) {
        if (timedOut) throw new TimeoutError({ target, timeoutMs: limit });
        if (controller.signal.aborted) throw new AbortedError({ target });
        throw new NetworkError({ target });
      }
      if (!response.ok) throw new HttpError(response.status, { target });

      if (response.status === 204) return null;
      let text;
      try {
        text = await response.text();
      } catch (err) {
        if (timedOut) throw new TimeoutError({ target, timeoutMs: limit });
        if (controller.signal.aborted) throw new AbortedError({ target });
        throw new NetworkError({ target });
      }
      if (text.length > MAX_RESPONSE_CHARS) throw new ParseError({ target, reason: "too-large" });
      if (text === "") return null;
      try {
        return JSON.parse(text);
      } catch (err) {
        throw new ParseError({ target, reason: "invalid-json" });
      }
    } catch (err) {
      logger?.warn(`${method} request failed`, { target, code: err.code ?? "unknown" });
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onCallerAbort);
    }
  }

  return {
    request,
    get: (path, opts) => request("GET", path, opts),
    post: (path, body, opts) => request("POST", path, { ...opts, body }),
    put: (path, body, opts) => request("PUT", path, { ...opts, body }),
    patch: (path, body, opts) => request("PATCH", path, { ...opts, body }),
    delete: (path, opts) => request("DELETE", path, opts),
    baseUrl: base.origin,
  };
}
