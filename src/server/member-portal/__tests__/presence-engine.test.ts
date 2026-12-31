import { describe, expect, it } from "vitest";
import {
  computeDistanceMeters,
  evaluatePresence,
  isIpInCidrs,
} from "../presence-engine";

const BRANCH_LAT = 30.04442;
const BRANCH_LNG = 31.235712;

describe("presence-engine", () => {
  it("computes accurate Haversine distance (0m for identical coords)", () => {
    expect(computeDistanceMeters(BRANCH_LAT, BRANCH_LNG, BRANCH_LAT, BRANCH_LNG)).toBe(0);
    // ~111m per 0.001 degree latitude
    const d = computeDistanceMeters(BRANCH_LAT, BRANCH_LNG, BRANCH_LAT + 0.001, BRANCH_LNG);
    expect(d).toBeGreaterThan(100);
    expect(d).toBeLessThan(125);
  });

  it("matches IPv4 addresses against exact IPs and CIDR blocks", () => {
    expect(isIpInCidrs("203.0.113.10", ["203.0.113.10"])).toBe(true);
    expect(isIpInCidrs("198.51.100.42", ["198.51.100.0/24"])).toBe(true);
    expect(isIpInCidrs("::ffff:198.51.100.5", ["198.51.100.0/24"])).toBe(true);
    expect(isIpInCidrs("192.0.2.1", ["198.51.100.0/24"])).toBe(false);
    expect(isIpInCidrs("invalid", ["198.51.100.0/24"])).toBe(false);
  });

  it("verifies immediately in frictionless mode without GPS", () => {
    const res = evaluatePresence({
      mode: "frictionless",
      branchLat: BRANCH_LAT,
      branchLng: BRANCH_LNG,
      geofenceRadiusMeters: 150,
      maxGpsAccuracyMeters: 100,
      gps: null,
    });
    expect(res.verificationResult).toBe("verified");
    expect(res.verificationMethod).toBe("qr_challenge");
  });

  it("verifies inside geofence with good GPS accuracy", () => {
    const res = evaluatePresence({
      mode: "balanced",
      branchLat: BRANCH_LAT,
      branchLng: BRANCH_LNG,
      geofenceRadiusMeters: 150,
      maxGpsAccuracyMeters: 100,
      gps: { latitude: BRANCH_LAT + 0.0005, longitude: BRANCH_LNG, accuracyMeters: 18 },
    });
    expect(res.verificationResult).toBe("verified");
    expect(res.verificationMethod).toBe("qr_gps");
    expect(res.withinGeofence).toBe(true);
    expect(res.distanceMeters).toBeLessThan(150);
  });

  it("uses branch public IP CIDR fast-path when matched", () => {
    const res = evaluatePresence({
      mode: "strict",
      branchLat: BRANCH_LAT,
      branchLng: BRANCH_LNG,
      geofenceRadiusMeters: 100,
      maxGpsAccuracyMeters: 50,
      gps: null,
      clientIp: "203.0.113.55",
      allowedPublicCidrs: ["203.0.113.0/24"],
    });
    expect(res.verificationResult).toBe("verified");
    expect(res.verificationMethod).toBe("wifi_ip_allowlist");
    expect(res.riskFlags).toContain("ip_allowlist_matched");
  });

  it("queues pending_review in balanced mode when GPS is denied", () => {
    const res = evaluatePresence({
      mode: "balanced",
      branchLat: BRANCH_LAT,
      branchLng: BRANCH_LNG,
      geofenceRadiusMeters: 150,
      maxGpsAccuracyMeters: 100,
      gps: { errorCode: "permission_denied" },
    });
    expect(res.verificationResult).toBe("pending_review");
    expect(res.reasonCode).toBe("GPS_PERMISSION_DENIED");
    expect(res.riskFlags).toContain("gps_denied");
  });

  it("hard-rejects in strict mode when GPS is outside geofence", () => {
    const res = evaluatePresence({
      mode: "strict",
      branchLat: BRANCH_LAT,
      branchLng: BRANCH_LNG,
      geofenceRadiusMeters: 100,
      maxGpsAccuracyMeters: 100,
      gps: { latitude: BRANCH_LAT + 0.01, longitude: BRANCH_LNG, accuracyMeters: 15 },
    });
    expect(res.verificationResult).toBe("rejected");
    expect(res.withinGeofence).toBe(false);
    expect(res.reasonCode).toBe("OUTSIDE_GEOFENCE");
    expect(res.riskFlags).toContain("outside_geofence");
  });

  it("flags low GPS accuracy as pending_review in balanced mode", () => {
    const res = evaluatePresence({
      mode: "balanced",
      branchLat: BRANCH_LAT,
      branchLng: BRANCH_LNG,
      geofenceRadiusMeters: 150,
      maxGpsAccuracyMeters: 100,
      gps: { latitude: BRANCH_LAT, longitude: BRANCH_LNG, accuracyMeters: 250 },
    });
    expect(res.verificationResult).toBe("pending_review");
    expect(res.reasonCode).toBe("GPS_ACCURACY_TOO_LOW");
    expect(res.riskFlags).toContain("low_accuracy");
  });

  it("uses soft_fallback in balanced mode when branch coords are not configured", () => {
    const res = evaluatePresence({
      mode: "balanced",
      branchLat: null,
      branchLng: null,
      geofenceRadiusMeters: 150,
      maxGpsAccuracyMeters: 100,
      gps: null,
    });
    expect(res.verificationResult).toBe("soft_fallback");
    expect(res.riskFlags).toContain("branch_coords_missing");
  });

  it("records rapid_branch_hop and repeated_failures risk flags", () => {
    const res = evaluatePresence({
      mode: "balanced",
      branchLat: BRANCH_LAT,
      branchLng: BRANCH_LNG,
      geofenceRadiusMeters: 150,
      maxGpsAccuracyMeters: 100,
      gps: { latitude: BRANCH_LAT, longitude: BRANCH_LNG, accuracyMeters: 10 },
      recentDifferentBranchCheckin: true,
      recentFailedAttempts: 4,
    });
    expect(res.riskFlags).toContain("rapid_branch_hop");
    expect(res.riskFlags).toContain("repeated_failures");
  });
});
