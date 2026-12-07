(function (global) {
  "use strict";

  const INDEX_PREFIX = "gradebook-index-v1\u0000";
  const AAD = new TextEncoder().encode("gradebook-payload-v1");
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const DEFAULT_ITERATIONS = 210000;

  function normalizeCode(value) {
    return String(value == null ? "" : value)
      .normalize("NFKC")
      .replace(/[\s\u3000]+/g, "")
      .replace(/^['\u2018\u2019]+/, "");
  }

  function normalizeName(value) {
    return String(value == null ? "" : value)
      .normalize("NFKC")
      .replace(/[\s\u3000]+/g, "");
  }

  function bytesToBase64Url(bytes) {
    let binary = "";
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < view.length; i += 1) {
      binary += String.fromCharCode(view[i]);
    }
    return btoa(binary)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  }

  function base64UrlToBytes(value) {
    if (typeof value !== "string" || !value) {
      throw new Error("INVALID_DATA");
    }
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function getData() {
    const data = global.GRADEBOOK_DATA;
    if (!data || data.version !== 1 || !Array.isArray(data.entries)) {
      throw new Error("DATA_UNAVAILABLE");
    }
    return data;
  }

  function getIterations() {
    const value = Number(getData().kdfIterations);
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_ITERATIONS;
  }

  async function sha256Base64Url(text) {
    const digest = await global.crypto.subtle.digest(
      "SHA-256",
      encoder.encode(text),
    );
    return bytesToBase64Url(digest);
  }

  async function deriveKey(code, name, salt, iterations) {
    const material = await global.crypto.subtle.importKey(
      "raw",
      encoder.encode(code + "\u0000" + name),
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    return global.crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt,
        iterations,
        hash: "SHA-256",
      },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"],
    );
  }

  async function findEntry(rawCode, rawName) {
    const code = normalizeCode(rawCode);
    const name = normalizeName(rawName);
    if (!code || !name) {
      return null;
    }
    const data = getData();
    const hash = await sha256Base64Url(
      INDEX_PREFIX + code + "\u0000" + name,
    );
    const entry = data.entries.find((item) => item && item.h === hash);
    if (!entry) {
      return null;
    }
    return { entry, code, name, iterations: getIterations() };
  }

  async function decryptEntry(found) {
    if (!found || !found.entry) {
      throw new Error("NOT_FOUND");
    }
    const { entry, code, name, iterations } = found;
    const salt = base64UrlToBytes(entry.s);
    const iv = base64UrlToBytes(entry.i);
    const ciphertext = base64UrlToBytes(entry.c);
    const key = await deriveKey(code, name, salt, iterations);
    const plaintext = await global.crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: AAD,
        tagLength: 128,
      },
      key,
      ciphertext,
    );
    const record = JSON.parse(decoder.decode(plaintext));
    if (
      !record ||
      record.v !== 1 ||
      normalizeCode(record.code) !== code ||
      normalizeName(record.name) !== name
    ) {
      throw new Error("INVALID_RECORD");
    }
    return record;
  }

  global.GradebookCrypto = Object.freeze({
    supported: Boolean(
      global.crypto &&
        global.crypto.subtle &&
        typeof global.TextEncoder === "function" &&
        typeof global.TextDecoder === "function",
    ),
    normalizeCode,
    normalizeName,
    findEntry,
    decryptEntry,
  });
})(window);
