import { describe, expect, it } from "vitest";
import { maskPii, restorePii, containsRawPii } from "@/lib/security/pii";
import {
  buildIdempotencyKey,
  decryptSecret,
  encryptSecret,
  hashPassword,
  verifyPassword,
} from "@/lib/security/crypto";

describe("PII Masking & Security", () => {
  it("masks name, phone, email, AWB, address, and pincode before LLM calls and restores accurately", () => {
    const raw =
      "Hi I am Kavya Sharma, phone +91 9876543210, email kavya@example.com, AWB DLVSAMPLE100000. Correct address: Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 560038";
    const masked = maskPii(raw, {
      customerName: "Kavya Sharma",
      customerPhone: "9876543210",
      awb: "DLVSAMPLE100000",
    });

    expect(masked.maskedText).not.toContain("Kavya Sharma");
    expect(masked.maskedText).not.toContain("9876543210");
    expect(masked.maskedText).not.toContain("kavya@example.com");
    expect(masked.maskedText).not.toContain("DLVSAMPLE100000");
    expect(masked.maskedText).not.toContain("Flat 302");
    expect(masked.maskedText).not.toContain("560038");
    expect(containsRawPii(masked.maskedText)).toBe(false);

    const restored = restorePii(masked.maskedText, masked.placeholders);
    expect(restored).toBe(raw);
  });

  it("encrypts and decrypts tenant TMS API keys safely using AES-256-GCM", () => {
    const key = "dlv_live_super_secret_key_12345";
    const ct = encryptSecret(key);
    expect(ct).not.toContain(key);
    expect(decryptSecret(ct)).toBe(key);
  });

  it("hashes and verifies passwords with scrypt timing-safe check", () => {
    const hash = hashPassword("RescueFlowDemo!2026");
    expect(verifyPassword("RescueFlowDemo!2026", hash)).toBe(true);
    expect(verifyPassword("WrongPassword", hash)).toBe(false);
  });

  it("generates deterministic stable idempotency keys per logical action", () => {
    const k1 = buildIdempotencyKey("t1", "DLV100", "reattempt", "2026-12-28:morning");
    const k2 = buildIdempotencyKey("t1", "DLV100", "reattempt", "2026-12-28:morning");
    const k3 = buildIdempotencyKey("t2", "DLV100", "reattempt", "2026-12-28:morning");
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });
});
