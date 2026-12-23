// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  generateDeviceApiKey,
  hashDeviceApiKey,
  verifyDeviceKeyHash,
} from "@/server/attendance/device-service";

describe("scanner device API key security", () => {
  it("generates prefixed keys verified with constant-time hash comparison", () => {
    const { rawKey, keyHash } = generateDeviceApiKey();
    expect(rawKey.startsWith("gmdv_")).toBe(true);
    expect(keyHash).toHaveLength(64);
    expect(hashDeviceApiKey(rawKey)).toBe(keyHash);
    expect(verifyDeviceKeyHash(rawKey, keyHash)).toBe(true);
    expect(verifyDeviceKeyHash(`${rawKey}x`, keyHash)).toBe(false);
    expect(verifyDeviceKeyHash("bad-key", keyHash)).toBe(false);
    expect(verifyDeviceKeyHash(rawKey, null)).toBe(false);
  });
});
