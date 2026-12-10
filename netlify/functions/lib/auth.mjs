import crypto from "node:crypto";

const SESSION_DAYS = 30;
const secret = () => process.env.SESSION_SECRET || "change-me-" + (process.env.ADMIN_PASSWORD || "");

const b64 = (buf) => Buffer.from(buf).toString("base64url");
const mac = (s) => crypto.createHmac("sha256", secret()).update(s).digest("base64url");

export function makeToken(payload) {
  const body = b64(JSON.stringify({ ...payload, exp: Date.now() + SESSION_DAYS * 864e5 }));
  return body + "." + mac(body);
}

export function readToken(token) {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const good = mac(body);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    return p.exp > Date.now() ? p : null;
  } catch { return null; }
}

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  return salt + ":" + crypto.scryptSync(pw, salt, 32).toString("hex");
}

export function checkPassword(pw, stored) {
  if (!stored || !pw) return false;
  const [salt, h] = stored.split(":");
  const test = crypto.scryptSync(pw, salt, 32);
  const want = Buffer.from(h, "hex");
  return test.length === want.length && crypto.timingSafeEqual(test, want);
}

export function checkAdmin(pw) {
  const real = process.env.ADMIN_PASSWORD;
  if (!real || !pw) return false;
  const a = crypto.createHash("sha256").update(pw).digest();
  const b = crypto.createHash("sha256").update(real).digest();
  return crypto.timingSafeEqual(a, b);
}
