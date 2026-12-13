import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { AppError, serviceUnavailable } from "@/lib/errors";
import type { PaymentCredentials } from "@/lib/payments/types";

function encryptionKey() {
  const encoded = process.env.PAYMENT_ENCRYPTION_KEY;
  if (!encoded) {
    throw serviceUnavailable(
      "Payment credential storage requires PAYMENT_ENCRYPTION_KEY.",
    );
  }

  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) {
    throw new AppError(
      "PAYMENT_ENCRYPTION_KEY must be a base64-encoded 32-byte key.",
      500,
      "INVALID_PAYMENT_ENCRYPTION_KEY",
    );
  }
  return key;
}

export function encryptPaymentCredentials(credentials: PaymentCredentials) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(credentials), "utf8"),
    cipher.final(),
  ]);
  return [
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    ciphertext.toString("base64"),
  ].join(".");
}

export function decryptPaymentCredentials(encrypted: string): PaymentCredentials {
  const [iv, authTag, ciphertext, ...extra] = encrypted.split(".");
  if (!iv || !authTag || !ciphertext || extra.length > 0) {
    throw new AppError("Stored payment credentials are invalid.", 500, "INVALID_CIPHERTEXT");
  }

  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      encryptionKey(),
      Buffer.from(iv, "base64"),
    );
    decipher.setAuthTag(Buffer.from(authTag, "base64"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
    const parsed: unknown = JSON.parse(plaintext);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      Object.values(parsed).some((value) => typeof value !== "string")
    ) {
      throw new Error("Unexpected credential payload.");
    }
    return parsed as PaymentCredentials;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("Payment credentials could not be decrypted.", 500, "CREDENTIAL_DECRYPTION_FAILED");
  }
}
