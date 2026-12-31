/**
 * Pure Smart Presence Verification Engine for Device-Free Branch QR Check-in.
 * Zero DB/UI dependencies so rules are deterministically unit-testable.
 *
 * Security invariants:
 * - GPS is NEVER treated as absolute proof of physical presence.
 * - Never returns or persists raw member GPS coordinates in audit output.
 * - Evaluates configurable presets: frictionless | balanced | strict.
 */
import type { SelfCheckinVerificationMode } from "@/server/attendance/policy-service";
import type { CanonicalDenialCode } from "@/features/attendance/denial-reasons";

export type PresenceVerificationMethod =
  | "qr_challenge"
  | "qr_gps"
  | "qr_soft_fallback"
  | "reception_approved"
  | "wifi_ip_allowlist";

export type PresenceVerificationResult =
  | "verified"
  | "soft_fallback"
  | "pending_review"
  | "rejected";

export type PresenceRiskFlag =
  | "gps_denied"
  | "gps_unavailable"
  | "low_accuracy"
  | "outside_geofence"
  | "branch_coords_missing"
  | "rapid_branch_hop"
  | "repeated_failures"
  | "ip_allowlist_matched";

export interface GpsReadingInput {
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  errorCode?: "permission_denied" | "unavailable" | "timeout" | null;
}

export interface PresenceEvaluationInput {
  mode: SelfCheckinVerificationMode;
  branchLat: number | null;
  branchLng: number | null;
  geofenceRadiusMeters: number;
  maxGpsAccuracyMeters: number;
  gps: GpsReadingInput | null;
  clientIp?: string | null;
  allowedPublicCidrs?: string[];
  recentDifferentBranchCheckin?: boolean;
  recentFailedAttempts?: number;
}

export interface PresenceEvaluationOutput {
  verificationMethod: PresenceVerificationMethod;
  verificationResult: PresenceVerificationResult;
  withinGeofence: boolean | null;
  distanceMeters: number | null;
  accuracyMeters: number | null;
  riskFlags: PresenceRiskFlag[];
  reasonCode: CanonicalDenialCode | null;
}

const EARTH_RADIUS_METERS = 6_371_000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Haversine great-circle distance in meters, rounded to 2 decimal places. */
export function computeDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c * 100) / 100;
}

function parseIpv4(ip: string): number | null {
  const clean = ip.trim().replace(/^::ffff:/i, "");
  const parts = clean.split(".");
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number.parseInt(part, 10);
    if (n < 0 || n > 255) return null;
    result = ((result << 8) | n) >>> 0;
  }
  return result;
}

/** Checks whether an IPv4 address falls inside any configured CIDR block or exact IP. */
export function isIpInCidrs(ip: string | null | undefined, cidrs: string[]): boolean {
  if (!ip || cidrs.length === 0) return false;
  const ipInt = parseIpv4(ip);
  if (ipInt === null) return false;

  for (const raw of cidrs) {
    const entry = raw.trim();
    if (!entry) continue;
    const slash = entry.indexOf("/");
    const baseStr = slash === -1 ? entry : entry.slice(0, slash);
    const prefixLen = slash === -1 ? 32 : Number.parseInt(entry.slice(slash + 1), 10);
    const baseInt = parseIpv4(baseStr);
    if (baseInt === null || !Number.isInteger(prefixLen) || prefixLen < 0 || prefixLen > 32) {
      continue;
    }
    const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
    if ((ipInt & mask) === (baseInt & mask)) return true;
  }
  return false;
}

function isValidCoord(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Evaluates physical presence signals according to branch verification mode:
 * - `frictionless`: QR challenge + rate limits (+ optional IP allowlist bonus).
 * - `balanced`: GPS geofence when available; denied/unavailable/out-of-range/low-accuracy
 *   queues `pending_review` for reception instead of hard-blocking or blindly passing.
 * - `strict`: valid GPS reading within geofence and accuracy threshold is mandatory.
 */
export function evaluatePresence(input: PresenceEvaluationInput): PresenceEvaluationOutput {
  const riskFlags: PresenceRiskFlag[] = [];
  if (input.recentDifferentBranchCheckin) riskFlags.push("rapid_branch_hop");
  if ((input.recentFailedAttempts ?? 0) >= 3) riskFlags.push("repeated_failures");

  const ipMatched = isIpInCidrs(input.clientIp, input.allowedPublicCidrs ?? []);
  if (ipMatched) riskFlags.push("ip_allowlist_matched");

  // 1. Frictionless mode: challenge alone succeeds (bonus signal if IP allowlist matches)
  if (input.mode === "frictionless") {
    return {
      verificationMethod: ipMatched ? "wifi_ip_allowlist" : "qr_challenge",
      verificationResult: "verified",
      withinGeofence: null,
      distanceMeters: null,
      accuracyMeters: null,
      riskFlags,
      reasonCode: null,
    };
  }

  // 2. Branch geofence IP fast-path: if gym configured a static public branch IP CIDR
  // and the member's phone is connected through it, treat as verified even indoors.
  if (ipMatched) {
    return {
      verificationMethod: "wifi_ip_allowlist",
      verificationResult: "verified",
      withinGeofence: true,
      distanceMeters: null,
      accuracyMeters: null,
      riskFlags,
      reasonCode: null,
    };
  }

  // 3. Branch coordinates not configured yet
  const hasBranchCoords =
    isValidCoord(input.branchLat, input.branchLng) &&
    typeof input.branchLat === "number" &&
    typeof input.branchLng === "number";
  if (!hasBranchCoords) {
    riskFlags.push("branch_coords_missing");
    if (input.mode === "strict") {
      return {
        verificationMethod: "qr_gps",
        verificationResult: "rejected",
        withinGeofence: null,
        distanceMeters: null,
        accuracyMeters: null,
        riskFlags,
        reasonCode: "GPS_UNAVAILABLE",
      };
    }
    return {
      verificationMethod: "qr_soft_fallback",
      verificationResult: "soft_fallback",
      withinGeofence: null,
      distanceMeters: null,
      accuracyMeters: null,
      riskFlags,
      reasonCode: null,
    };
  }

  // 4. Inspect member GPS reading
  const gps = input.gps;
  if (!gps || gps.errorCode === "permission_denied") {
    const denied = gps?.errorCode === "permission_denied";
    riskFlags.push(denied ? "gps_denied" : "gps_unavailable");
    return {
      verificationMethod: input.mode === "strict" ? "qr_gps" : "qr_soft_fallback",
      verificationResult: input.mode === "strict" ? "rejected" : "pending_review",
      withinGeofence: null,
      distanceMeters: null,
      accuracyMeters: null,
      riskFlags,
      reasonCode: denied ? "GPS_PERMISSION_DENIED" : "GPS_UNAVAILABLE",
    };
  }

  if (gps.errorCode === "unavailable" || gps.errorCode === "timeout") {
    riskFlags.push("gps_unavailable");
    return {
      verificationMethod: input.mode === "strict" ? "qr_gps" : "qr_soft_fallback",
      verificationResult: input.mode === "strict" ? "rejected" : "pending_review",
      withinGeofence: null,
      distanceMeters: null,
      accuracyMeters: null,
      riskFlags,
      reasonCode: "GPS_UNAVAILABLE",
    };
  }

  if (!isValidCoord(gps.latitude, gps.longitude)) {
    riskFlags.push("gps_unavailable");
    return {
      verificationMethod: input.mode === "strict" ? "qr_gps" : "qr_soft_fallback",
      verificationResult: input.mode === "strict" ? "rejected" : "pending_review",
      withinGeofence: null,
      distanceMeters: null,
      accuracyMeters: null,
      riskFlags,
      reasonCode: "GPS_UNAVAILABLE",
    };
  }

  const accuracy =
    typeof gps.accuracyMeters === "number" && Number.isFinite(gps.accuracyMeters) && gps.accuracyMeters >= 0
      ? Math.round(gps.accuracyMeters * 100) / 100
      : null;

  const distance = computeDistanceMeters(
    input.branchLat!,
    input.branchLng!,
    gps.latitude,
    gps.longitude!,
  );

  // Accuracy check
  if (accuracy !== null && accuracy > input.maxGpsAccuracyMeters) {
    riskFlags.push("low_accuracy");
    return {
      verificationMethod: input.mode === "strict" ? "qr_gps" : "qr_soft_fallback",
      verificationResult: input.mode === "strict" ? "rejected" : "pending_review",
      withinGeofence: distance <= input.geofenceRadiusMeters,
      distanceMeters: distance,
      accuracyMeters: accuracy,
      riskFlags,
      reasonCode: "GPS_ACCURACY_TOO_LOW",
    };
  }

  // Geofence check
  const withinGeofence = distance <= input.geofenceRadiusMeters;
  if (!withinGeofence) {
    riskFlags.push("outside_geofence");
    return {
      verificationMethod: input.mode === "strict" ? "qr_gps" : "qr_soft_fallback",
      verificationResult: input.mode === "strict" ? "rejected" : "pending_review",
      withinGeofence: false,
      distanceMeters: distance,
      accuracyMeters: accuracy,
      riskFlags,
      reasonCode: "OUTSIDE_GEOFENCE",
    };
  }

  return {
    verificationMethod: "qr_gps",
    verificationResult: "verified",
    withinGeofence: true,
    distanceMeters: distance,
    accuracyMeters: accuracy,
    riskFlags,
    reasonCode: null,
  };
}
