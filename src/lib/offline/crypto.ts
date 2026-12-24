/**
 * Client-side Web Crypto AES-256-GCM encryption helper for sensitive offline
 * IndexedDB records (outbox payloads, QR tokens, payment references, conflict snapshots).
 *
 * Key management:
 * - Generates a non-extractable `CryptoKey` (`extractable = false`) stored in a
 *   dedicated IndexedDB database (`gym-offline-keystore`).
 * - JavaScript code cannot export the raw key bytes.
 * - On full logout / account switch, `destroyOfflineCryptoKey()` deletes the key
 *   so any residual ciphertext becomes permanently unreadable.
 */

const KEYSTORE_DB_NAME = "gym-offline-keystore";
const KEYSTORE_STORE_NAME = "keys";
const DEVICE_KEY_ID = "offline-aes-gcm-v1";
const CIPHER_PREFIX = "enc:v1:";

export interface EncryptedEnvelope {
  __enc: 1;
  alg: "AES-GCM";
  iv: string;
  ct: string;
}

let cachedKeyPromise: Promise<CryptoKey | null> | null = null;

function isWebCryptoAvailable(): boolean {
  return (
    typeof globalThis !== "undefined" &&
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.subtle !== "undefined" &&
    typeof indexedDB !== "undefined"
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function openKeystoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEYSTORE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEYSTORE_STORE_NAME)) {
        db.createObjectStore(KEYSTORE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open offline keystore."));
  });
}

async function getOrCreateDeviceKey(): Promise<CryptoKey | null> {
  if (!isWebCryptoAvailable()) return null;
  if (cachedKeyPromise) return cachedKeyPromise;

  cachedKeyPromise = (async () => {
    const db = await openKeystoreDb();
    try {
      const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
        const tx = db.transaction(KEYSTORE_STORE_NAME, "readonly");
        const req = tx.objectStore(KEYSTORE_STORE_NAME).get(DEVICE_KEY_ID);
        req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
        req.onerror = () => reject(req.error);
      });
      if (existing) return existing;

      const key = await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        false, // non-extractable
        ["encrypt", "decrypt"],
      );
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(KEYSTORE_STORE_NAME, "readwrite");
        tx.objectStore(KEYSTORE_STORE_NAME).put(key, DEVICE_KEY_ID);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return key;
    } finally {
      db.close();
    }
  })().catch(() => {
    cachedKeyPromise = null;
    return null;
  });

  return cachedKeyPromise;
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    (value as Partial<EncryptedEnvelope>).__enc === 1 &&
    (value as Partial<EncryptedEnvelope>).alg === "AES-GCM" &&
    typeof (value as Partial<EncryptedEnvelope>).iv === "string" &&
    typeof (value as Partial<EncryptedEnvelope>).ct === "string"
  );
}

/** Encrypt a UTF-8 string into an opaque `enc:v1:<iv>.<ct>` token for IndexedDB storage. */
export async function encryptOfflineString(plaintext: string): Promise<string> {
  if (!plaintext || plaintext.startsWith(CIPHER_PREFIX)) return plaintext;
  const key = await getOrCreateDeviceKey();
  if (!key) return plaintext;

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return `${CIPHER_PREFIX}${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipher))}`;
}

/** Decrypt an `enc:v1:<iv>.<ct>` token produced by `encryptOfflineString`. */
export async function decryptOfflineString(value: string): Promise<string | null> {
  if (!value || !value.startsWith(CIPHER_PREFIX)) return value;
  const key = await getOrCreateDeviceKey();
  if (!key) return null;

  const body = value.slice(CIPHER_PREFIX.length);
  const sep = body.indexOf(".");
  if (sep <= 0) return null;
  try {
    const iv = base64ToBytes(body.slice(0, sep));
    const ct = base64ToBytes(body.slice(sep + 1));
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      ct as BufferSource,
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/** Encrypt any JSON-serializable object into an `EncryptedEnvelope`. */
export async function encryptOfflineJson<T>(data: T): Promise<EncryptedEnvelope | T> {
  const key = await getOrCreateDeviceKey();
  if (!key) return data;

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return {
    __enc: 1,
    alg: "AES-GCM",
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipher)),
  };
}

/** Decrypt an `EncryptedEnvelope` back into its typed object (returns null if key destroyed). */
export async function decryptOfflineJson<T>(value: EncryptedEnvelope | T): Promise<T | null> {
  if (!isEncryptedEnvelope(value)) return value;
  const key = await getOrCreateDeviceKey();
  if (!key) return null;

  try {
    const iv = base64ToBytes(value.iv);
    const ct = base64ToBytes(value.ct);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      ct as BufferSource,
    );
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } catch {
    return null;
  }
}

/**
 * Permanently delete the device's offline AES-GCM key on full logout / account switch.
 */
export async function destroyOfflineCryptoKey(): Promise<void> {
  cachedKeyPromise = null;
  if (typeof indexedDB === "undefined") return;
  try {
    const db = await openKeystoreDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(KEYSTORE_STORE_NAME, "readwrite");
      tx.objectStore(KEYSTORE_STORE_NAME).delete(DEVICE_KEY_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Best-effort cleanup
  }
}
