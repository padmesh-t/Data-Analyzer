import { describe, expect, it, beforeAll } from "vitest";
import jwt from "jsonwebtoken";
import { applyTestEnv } from "./helpers/testApp.js";
import {
  createAccessToken,
  createRefreshToken,
  decodeToken,
  decryptSecret,
  encryptSecret,
  getPasswordHash,
  verifyPassword,
} from "../src/utils/security.js";

describe("Security utilities", () => {
  beforeAll(() => {
    applyTestEnv();
  });

  it("hashes and verifies passwords with bcrypt", () => {
    const hash = getPasswordHash("S3curePass!99");
    expect(hash.startsWith("$2")).toBe(true);
    expect(verifyPassword("S3curePass!99", hash)).toBe(true);
    expect(verifyPassword("wrong-pass", hash)).toBe(false);
  });

  it("creates and decodes access & refresh JWTs", () => {
    const access = createAccessToken({ sub: "42" });
    const decodedAccess = decodeToken(access);
    expect(decodedAccess?.sub).toBe("42");
    expect(decodedAccess?.type).toBe("access");

    const refresh = createRefreshToken({ sub: "42" });
    const decodedRefresh = decodeToken(refresh);
    expect(decodedRefresh?.sub).toBe("42");
    expect(decodedRefresh?.type).toBe("refresh");
  });

  it("rejects tampered and alg:none JWT tokens", () => {
    const forged = jwt.sign({ sub: "1", type: "access" }, "wrong-secret");
    expect(decodeToken(forged)).toBeNull();

    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const body = Buffer.from(JSON.stringify({ sub: "1", type: "access" })).toString("base64url");
    expect(decodeToken(`${header}.${body}.`)).toBeNull();
  });

  it("encrypts and decrypts Fernet-compatible secrets and falls back for legacy plaintext", () => {
    const secret = "db_password_with_symbols!@#";
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toBe(secret);
    expect(encrypted.startsWith("gAAAAA")).toBe(true);
    expect(decryptSecret(encrypted)).toBe(secret);
    expect(decryptSecret("legacy-plaintext")).toBe("legacy-plaintext");
    expect(decryptSecret("")).toBe("");
  });
});
