import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Loader2,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  XCircle,
} from "lucide-react";
import { APP_NAME } from "@/config/app";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card";
import { MemberAuthForm } from "@/components/portal/member-auth-form";
import { LocaleToggle } from "@/components/layout/locale-toggle";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import type { PublicBranchQrSummary } from "@/server/member-portal/branch-qr-service";
import type {
  ConfirmSelfCheckinResult,
  IssueChallengeResult,
} from "@/server/member-portal/self-checkin-service";
import { getSessionFn } from "@/server/functions/auth";
import {
  confirmSelfCheckinFn,
  confirmSelfCheckOutFn,
  getSelfCheckinRequestStatusFn,
  issueSelfCheckinChallengeFn,
} from "@/server/functions/member-portal";

/**
 * 12 explicit UI states for Device-Free Smart QR Check-in:
 * 1. identifying
 * 2. auth_required
 * 3. verifying_member
 * 4. checking_subscription
 * 5. verifying_branch
 * 6. verifying_presence
 * 7. ready
 * 8. processing
 * 9. success
 * 10. rejected (also covers pending_review & branch/QR invalid/revoked)
 * 11. already_checked_in
 * 12. offline
 */
type CheckinUiState =
  | "identifying"
  | "auth_required"
  | "verifying_member"
  | "checking_subscription"
  | "verifying_branch"
  | "verifying_presence"
  | "ready"
  | "processing"
  | "success"
  | "pending_review"
  | "rejected"
  | "already_checked_in"
  | "checked_out"
  | "offline";

interface GpsPayload {
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  errorCode: "permission_denied" | "unavailable" | "timeout" | null;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `sci_${crypto.randomUUID()}`;
  }
  return `sci_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function readBrowserGps(): Promise<GpsPayload> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      resolve({
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        errorCode: "unavailable",
      });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          errorCode: null,
        });
      },
      (err) => {
        resolve({
          latitude: null,
          longitude: null,
          accuracyMeters: null,
          errorCode:
            err.code === err.PERMISSION_DENIED
              ? "permission_denied"
              : err.code === err.TIMEOUT
                ? "timeout"
                : "unavailable",
        });
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 15_000 },
    );
  });
}

export function SmartCheckinFlow({
  publicCode,
  branchSummary,
}: {
  publicCode: string;
  branchSummary: PublicBranchQrSummary;
}) {
  const { locale, t } = useI18n();
  const qc = useQueryClient();

  const [state, setState] = React.useState<CheckinUiState>("identifying");
  const [challengeData, setChallengeData] = React.useState<IssueChallengeResult | null>(null);
  const [confirmData, setConfirmData] = React.useState<ConfirmSelfCheckinResult | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [pendingStatus, setPendingStatus] = React.useState<string | null>(null);
  const [checkedOutBranch, setCheckedOutBranch] = React.useState<string | null>(null);
  const idempotencyKeyRef = React.useRef<string>(generateIdempotencyKey());

  // Network offline detection (State 12)
  React.useEffect(() => {
    const onOffline = () => setState("offline");
    const onOnline = () => {
      if (state === "offline") setState("identifying");
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [state]);

  const runEligibilityFlow = React.useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setState("offline");
      return;
    }

    if (
      branchSummary.status !== "active" ||
      !branchSummary.selfCheckinEnabled
    ) {
      setState("rejected");
      return;
    }

    setErrorMsg(null);
    setState("verifying_member");
    try {
      const session = await getSessionFn();
      if (!session) {
        setState("auth_required");
        return;
      }

      setState("checking_subscription");
      const res = await issueSelfCheckinChallengeFn({ data: { publicCode } });
      setChallengeData(res);

      if (res.outcome === "can_checkout" || res.outcome === "already_checked_in") {
        setState("already_checked_in");
        return;
      }

      if (res.outcome === "denied") {
        setErrorMsg(
          locale === "ar"
            ? res.denial?.messageAr ?? t("checkin.state.rejectedTitle")
            : res.denial?.messageEn ?? t("checkin.state.rejectedTitle"),
        );
        setState("rejected");
        return;
      }

      setState("verifying_branch");
      idempotencyKeyRef.current = generateIdempotencyKey();
      setState(res.gpsRequired ? "verifying_presence" : "ready");
    } catch (err) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setState("offline");
        return;
      }
      setErrorMsg(getLocalizedErrorMessage(err, locale));
      setState("rejected");
    }
  }, [branchSummary.selfCheckinEnabled, branchSummary.status, locale, publicCode, t]);

  React.useEffect(() => {
    if (state === "identifying") {
      void runEligibilityFlow();
    }
  }, [state, runEligibilityFlow]);

  // Poll pending review status every 5 seconds while waiting on reception
  React.useEffect(() => {
    if (state !== "pending_review" || !confirmData?.requestId) return;
    const reqId = confirmData.requestId;
    const timer = window.setInterval(async () => {
      try {
        const res = await getSelfCheckinRequestStatusFn({ data: { requestId: reqId } });
        setPendingStatus(res.status);
        if (res.status === "approved") {
          setConfirmData((prev) => ({
            ...prev,
            outcome: "checked_in",
            attendanceId: res.attendanceRecordId ?? undefined,
            checkInAt: res.reviewedAt ?? new Date().toISOString(),
          }));
          setState("success");
          void qc.invalidateQueries({ queryKey: ["portal", "home"] });
        } else if (res.status === "rejected" || res.status === "expired") {
          setErrorMsg(
            res.status === "expired"
              ? t("checkin.state.pendingDesc")
              : t("checkin.state.rejectedTitle"),
          );
          setState("rejected");
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [state, confirmData?.requestId, qc, t]);

  const submitCheckin = async (gps: GpsPayload | null) => {
    if (!challengeData?.challengeToken) return;
    if (!navigator.onLine) {
      setState("offline");
      return;
    }

    setState("processing");
    try {
      const res = await confirmSelfCheckinFn({
        data: {
          challengeToken: challengeData.challengeToken,
          idempotencyKey: idempotencyKeyRef.current,
          gps,
        },
      });
      setConfirmData(res);
      if (res.outcome === "checked_in") {
        setState("success");
        void qc.invalidateQueries({ queryKey: ["portal", "home"] });
      } else if (res.outcome === "pending_review") {
        setPendingStatus("pending");
        setState("pending_review");
      } else {
        setErrorMsg(
          locale === "ar"
            ? res.denial?.messageAr ?? t("checkin.state.rejectedTitle")
            : res.denial?.messageEn ?? t("checkin.state.rejectedTitle"),
        );
        setState("rejected");
      }
    } catch (err) {
      if (!navigator.onLine) {
        setState("offline");
        return;
      }
      setErrorMsg(getLocalizedErrorMessage(err, locale));
      setState("rejected");
    }
  };

  const handleVerifyGpsAndCheckIn = async () => {
    setState("processing");
    const gps = await readBrowserGps();
    await submitCheckin(gps);
  };

  const handleCheckOut = async () => {
    if (!challengeData?.openSession?.attendanceId) return;
    setState("processing");
    try {
      const res = await confirmSelfCheckOutFn({
        data: { attendanceId: challengeData.openSession.attendanceId },
      });
      setCheckedOutBranch(res.branchName);
      setState("checked_out");
      void qc.invalidateQueries({ queryKey: ["portal", "home"] });
    } catch (err) {
      setErrorMsg(getLocalizedErrorMessage(err, locale));
      setState("rejected");
    }
  };

  const fmtTime = (iso?: string | null) =>
    iso
      ? new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", {
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date(iso))
      : "";

  const branchLabel = branchSummary.branchName ?? APP_NAME;

  const invalidReason =
    branchSummary.status === "not_found"
      ? { title: t("checkin.state.invalidQrTitle"), desc: t("checkin.state.invalidQrDesc") }
      : branchSummary.status === "revoked"
        ? { title: t("checkin.state.revokedQrTitle"), desc: t("checkin.state.revokedQrDesc") }
        : branchSummary.status === "inactive"
          ? { title: t("checkin.state.inactiveBranchTitle"), desc: t("checkin.state.inactiveBranchDesc") }
          : !branchSummary.selfCheckinEnabled
            ? { title: t("checkin.state.disabledTitle"), desc: t("checkin.state.disabledDesc") }
            : null;

  return (
    <div className="flex min-h-dvh flex-col bg-gradient-to-b from-brand/8 via-background to-background px-4 py-5">
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <Building2 className="size-4 text-brand" aria-hidden="true" />
          <span>{branchSummary.organizationName ?? APP_NAME}</span>
        </div>
        <div className="flex items-center gap-1">
          <LocaleToggle />
          <ThemeToggle />
        </div>
      </div>

      <div className="mx-auto my-auto w-full max-w-md py-6">
        {/* Branch Header Card */}
        <Card className="overflow-hidden border-border/60 shadow-xl">
          <div className="bg-brand/8 px-6 py-5 text-center">
            {branchSummary.logoUrl ? (
              <img
                src={branchSummary.logoUrl}
                alt={branchLabel}
                className="mx-auto mb-3 size-16 rounded-2xl object-cover shadow-sm"
              />
            ) : (
              <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-2xl bg-brand text-brand-foreground shadow-sm">
                <ShieldCheck className="size-7" aria-hidden="true" />
              </div>
            )}
            <h1 className="text-lg font-bold tracking-tight">{branchLabel}</h1>
            {branchSummary.address || branchSummary.city ? (
              <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground">
                <MapPin className="size-3" aria-hidden="true" />
                {[branchSummary.address, branchSummary.city].filter(Boolean).join(", ")}
              </p>
            ) : null}
            {branchSummary.status === "active" ? (
              <div className="mt-2.5">
                <Badge variant="outline" className="text-[11px]">
                  {t(`checkin.mode.${branchSummary.verificationMode}`)}
                </Badge>
              </div>
            ) : null}
          </div>

          <CardContent className="p-6">
            {/* States 1, 3, 4, 5, 8: Loading / Verifying */}
            {(state === "identifying" ||
              state === "verifying_member" ||
              state === "checking_subscription" ||
              state === "verifying_branch" ||
              state === "processing") && (
              <div className="space-y-3 py-8 text-center">
                <Loader2 className="mx-auto size-9 animate-spin text-brand" />
                <p className="text-sm font-medium">
                  {state === "identifying" && t("checkin.state.identifying")}
                  {state === "verifying_member" && t("checkin.state.verifyingMember")}
                  {state === "checking_subscription" && t("checkin.state.checkingSub")}
                  {state === "verifying_branch" && t("checkin.state.verifyingBranch")}
                  {state === "processing" && t("checkin.state.processing")}
                </p>
              </div>
            )}

            {/* State 2: Authentication Required */}
            {state === "auth_required" && (
              <div className="space-y-4">
                <div className="text-center">
                  <CardTitle className="text-base">
                    {t("checkin.state.authRequired", { branch: branchLabel })}
                  </CardTitle>
                  <CardDescription className="mt-1">
                    {t("checkin.state.authSubtitle")}
                  </CardDescription>
                </div>
                <MemberAuthForm
                  returnTo={`/check-in/branch/${publicCode}`}
                  phoneOtpEnabled={branchSummary.phoneOtpEnabled}
                  onAuthenticated={() => {
                    void runEligibilityFlow();
                  }}
                />
              </div>
            )}

            {/* State 6: Verifying Physical Presence (GPS Prompt) */}
            {state === "verifying_presence" && (
              <div className="space-y-4 text-center">
                <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-brand/10 text-brand">
                  <MapPin className="size-7" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold">{t("checkin.state.gpsPromptTitle")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("checkin.state.gpsPromptDesc", { branch: branchLabel })}
                  </p>
                </div>
                <Button onClick={handleVerifyGpsAndCheckIn} className="h-12 w-full text-base">
                  <MapPin className="me-2 size-4" aria-hidden="true" />
                  {t("checkin.state.allowLocation")}
                </Button>
                {challengeData?.verificationMode === "balanced" ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void submitCheckin({
                        latitude: null,
                        longitude: null,
                        accuracyMeters: null,
                        errorCode: "unavailable",
                      })
                    }
                    className="w-full text-xs text-muted-foreground"
                  >
                    {t("checkin.state.skipToReception")}
                  </Button>
                ) : null}
              </div>
            )}

            {/* State 7: Ready to Check In (Frictionless / No GPS coords configured) */}
            {state === "ready" && (
              <div className="space-y-4 text-center">
                <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                  <ShieldCheck className="size-7" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold">{t("checkin.state.readyTitle")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("checkin.state.readyDesc", { branch: branchLabel })}
                  </p>
                </div>
                {challengeData?.member ? (
                  <div className="rounded-xl border bg-muted/40 p-3 text-start text-sm">
                    <p className="font-semibold">{challengeData.member.fullName}</p>
                    {challengeData.subscription ? (
                      <p className="text-xs text-muted-foreground">
                        {challengeData.subscription.planName} ·{" "}
                        {t("checkin.meta.remaining", {
                          days: challengeData.subscription.remainingDays,
                        })}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <Button onClick={() => void submitCheckin(null)} className="h-12 w-full text-base">
                  <CheckCircle2 className="me-2 size-5" aria-hidden="true" />
                  {t("checkin.state.confirmBtn")}
                </Button>
              </div>
            )}

            {/* State 9: Check-in Successful */}
            {state === "success" && (
              <div className="space-y-5 text-center">
                <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="size-9" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-emerald-700 dark:text-emerald-300">
                    {t("checkin.state.successTitle")}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("checkin.state.successSubtitle")}
                  </p>
                </div>

                <dl className="divide-y rounded-xl border bg-muted/30 text-start text-sm">
                  <div className="flex justify-between px-4 py-2.5">
                    <dt className="text-muted-foreground">{t("checkin.meta.member")}</dt>
                    <dd className="font-semibold">
                      {confirmData?.member?.fullName ?? challengeData?.member?.fullName}
                    </dd>
                  </div>
                  <div className="flex justify-between px-4 py-2.5">
                    <dt className="text-muted-foreground">{t("checkin.meta.branch")}</dt>
                    <dd className="font-medium">{confirmData?.branch?.name ?? branchLabel}</dd>
                  </div>
                  <div className="flex justify-between px-4 py-2.5">
                    <dt className="text-muted-foreground">{t("checkin.meta.time")}</dt>
                    <dd className="font-medium">{fmtTime(confirmData?.checkInAt)}</dd>
                  </div>
                  {confirmData?.subscription ? (
                    <>
                      <div className="flex justify-between px-4 py-2.5">
                        <dt className="text-muted-foreground">{t("checkin.meta.status")}</dt>
                        <dd>
                          <Badge variant="default" className="text-[11px]">
                            {confirmData.subscription.status.toUpperCase()}
                          </Badge>
                        </dd>
                      </div>
                      <div className="flex justify-between px-4 py-2.5">
                        <dt className="text-muted-foreground">{t("checkin.meta.expiry")}</dt>
                        <dd className="font-medium">{confirmData.subscription.endDate}</dd>
                      </div>
                    </>
                  ) : null}
                </dl>

                <Button asChild className="h-11 w-full">
                  <Link to="/portal">{t("checkin.state.openPortal")}</Link>
                </Button>
              </div>
            )}

            {/* Pending Reception Review (Balanced fallback) */}
            {state === "pending_review" && (
              <div className="space-y-4 py-3 text-center">
                <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <Clock className="size-8" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-lg font-bold">{t("checkin.state.pendingTitle")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("checkin.state.pendingDesc")}
                  </p>
                  {confirmData?.expiresAt ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {t("checkin.state.pendingExpires", { time: fmtTime(confirmData.expiresAt) })}
                    </p>
                  ) : null}
                </div>
                <Badge variant="outline" className="gap-1.5 px-3 py-1">
                  <Loader2 className="size-3 animate-spin" />
                  {pendingStatus ?? "pending"}
                </Badge>
                <Button asChild variant="outline" className="w-full">
                  <Link to="/portal">{t("checkin.state.openPortal")}</Link>
                </Button>
              </div>
            )}

            {/* State 11: Already Checked In / Check-Out Toggle */}
            {state === "already_checked_in" && (
              <div className="space-y-4 text-center">
                <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400">
                  <CheckCircle2 className="size-7" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-lg font-bold">{t("checkin.state.alreadyTitle")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("checkin.state.alreadyDesc", {
                      branch: challengeData?.openSession?.branchName ?? branchLabel,
                      time: fmtTime(challengeData?.openSession?.checkInAt),
                    })}
                  </p>
                </div>
                {challengeData?.outcome === "can_checkout" ? (
                  <Button
                    variant="destructive"
                    onClick={() => void handleCheckOut()}
                    className="h-11 w-full gap-2"
                  >
                    <LogOut className="size-4" aria-hidden="true" />
                    {t("checkin.state.checkoutBtn")}
                  </Button>
                ) : null}
                <Button asChild variant="outline" className="w-full">
                  <Link to="/portal">{t("checkin.state.openPortal")}</Link>
                </Button>
              </div>
            )}

            {/* Checked Out confirmation */}
            {state === "checked_out" && (
              <div className="space-y-4 py-3 text-center">
                <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="size-7" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-lg font-bold">{t("checkin.state.checkedOutTitle")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("checkin.state.checkedOutDesc", { branch: checkedOutBranch ?? branchLabel })}
                  </p>
                </div>
                <Button asChild className="w-full">
                  <Link to="/portal">{t("checkin.state.openPortal")}</Link>
                </Button>
              </div>
            )}

            {/* State 10: Rejected / Invalid / Revoked */}
            {state === "rejected" && (
              <div className="space-y-4 py-3 text-center">
                <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-destructive/12 text-destructive">
                  {invalidReason ? (
                    <AlertTriangle className="size-7" aria-hidden="true" />
                  ) : (
                    <XCircle className="size-7" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <h2 className="text-lg font-bold">
                    {invalidReason ? invalidReason.title : t("checkin.state.rejectedTitle")}
                  </h2>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    {invalidReason ? invalidReason.desc : errorMsg}
                  </p>
                </div>
                {!invalidReason ? (
                  <Button onClick={() => void runEligibilityFlow()} className="w-full gap-2">
                    <RefreshCw className="size-4" aria-hidden="true" />
                    {t("checkin.state.retry")}
                  </Button>
                ) : null}
                <Button asChild variant="outline" className="w-full">
                  <Link to="/portal">{t("checkin.state.openPortal")}</Link>
                </Button>
              </div>
            )}

            {/* State 12: Network Unavailable */}
            {state === "offline" && (
              <div className="space-y-4 py-4 text-center">
                <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <WifiOff className="size-7" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-lg font-bold">{t("checkin.state.offlineTitle")}</h2>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    {t("checkin.state.offlineDesc")}
                  </p>
                </div>
                <Button onClick={() => setState("identifying")} className="w-full gap-2">
                  <RefreshCw className="size-4" aria-hidden="true" />
                  {t("checkin.state.retry")}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
