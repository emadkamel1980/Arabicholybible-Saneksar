// Passwords, the second sign-in step (TOTP), sessions' secrets and sealed values. Only Node's own crypto is used.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const COST = { N: 2 ** 16, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };

export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const sha256 = text => createHash("sha256").update(text).digest("base64url");

export function same(a, b) {
  const x = createHash("sha256").update(String(a)).digest();
  const y = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(x, y);
}

const keyFor = (secret, use) => Buffer.from(hkdfSync("sha256", secret, "testers-invite", use, 32));
export const keyed = (secret, use, text) => createHmac("sha256", keyFor(secret, use)).update(text).digest("base64url");

/* ---------- Password: scrypt over a keyed copy, so a stolen database alone is not enough to try passwords ---------- */

export async function hashPassword(secret, password, salt = randomBytes(16)) {
  const key = await scryptAsync(keyed(secret, "password", password.normalize("NFKC")), salt, 32, COST);
  return `${salt.toString("base64url")}.${key.toString("base64url")}`;
}

export async function checkPassword(secret, password, stored) {
  const again = await hashPassword(secret, password, Buffer.from(stored.split(".")[0], "base64url"));
  return same(again, stored);
}

/** What is wrong with a new password, or null. */
export function weakPassword(password, username) {
  if (typeof password !== "string" || password.length < 12) return "short";
  if (password.length > 200) return "long";
  if (username && password.toLowerCase().includes(username.toLowerCase())) return "has_username";
  if (new Set(password).size < 6 || /^(?:\d+|[a-z]+)$/i.test(password)) return "simple";
  return null;
}

/* ---------- Sealed values (AES-256-GCM) ---------- */

export function seal(secret, use, value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(secret, use), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function unseal(secret, use, sealed) {
  try {
    const raw = Buffer.from(sealed, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", keyFor(secret, use), raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"));
  } catch {
    return null;
  }
}

/* ---------- Authenticator codes (RFC 6238: SHA-1, 6 digits, 30 seconds) ---------- */

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32(bytes) {
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    for (bits += 8; bits >= 5; bits -= 5) out += BASE32[(value >>> (bits - 5)) & 31];
    value &= 255;
  }
  return bits ? out + BASE32[(value << (5 - bits)) & 31] : out;
}

function fromBase32(text) {
  let bits = 0, value = 0;
  const out = [];
  for (const char of text) {
    value = ((value << 5) | BASE32.indexOf(char)) & 0xfff;
    if ((bits += 5) >= 8) out.push((value >>> (bits -= 8)) & 255);
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32(randomBytes(20));

export function totp(secret32, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", fromBase32(secret32)).update(counter).digest();
  const at = mac[19] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** The time step a code belongs to (one step of clock difference allowed), or 0. A step already used is refused. */
export function checkTotp(secret32, code, lastStep = 0, now = Date.now()) {
  const current = Math.floor(now / 30_000);
  let found = 0;
  for (const step of [current - 1, current, current + 1])
    if (same(totp(secret32, step), code) && step > lastStep) found = step;
  return found;
}

export function recoveryCodes(count = 8) {
  return Array.from({ length: count }, () => base32(randomBytes(10)).match(/.{4}/g).join("-"));
}
export const cleanRecovery = code => code.toUpperCase().replace(/[^A-Z2-7]/g, "");

/** Reads what the user typed as a code, Arabic digits included. */
export const latinDigits = text => String(text ?? "").replace(/[٠-٩۰-۹]/g, d => "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹".indexOf(d) % 10);
