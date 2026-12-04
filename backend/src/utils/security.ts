import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import { settings } from "../config.js";

function toBase64UrlPadded(buf: Buffer): string {
  const raw = buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
  const mod = raw.length % 4;
  return mod === 0 ? raw : raw + "=".repeat(4 - mod);
}

function decodeBase64Url(str: string): Buffer {
  let b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4 !== 0) b64 += "=";
  return Buffer.from(b64, "base64");
}

function getFernetKeys(): { signingKey: Buffer; encryptionKey: Buffer } {
  const keyBuf = decodeBase64Url(settings.ENCRYPTION_KEY.trim());
  if (keyBuf.length !== 32) {
    throw new Error("Fernet key must be 32 url-safe base64-encoded bytes");
  }
  return {
    signingKey: keyBuf.subarray(0, 16),
    encryptionKey: keyBuf.subarray(16, 32),
  };
}

export function verifyPassword(plainPassword: string, hashedPassword: string): boolean {
  try {
    return bcrypt.compareSync(plainPassword, hashedPassword);
  } catch {
    return false;
  }
}

export function getPasswordHash(password: string): string {
  return bcrypt.hashSync(password, 12);
}

export function encryptSecret(value: string): string {
  const { signingKey, encryptionKey } = getFernetKeys();
  const version = Buffer.from([0x80]);
  const tsBuf = Buffer.alloc(8);
  tsBuf.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000)));
  const iv = crypto.randomBytes(16);

  const cipher = crypto.createCipheriv("aes-128-cbc", encryptionKey, iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);

  const basicParts = Buffer.concat([version, tsBuf, iv, ciphertext]);
  const hmac = crypto.createHmac("sha256", signingKey).update(basicParts).digest();

  return toBase64UrlPadded(Buffer.concat([basicParts, hmac]));
}

export function decryptSecret(value: string): string {
  if (!value) return value;
  try {
    const { signingKey, encryptionKey } = getFernetKeys();
    const raw = decodeBase64Url(value.trim());
    if (raw.length < 73 || raw[0] !== 0x80) {
      return value;
    }
    const basicParts = raw.subarray(0, raw.length - 32);
    const providedHmac = raw.subarray(raw.length - 32);
    const expectedHmac = crypto.createHmac("sha256", signingKey).update(basicParts).digest();

    if (!crypto.timingSafeEqual(providedHmac, expectedHmac)) {
      return value;
    }

    const iv = basicParts.subarray(9, 25);
    const ciphertext = basicParts.subarray(25);
    const decipher = crypto.createDecipheriv("aes-128-cbc", encryptionKey, iv);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString("utf8");
  } catch {
    return value;
  }
}

export interface TokenPayload extends JwtPayload {
  sub?: string;
  type?: "access" | "refresh" | string;
}

export function createAccessToken(
  data: Record<string, unknown>,
  expiresInMinutes?: number
): string {
  const minutes = expiresInMinutes ?? settings.ACCESS_TOKEN_EXPIRE_MINUTES;
  const payload = { ...data, type: "access" };
  const options: SignOptions = {
    algorithm: (settings.ALGORITHM || "HS256") as jwt.Algorithm,
    expiresIn: minutes * 60,
  };
  return jwt.sign(payload, settings.SECRET_KEY, options);
}

export function createRefreshToken(data: Record<string, unknown>): string {
  const payload = { ...data, type: "refresh" };
  const options: SignOptions = {
    algorithm: (settings.ALGORITHM || "HS256") as jwt.Algorithm,
    expiresIn: settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
  };
  return jwt.sign(payload, settings.SECRET_KEY, options);
}

export function decodeToken(token: string): TokenPayload | null {
  try {
    const alg = (settings.ALGORITHM || "HS256") as jwt.Algorithm;
    const decoded = jwt.verify(token, settings.SECRET_KEY, {
      algorithms: [alg],
    });
    if (typeof decoded === "string") return null;
    return decoded as TokenPayload;
  } catch {
    return null;
  }
}
