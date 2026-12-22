import { describe, expect, it } from "vitest";
import {
  canTransitionSubscriptionStatus,
  resolvePostPaymentStatus,
} from "./lifecycle";

describe("subscription lifecycle state machine", () => {
  it("blocks activation/scheduling without completed full payment", () => {
    expect(canTransitionSubscriptionStatus("pending_payment", "active", "pending").allowed).toBe(false);
    expect(canTransitionSubscriptionStatus("pending_payment", "scheduled", "failed").allowed).toBe(false);
    expect(canTransitionSubscriptionStatus("pending_payment", "active", "completed").allowed).toBe(true);
    expect(canTransitionSubscriptionStatus("pending_payment", "scheduled", "completed").allowed).toBe(true);
  });

  it("enforces terminal states expired and cancelled", () => {
    expect(canTransitionSubscriptionStatus("expired", "active", "completed").allowed).toBe(false);
    expect(canTransitionSubscriptionStatus("expired", "frozen", "completed").allowed).toBe(false);
    expect(canTransitionSubscriptionStatus("cancelled", "active", "completed").allowed).toBe(false);
  });

  it("permits valid operational transitions", () => {
    expect(canTransitionSubscriptionStatus("active", "frozen", "completed").allowed).toBe(true);
    expect(canTransitionSubscriptionStatus("frozen", "active", "completed").allowed).toBe(true);
    expect(canTransitionSubscriptionStatus("active", "expired", "completed").allowed).toBe(true);
    expect(canTransitionSubscriptionStatus("scheduled", "active", "completed").allowed).toBe(true);
    expect(canTransitionSubscriptionStatus("pending_payment", "cancelled", "pending").allowed).toBe(true);
    expect(canTransitionSubscriptionStatus("suspended", "active", "completed").allowed).toBe(true);
  });

  it("resolves active vs scheduled from branch-local today", () => {
    expect(resolvePostPaymentStatus("2026-12-22", "2026-12-22")).toBe("active");
    expect(resolvePostPaymentStatus("2026-12-20", "2026-12-22")).toBe("active");
    expect(resolvePostPaymentStatus("2026-12-23", "2026-12-22")).toBe("scheduled");
  });
});
