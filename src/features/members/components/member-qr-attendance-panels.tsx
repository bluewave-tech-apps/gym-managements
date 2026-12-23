import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QrCode, RefreshCw, ShieldOff, Clock, MapPin, CalendarCheck } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthorization } from "@/hooks/use-permission";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import {
  issueQrCredentialFn,
  listMemberQrCredentialsFn,
  regenerateQrCredentialByIdFn,
  revokeQrCredentialByIdFn,
} from "@/server/functions/access";
import { getMemberAttendanceSummaryFn } from "@/server/functions/attendance";
import { MemberQrCardDialog } from "./member-qr-card";

export function MemberQrCredentialsPanel({
  memberId,
  memberName,
  memberNumber,
  branchName,
}: {
  memberId: string;
  memberName: string;
  memberNumber: string;
  branchName: string | null;
}) {
  const auth = useAuthorization();
  const qc = useQueryClient();
  const canGenerate =
    auth.hasPermission("qr_credentials.generate") ||
    auth.hasPermission("membership_access.credentials.manage");
  const canRevoke =
    auth.hasPermission("qr_credentials.revoke") ||
    auth.hasPermission("membership_access.credentials.manage");
  const canRegenerate =
    auth.hasPermission("qr_credentials.regenerate") ||
    auth.hasPermission("membership_access.credentials.manage");

  const credsQuery = useQuery({
    queryKey: membershipKeys.attendance.memberQrCredentials(memberId),
    queryFn: () => listMemberQrCredentialsFn({ data: { memberId } }),
  });

  const [staticToken, setStaticToken] = React.useState<string | null>(null);
  const [dynamicState, setDynamicState] = React.useState<{
    token: string;
    expiresAt: string;
    ttlSeconds: number;
  } | null>(null);
  const [remainingSec, setRemainingSec] = React.useState(0);

  React.useEffect(() => {
    if (!dynamicState) return;
    const tick = () => {
      const left = Math.max(0, Math.round((new Date(dynamicState.expiresAt).getTime() - Date.now()) / 1000));
      setRemainingSec(left);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [dynamicState]);

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: membershipKeys.attendance.memberQrCredentials(memberId) }),
      qc.invalidateQueries({ queryKey: membershipKeys.members.detail(memberId) }),
    ]);
  };

  const issueMutation = useMutation({
    mutationFn: issueQrCredentialFn,
    onSuccess: async (res) => {
      await invalidate();
      if (res.credentialMode === "dynamic") {
        setDynamicState({
          token: res.rawToken,
          expiresAt: res.expiresAt ?? new Date(Date.now() + 60_000).toISOString(),
          ttlSeconds: res.ttlSeconds ?? 60,
        });
        toast.success("Dynamic QR generated");
      } else {
        setStaticToken(res.rawToken);
        toast.success("Static QR card issued — save or print it now");
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const revokeMutation = useMutation({
    mutationFn: revokeQrCredentialByIdFn,
    onSuccess: async () => {
      setDynamicState(null);
      toast.success("QR credential revoked");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const regenMutation = useMutation({
    mutationFn: regenerateQrCredentialByIdFn,
    onSuccess: async (res) => {
      await invalidate();
      if (res.credentialMode === "dynamic") {
        setDynamicState({
          token: res.rawToken,
          expiresAt: res.expiresAt ?? new Date(Date.now() + 60_000).toISOString(),
          ttlSeconds: res.ttlSeconds ?? 60,
        });
        toast.success("Dynamic QR key rotated — previous tokens invalidated");
      } else {
        setStaticToken(res.rawToken);
        toast.success("Static QR regenerated");
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const creds = credsQuery.data ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <QrCode className="size-4" aria-hidden="true" />
            QR Access Credentials
          </CardTitle>
          <CardDescription>
            Zero-PII hybrid credentials: short-lived dynamic HMAC tokens (primary) and revocable static cards.
          </CardDescription>
        </div>
        {canGenerate ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={issueMutation.isPending}
              onClick={() => issueMutation.mutate({ data: { memberId, credentialMode: "dynamic" } })}
            >
              <QrCode className="size-4" aria-hidden="true" />
              Generate Dynamic QR
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={issueMutation.isPending}
              onClick={() => issueMutation.mutate({ data: { memberId, credentialMode: "static" } })}
            >
              Issue Static Card
            </Button>
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-3">
        {credsQuery.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : creds.length === 0 ? (
          <p className="text-sm text-muted-foreground">No QR credentials issued yet.</p>
        ) : (
          <div className="space-y-2">
            {creds.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={c.credentialMode === "dynamic" ? "default" : "secondary"} className="capitalize">
                      {c.credentialMode}
                    </Badge>
                    <Badge variant={c.status === "active" ? "outline" : "destructive"} className="capitalize">
                      {c.status}
                    </Badge>
                    <span className="font-mono text-xs text-muted-foreground">{c.credentialPrefix}… (v{c.tokenVersion})</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Issued {new Date(c.issuedAt).toLocaleString()}
                    {c.expiresAt ? ` · Expires ${new Date(c.expiresAt).toLocaleString()}` : ""}
                    {c.lastUsedAt ? ` · Last used ${new Date(c.lastUsedAt).toLocaleString()}` : " · Never used"}
                    {c.revokedAt ? ` · Revoked ${new Date(c.revokedAt).toLocaleString()}` : ""}
                  </p>
                </div>

                {c.status === "active" ? (
                  <div className="flex gap-1.5">
                    {canRegenerate ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={regenMutation.isPending}
                        onClick={() => regenMutation.mutate({ data: { credentialId: c.id } })}
                      >
                        <RefreshCw className="size-3.5" aria-hidden="true" />
                        Regenerate
                      </Button>
                    ) : null}
                    {canRevoke ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={revokeMutation.isPending}
                        onClick={() =>
                          revokeMutation.mutate({ data: { credentialId: c.id, reason: "Revoked from member profile" } })
                        }
                      >
                        <ShieldOff className="size-3.5" aria-hidden="true" />
                        Revoke
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </CardContent>

      {staticToken ? (
        <MemberQrCardDialog
          open={Boolean(staticToken)}
          onOpenChange={(open) => {
            if (!open) setStaticToken(null);
          }}
          memberName={memberName}
          memberNumber={memberNumber}
          branchName={branchName}
          rawToken={staticToken}
        />
      ) : null}

      <Dialog open={Boolean(dynamicState)} onOpenChange={(open) => { if (!open) setDynamicState(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <QrCode className="size-5" aria-hidden="true" />
              Dynamic Check-In QR
            </DialogTitle>
            <DialogDescription>
              Single-use HMAC-signed token for {memberName} ({memberNumber}). Contains zero personal data.
            </DialogDescription>
          </DialogHeader>
          {dynamicState ? (
            <div className="flex flex-col items-center gap-4 py-2">
              <div className={`rounded-xl bg-white p-4 shadow-xs ${remainingSec === 0 ? "opacity-30" : ""}`}>
                <QRCodeSVG value={dynamicState.token} size={200} level="M" includeMargin={false} />
              </div>
              <Badge variant={remainingSec > 10 ? "default" : "destructive"} className="font-mono text-xs">
                {remainingSec > 0 ? `Expires in ${remainingSec}s` : "Expired — Refresh"}
              </Badge>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDynamicState(null)}>Close</Button>
            <Button
              disabled={issueMutation.isPending}
              onClick={() => issueMutation.mutate({ data: { memberId, credentialMode: "dynamic" } })}
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              Refresh Token
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function MemberAttendanceSummaryPanel({ memberId }: { memberId: string }) {
  const q = useQuery({
    queryKey: membershipKeys.attendance.memberSummary(memberId),
    queryFn: () => getMemberAttendanceSummaryFn({ data: { memberId, page: 1, pageSize: 50 } }),
  });

  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  const summary = q.data;
  if (!summary) return null;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">Total Visits</CardTitle></CardHeader>
          <CardContent className="text-2xl font-bold">{summary.totalVisits}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">Last 30 Days</CardTitle></CardHeader>
          <CardContent className="text-2xl font-bold">{summary.visitsLast30Days}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">Avg Visits / Week</CardTitle></CardHeader>
          <CardContent className="text-2xl font-bold">{summary.avgVisitsPerWeek}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">Last Visit</CardTitle></CardHeader>
          <CardContent className="text-sm font-medium">
            {summary.lastVisitAt ? (
              <>
                <div>{new Date(summary.lastVisitAt).toLocaleDateString()}</div>
                <div className="text-xs text-muted-foreground">{summary.lastVisitBranch}</div>
              </>
            ) : (
              "—"
            )}
          </CardContent>
        </Card>
      </div>

      {summary.branchUsage.length > 0 ? (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-1.5"><MapPin className="size-4" />Branch Usage</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {summary.branchUsage.map((b) => (
              <Badge key={b.branchId} variant="secondary">
                {b.branchName}: {b.visits}
              </Badge>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader><CardTitle className="text-base flex items-center gap-1.5"><CalendarCheck className="size-4" />Attendance Timeline</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {summary.records.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attendance records found.</p>
          ) : (
            summary.records.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2.5 text-sm">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{r.branchName}</span>
                    <Badge variant="outline" className="capitalize">{r.entryMethod.replace("_", " ")}</Badge>
                    <Badge variant={r.status === "cancelled" ? "destructive" : r.status === "open" ? "default" : "secondary"} className="capitalize">
                      {r.status.replace("_", " ")}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    In: {new Date(r.checkInAt).toLocaleString()}
                    {r.checkOutAt ? ` · Out: ${new Date(r.checkOutAt).toLocaleString()}` : ""}
                    {r.deviceName ? ` · Device: ${r.deviceName}` : ""}
                  </p>
                </div>
                {r.durationMinutes !== null ? (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="size-3.5" aria-hidden="true" />
                    {r.durationMinutes} min
                  </span>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
