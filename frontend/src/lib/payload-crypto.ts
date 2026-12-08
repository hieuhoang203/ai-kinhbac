/**
 * Application-layer AES-256-GCM payload encryption/decryption (Browser & Node.js).
 * Hides request/response JSON payloads from casual DevTools (F12) inspection.
 * Note: Real security boundaries (supplier URLs, API keys, cost prices, payment verification)
 * always remain strictly server-side.
 */

const DEFAULT_TRANSPORT_SEED = "aishop-kb-2026-v1-secure-transport-key";

function getTransportSeed(): string {
  return (
    process.env.NEXT_PUBLIC_PAYLOAD_KEY ||
    process.env.PAYLOAD_CRYPTO_KEY ||
    DEFAULT_TRANSPORT_SEED
  );
}

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

let cachedCryptoKey: Promise<CryptoKey> | null = null;

async function getAesKey(): Promise<CryptoKey> {
  if (!cachedCryptoKey) {
    cachedCryptoKey = (async () => {
      const enc = new TextEncoder();
      const rawHash = await globalThis.crypto.subtle.digest(
        "SHA-256",
        enc.encode(getTransportSeed())
      );
      return globalThis.crypto.subtle.importKey(
        "raw",
        rawHash,
        { name: "AES-GCM" },
        false,
        ["encrypt", "decrypt"]
      );
    })();
  }
  return cachedCryptoKey;
}

/**
 * Encrypts any JSON-serializable payload into a compact base64 string (12-byte IV + ciphertext).
 */
export async function encryptPayload(data: unknown): Promise<string> {
  const key = await getAesKey();
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded
  );
  const cipherBytes = new Uint8Array(cipherBuf);
  const combined = new Uint8Array(iv.length + cipherBytes.length);
  combined.set(iv, 0);
  combined.set(cipherBytes, iv.length);
  return toBase64(combined);
}

/**
 * Decrypts a base64 payload string produced by encryptPayload() back into its original object.
 */
export async function decryptPayload<T = unknown>(token: string): Promise<T> {
  const key = await getAesKey();
  const combined = fromBase64(token);
  if (combined.length < 13) {
    throw new Error("Invalid encrypted payload");
  }
  const iv = new Uint8Array(combined.subarray(0, 12));
  const ciphertext = new Uint8Array(combined.subarray(12));
  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    ciphertext
  );
  const text = new TextDecoder().decode(plainBuf);
  return JSON.parse(text) as T;
}

/**
 * Helper for server API routes: reads either encrypted `{ d: "..." }` or plain JSON body.
 */
export async function parseEncryptedOrPlainJson<T = Record<string, unknown>>(
  req: Request
): Promise<T | null> {
  const body = (await req.json().catch(() => null)) as
    | ({ d?: string } & Record<string, unknown>)
    | null;
  if (!body || typeof body !== "object") return null;
  if (typeof body.d === "string" && body.d.length > 0) {
    try {
      return await decryptPayload<T>(body.d);
    } catch {
      return null;
    }
  }
  return body as T;
}

/**
 * Helper for client: decodes an API response that may be `{ d: "..." }` or plain JSON.
 */
export async function decodeApiResponse<T = unknown>(res: Response): Promise<T> {
  const json = (await res.json()) as { d?: string } & Record<string, unknown>;
  if (json && typeof json === "object" && typeof json.d === "string") {
    return decryptPayload<T>(json.d);
  }
  return json as T;
}
