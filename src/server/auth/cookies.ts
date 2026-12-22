import {
  deleteCookie,
  getCookie,
  getRequestHeader,
  getRequestIP,
  setCookie,
} from "@tanstack/react-start/server";
import { getSecureCookieOptions } from "@/server/lib/security";

export const ACCESS_TOKEN_COOKIE = "gym_sb_access_token";
export const REFRESH_TOKEN_COOKIE = "gym_sb_refresh_token";
export const ACTIVE_ORG_COOKIE = "gym_active_org_id";

const ACCESS_MAX_AGE_SECONDS = 60 * 60; // 1 hour (matches GoTrue JWT_EXPIRY)
const REFRESH_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
const ACTIVE_ORG_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

function isProd(): boolean {
  return process.env.NODE_ENV === "production";
}

export function setAuthCookies(accessToken: string, refreshToken: string): void {
  const prod = isProd();
  setCookie(ACCESS_TOKEN_COOKIE, accessToken, getSecureCookieOptions(prod, ACCESS_MAX_AGE_SECONDS));
  setCookie(
    REFRESH_TOKEN_COOKIE,
    refreshToken,
    getSecureCookieOptions(prod, REFRESH_MAX_AGE_SECONDS),
  );
}

export function clearAuthCookies(): void {
  deleteCookie(ACCESS_TOKEN_COOKIE, { path: "/" });
  deleteCookie(REFRESH_TOKEN_COOKIE, { path: "/" });
  deleteCookie(ACTIVE_ORG_COOKIE, { path: "/" });
}

export function getAuthTokens(): { accessToken: string | null; refreshToken: string | null } {
  return {
    accessToken: getCookie(ACCESS_TOKEN_COOKIE) ?? null,
    refreshToken: getCookie(REFRESH_TOKEN_COOKIE) ?? null,
  };
}

export function getActiveOrgCookie(): string | null {
  return getCookie(ACTIVE_ORG_COOKIE) ?? null;
}

export function setActiveOrgCookie(orgId: string): void {
  setCookie(ACTIVE_ORG_COOKIE, orgId, getSecureCookieOptions(isProd(), ACTIVE_ORG_MAX_AGE_SECONDS));
}

/** Decode the `aal` claim from a verified Supabase JWT payload (no trust until verified via GoTrue). */
export function decodeJwtAal(token: string): "aal1" | "aal2" {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return "aal1";
    const json = Buffer.from(parts[1], "base64url").toString("utf8");
    const payload = JSON.parse(json) as { aal?: unknown };
    return payload.aal === "aal2" ? "aal2" : "aal1";
  } catch {
    return "aal1";
  }
}

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export function getRequestMeta(): RequestMeta {
  return {
    ipAddress: getRequestIP({ xForwardedFor: true }) ?? null,
    userAgent: getRequestHeader("user-agent") ?? null,
    requestId: getRequestHeader("x-request-id") ?? null,
  };
}
