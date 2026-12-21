// Random identifiers from Web Crypto. Never use Math.random for IDs, request
// IDs, OAuth state or PKCE values.

function getCrypto() {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== "function") {
    throw new Error("Web Crypto is not available in this context.");
  }
  return c;
}

/** Cryptographically random bytes. */
export function randomBytes(length) {
  if (!Number.isInteger(length) || length < 1 || length > 1024) {
    throw new RangeError("length must be an integer between 1 and 1024");
  }
  const bytes = new Uint8Array(length);
  getCrypto().getRandomValues(bytes);
  return bytes;
}

/** Random lowercase hex ID. Default 16 bytes = 32 hex characters. */
export function randomId(byteLength = 16) {
  return Array.from(randomBytes(byteLength), (b) => b.toString(16).padStart(2, "0")).join("");
}
