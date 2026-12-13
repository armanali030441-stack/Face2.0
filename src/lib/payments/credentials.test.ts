import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptPaymentCredentials, encryptPaymentCredentials } from "./credentials";

vi.mock("server-only", () => ({}));

const originalKey = process.env.PAYMENT_ENCRYPTION_KEY;

afterEach(() => {
  if (originalKey === undefined) {
    delete process.env.PAYMENT_ENCRYPTION_KEY;
  } else {
    process.env.PAYMENT_ENCRYPTION_KEY = originalKey;
  }
});

describe("payment credential encryption", () => {
  it("round-trips credentials without storing plaintext", () => {
    process.env.PAYMENT_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const credentials = { apiKey: "test-secret", accountId: "test-account" };

    const encrypted = encryptPaymentCredentials(credentials);

    expect(encrypted).not.toContain(credentials.apiKey);
    expect(decryptPaymentCredentials(encrypted)).toEqual(credentials);
  });

  it("rejects ciphertext whose authentication tag has been changed", () => {
    process.env.PAYMENT_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
    const encrypted = encryptPaymentCredentials({ apiKey: "test-secret" });
    const [iv, , ciphertext] = encrypted.split(".");
    const tampered = `${iv}.${Buffer.alloc(16, 1).toString("base64")}.${ciphertext}`;

    expect(() => decryptPaymentCredentials(tampered)).toThrow(
      "Payment credentials could not be decrypted.",
    );
  });

  it("rejects malformed ciphertext", () => {
    expect(() => decryptPaymentCredentials("not-valid-ciphertext")).toThrow(
      "Stored payment credentials are invalid.",
    );
  });

  it("requires a configured 32-byte encryption key", () => {
    delete process.env.PAYMENT_ENCRYPTION_KEY;
    expect(() => encryptPaymentCredentials({ apiKey: "test-secret" })).toThrow(
      "Payment credential storage requires PAYMENT_ENCRYPTION_KEY.",
    );

    process.env.PAYMENT_ENCRYPTION_KEY = Buffer.alloc(16).toString("base64");
    expect(() => encryptPaymentCredentials({ apiKey: "test-secret" })).toThrow(
      "PAYMENT_ENCRYPTION_KEY must be a base64-encoded 32-byte key.",
    );
  });
});
