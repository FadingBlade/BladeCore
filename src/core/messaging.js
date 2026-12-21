// Validated runtime messaging between extension contexts.
//
// Envelope:  { type: string, requestId: string, payload: any }
// Response:  { ok: true, requestId, data }  |  { ok: false, requestId, error: { code, message } }
//
// Security model:
//  - The privileged receiver (usually the service worker) owns an explicit
//    allowlist of message types. Unknown types are rejected.
//  - Every type declares which sender contexts may use it. By default only
//    trusted extension pages (popup/options/new-tab) are allowed. A message
//    from a content script (sender.tab with no extension-page URL) is never
//    treated as a privileged command unless a handler opts in with
//    allowContentScripts, and even then it must validate the payload itself.
//  - Authorization is enforced here in the receiver, not in UI code.
//  - Never put secrets in a message that could reach a content script.
//
// Service-worker restart behavior:
//  - If the worker is stopped, chrome.runtime.sendMessage wakes it. A request
//    that was in flight when the worker was killed is lost: the sender gets a
//    channel-closed error or hits its timeout and must retry. Handlers should
//    therefore be idempotent and keep durable state in storage, not memory.

import { randomId } from "../utilities/ids.js";
import { isPlainObject } from "../utilities/validation.js";

const TYPE_PATTERN = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/;

export class MessageError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "MessageError";
    this.code = code;
  }
}

export function createEnvelope(type, payload = null, requestId = randomId()) {
  if (typeof type !== "string" || !TYPE_PATTERN.test(type)) throw new TypeError("Invalid message type.");
  return { type, requestId, payload };
}

export function validateEnvelope(message) {
  if (!isPlainObject(message)) return "Message must be an object.";
  if (typeof message.type !== "string" || !TYPE_PATTERN.test(message.type)) return "Invalid message type.";
  if (typeof message.requestId !== "string" || !/^[a-f0-9]{8,64}$/.test(message.requestId)) return "Invalid requestId.";
  if (message.payload !== null && message.payload !== undefined && typeof message.payload !== "object") {
    return "Payload must be an object or null.";
  }
  return null;
}

/**
 * Classify a sender. Extension pages have an id matching this extension and a
 * URL under the extension origin. Content scripts report sender.tab and a
 * web page URL (or no extension-origin URL).
 */
export function classifySender(sender, runtimeId, extensionOrigin) {
  if (!sender || sender.id !== runtimeId) return "external";
  const url = typeof sender.url === "string" ? sender.url : "";
  if (extensionOrigin && url.startsWith(extensionOrigin)) return "extension-page";
  if (sender.tab) return "content-script";
  return "external";
}

/**
 * Create the privileged-side router.
 *
 * handlers: {
 *   "settings.get": {
 *     validate(payload) -> string|null   // return an error message, or null when valid
 *     handle(payload, ctx) -> data|Promise<data>
 *     allowContentScripts?: boolean      // default false
 *   }
 * }
 */
export function createMessageRouter({ handlers, runtimeId, extensionOrigin, logger } = {}) {
  if (!isPlainObject(handlers)) throw new TypeError("handlers must be an object.");
  for (const [type, def] of Object.entries(handlers)) {
    if (!TYPE_PATTERN.test(type)) throw new TypeError(`Invalid handler type: ${type}`);
    if (typeof def.handle !== "function" || typeof def.validate !== "function") {
      throw new TypeError(`Handler ${type} needs validate() and handle().`);
    }
  }
  const allowed = new Map(Object.entries(handlers));

  const fail = (requestId, code, message) => ({ ok: false, requestId, error: { code, message } });

  /** Process one message and return a structured response. Never throws. */
  async function handleMessage(message, sender) {
    const envelopeError = validateEnvelope(message);
    if (envelopeError) return fail(typeof message?.requestId === "string" ? message.requestId : null, "invalid_message", envelopeError);

    const { type, requestId } = message;
    const def = allowed.get(type);
    if (!def) {
      logger?.warn("Rejected unknown message type", { type });
      return fail(requestId, "unknown_type", "Unknown message type.");
    }

    const origin = classifySender(sender, runtimeId, extensionOrigin);
    const permitted = origin === "extension-page" || (origin === "content-script" && def.allowContentScripts === true);
    if (!permitted) {
      logger?.warn("Rejected message from untrusted sender", { type, origin });
      return fail(requestId, "forbidden", "Sender is not allowed to use this message type.");
    }

    const payload = message.payload ?? null;
    const invalid = def.validate(payload);
    if (invalid) return fail(requestId, "invalid_payload", String(invalid));

    try {
      const data = await def.handle(payload, { sender, origin });
      return { ok: true, requestId, data: data === undefined ? null : data };
    } catch (err) {
      logger?.error("Message handler failed", { type, error: err });
      // Do not leak internal details to the caller.
      return fail(requestId, "handler_error", "The request could not be completed.");
    }
  }

  /**
   * Register chrome.runtime.onMessage. Call this synchronously at the top
   * level of the service worker so the listener exists when the worker wakes.
   */
  function listen(chromeApi = globalThis.chrome) {
    if (!chromeApi?.runtime?.onMessage) throw new MessageError("unsupported", "chrome.runtime.onMessage is unavailable.");
    chromeApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
      handleMessage(message, sender).then(sendResponse);
      return true; // keep the channel open for the async response
    });
  }

  return { handleMessage, listen, hasType: (t) => allowed.has(t) };
}

/**
 * Send a request to the privileged context and await a structured response.
 * Rejects with MessageError on timeout, transport failure or an error response.
 */
export function sendRequest(type, payload = null, { timeoutMs = 5000, chromeApi = globalThis.chrome } = {}) {
  const envelope = createEnvelope(type, payload);
  if (!chromeApi?.runtime?.sendMessage) {
    return Promise.reject(new MessageError("unsupported", "chrome.runtime.sendMessage is unavailable."));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new MessageError("timeout", "The request timed out.")), timeoutMs);
    const settle = (fn, value) => {
      clearTimeout(timer);
      fn(value);
    };
    let pending;
    try {
      pending = chromeApi.runtime.sendMessage(envelope);
    } catch (err) {
      settle(reject, new MessageError("transport", "The message could not be sent."));
      return;
    }
    Promise.resolve(pending).then(
      (response) => {
        if (!isPlainObject(response) || response.requestId !== envelope.requestId) {
          settle(reject, new MessageError("bad_response", "Received an invalid response."));
        } else if (response.ok === true) {
          settle(resolve, response.data);
        } else {
          const e = response.error || {};
          settle(reject, new MessageError(String(e.code || "error"), String(e.message || "Request failed.")));
        }
      },
      () => settle(reject, new MessageError("transport", "The background context did not respond."))
    );
  });
}
