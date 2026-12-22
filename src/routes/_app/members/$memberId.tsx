import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Plus, QrCode, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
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
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { IssuedQrTokenBanner } from "@/features/members/components/member-form";
import { memberProfileQueryOptions } from "@/features/members/queries";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import {
  issueMemberQrCredentialFn,
  revokeMemberQrCredentialFn,
  setMemberStatusFn,
} from "@/server/functions/members";

export const Route = createFileRoute("/_app/members/$memberId")({
  head: () => ({ meta: [{ title: `Member Profile · ${APP_NAME}` }] }),
  component: MemberProfilePage,
});

type ProfileTab =
  | "overview"
  | "personal"
  | "current"
  | "subscriptions"
  | "payments"
  | "attendance"
  | "activity";

function MemberProfilePage() {
  const { memberId } = Route.useParams();
  const queryClient = useQueryClient();
  const [tab, setTab] = React.useState<ProfileTab>("overview");
  const [issuedQr, setIssuedQr] = React.useState<string | null>(null);
  const [statusDialog, setStatusDialog] = React.useState<
    "active" | "inactive" | "blocked" | "suspended" | "archived" | null
  >(null);
  const [statusReason, setStatusReason] = React.useState("");

  const profileQuery = useQuery(memberProfileQueryOptions(memberId));

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: membershipKeys.members.detail(memberId) });
    await queryClient.invalidateQueries({ queryKey: membershipKeys.members.all() });
  };

  const issueQrMutation = useMutation({
    mutationFn: issueMemberQrCredentialFn,
    onSuccess: async (res) => {
      setIssuedQr(res.rawToken);
      toast.success("New QR credential issued");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const revokeQrMutation = useMutation({
    mutationFn: revokeMemberQrCredentialFn,
    onSuccess: async () => {
      setIssuedQr(null);
      toast.success("QR credential revoked");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const statusMutation = useMutation({
    mutationFn: setMemberStatusFn,
    onSuccess: async () => {
      toast.success("Member status updated");
      setStatusDialog(null);
      setStatusReason("");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (profileQuery.isPending) return <Skeleton className="h-64 w-full" />;
  if (profileQuery.isError) {
    return <ErrorState error={profileQuery.error} onRetry={() => void profileQuery.refetch()} />;
  }

  const { member, permissions, currentSubscription, subscriptions, payments, attendance, activityTimeline } =
    profileQuery.data;

  const tabs: Array<{ id: ProfileTab; label: string; show: boolean }> = [
    { id: "overview", label: "Overview", show: true },
    { id: "personal", label: "Personal Info", show: true },
    { id: "current", label: "Current Membership", show: permissions.canViewSubscriptions },
    { id: "subscriptions", label: `History (${subscriptions.length})`, show: permissions.canViewSubscriptions },
    { id: "payments", label: `Payments (${payments.length})`, show: permissions.canViewPayments },
    { id: "attendance", label: `Attendance (${attendance.length})`, show: permissions.canViewAttendance },
    { id: "activity", label: "Activity Timeline", show: true },
  ];

  return (
    <ProtectedRoute permission="members.view" screenCode="SCR-MEM-03">
      <div className="space-y-6">
        <PageHeader
          title={member.fullName}
          description={`${member.memberNumber} · ${member.registrationBranchName ?? "No branch"}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/members">
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Members
                </Link>
              </Button>
              <PermissionGuard permission="subscriptions.create">
                <Button asChild size="sm">
                  <Link to="/subscriptions/new" search={{ memberId: member.id }}>
                    <Plus className="size-4" aria-hidden="true" />
                    New Subscription
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        {issuedQr ? (
          <IssuedQrTokenBanner token={issuedQr} onDismiss={() => setIssuedQr(null)} />
        ) : null}

        <div className="flex flex-wrap gap-2 border-b pb-2">
          {tabs
            .filter((t) => t.show)
            .map((t) => (
              <Button
                key={t.id}
                size="sm"
                variant={tab === t.id ? "default" : "ghost"}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </Button>
            ))}
        </div>

        {tab === "overview" ? (
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Member Status</CardTitle>
                <CardDescription>Independent of subscription status</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Badge
                  variant={member.status === "active" ? "default" : "destructive"}
                  className="capitalize"
                >
                  {member.status}
                </Badge>
                {member.statusReason ? (
                  <p className="text-xs text-muted-foreground">{member.statusReason}</p>
                ) : null}
                <div className="flex flex-wrap gap-2 pt-2">
                  <PermissionGuard permission="members.suspend">
                    {member.status !== "active" ? (
                      <Button size="sm" variant="outline" onClick={() => setStatusDialog("active")}>
                        Activate
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => setStatusDialog("suspended")}>
                        Suspend
                      </Button>
                    )}
                  </PermissionGuard>
                  <PermissionGuard permission="members.block">
                    {member.status !== "blocked" ? (
                      <Button size="sm" variant="destructive" onClick={() => setStatusDialog("blocked")}>
                        Block
                      </Button>
                    ) : null}
                  </PermissionGuard>
                  <PermissionGuard permission="members.archive">
                    {member.status !== "archived" ? (
                      <Button size="sm" variant="outline" onClick={() => setStatusDialog("archived")}>
                        Archive
                      </Button>
                    ) : null}
                  </PermissionGuard>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Current Membership</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {currentSubscription ? (
                  <>
                    <div className="font-medium">{currentSubscription.planName}</div>
                    <div className="text-xs text-muted-foreground">
                      {currentSubscription.startDate} → {currentSubscription.endDate}
                    </div>
                    <Badge className="capitalize">{currentSubscription.status}</Badge>
                    <div>
                      <Button asChild size="sm" variant="link" className="px-0">
                        <Link
                          to="/subscriptions/$subscriptionId"
                          params={{ subscriptionId: currentSubscription.id }}
                        >
                          View subscription
                        </Link>
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="text-muted-foreground">No active or scheduled subscription.</p>
                )}
              </CardContent>
            </Card>

            <PermissionGuard permission="membership_access.credentials.manage">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <QrCode className="size-4" aria-hidden="true" />
                    QR Credential
                  </CardTitle>
                  <CardDescription>Zero-PII opaque token (hash stored)</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {member.activeQrCredential ? (
                    <div className="text-sm">
                      <div>
                        Prefix:{" "}
                        <code className="font-mono text-xs">
                          {member.activeQrCredential.credentialPrefix}…
                        </code>
                      </div>
                      <Badge className="mt-1">Active</Badge>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No active QR credential.</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={issueQrMutation.isPending}
                      onClick={() => issueQrMutation.mutate({ data: { memberId: member.id } })}
                    >
                      {member.activeQrCredential ? "Rotate QR" : "Issue QR"}
                    </Button>
                    {member.activeQrCredential ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={revokeQrMutation.isPending}
                        onClick={() =>
                          revokeQrMutation.mutate({
                            data: { memberId: member.id, reason: "Revoked from profile" },
                          })
                        }
                      >
                        <ShieldOff className="size-4" aria-hidden="true" />
                        Revoke
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            </PermissionGuard>
          </div>
        ) : null}

        {tab === "personal" ? (
          <Card>
            <CardContent className="grid gap-4 pt-6 sm:grid-cols-2 text-sm">
              <div><span className="text-muted-foreground">First Name:</span> {member.firstName}</div>
              <div><span className="text-muted-foreground">Last Name:</span> {member.lastName || "—"}</div>
              <div><span className="text-muted-foreground">Primary Phone:</span> {member.primaryPhone ?? "—"}</div>
              <div><span className="text-muted-foreground">Email:</span> {permissions.canViewSensitive ? (member.email ?? "—") : "Restricted"}</div>
              <div><span className="text-muted-foreground">National ID:</span> {permissions.canViewSensitive ? (member.nationalId ?? "—") : "Restricted"}</div>
              <div><span className="text-muted-foreground">Date of Birth:</span> {member.dateOfBirth ?? "—"}</div>
              <div><span className="text-muted-foreground">Gender:</span> {member.gender ?? "—"}</div>
              <div><span className="text-muted-foreground">Address:</span> {permissions.canViewSensitive ? (member.address ?? "—") : "Restricted"}</div>
              <div><span className="text-muted-foreground">Emergency Contact:</span> {permissions.canViewSensitive ? (member.emergencyContactName ?? "—") : "Restricted"}</div>
              <div><span className="text-muted-foreground">Emergency Phone:</span> {permissions.canViewSensitive ? (member.emergencyContactPhone ?? "—") : "Restricted"}</div>
              <div className="sm:col-span-2"><span className="text-muted-foreground">Notes:</span> {member.notes ?? "—"}</div>
            </CardContent>
          </Card>
        ) : null}

        {tab === "current" ? (
          <Card>
            <CardContent className="pt-6 text-sm">
              {currentSubscription ? (
                <div className="space-y-2">
                  <div className="font-medium text-base">{currentSubscription.planName}</div>
                  <div>Code: <span className="font-mono">{currentSubscription.subscriptionNumber}</span></div>
                  <div>Dates: {currentSubscription.startDate} → {currentSubscription.endDate}</div>
                  <div>Branch: {currentSubscription.branchName}</div>
                  <div>Status: <Badge className="capitalize">{currentSubscription.status}</Badge></div>
                  {permissions.canViewPayments && currentSubscription.finalPrice ? (
                    <div>Price: {currentSubscription.finalPrice} {currentSubscription.currencyCode}</div>
                  ) : null}
                </div>
              ) : (
                <p className="text-muted-foreground">No current subscription.</p>
              )}
            </CardContent>
          </Card>
        ) : null}

        {tab === "subscriptions" ? (
          <Card>
            <CardContent className="pt-6">
              {subscriptions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No subscriptions found.</p>
              ) : (
                <div className="space-y-2">
                  {subscriptions.map((s) => (
                    <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                      <div>
                        <Link
                          to="/subscriptions/$subscriptionId"
                          params={{ subscriptionId: s.id }}
                          className="font-medium text-primary hover:underline"
                        >
                          {s.subscriptionNumber} — {s.planName}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {s.startDate} → {s.endDate} · {s.branchName}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {permissions.canViewPayments && s.finalPrice ? (
                          <span className="font-mono text-xs">
                            {s.finalPrice} {s.currencyCode}
                          </span>
                        ) : null}
                        <Badge variant="outline" className="capitalize">{s.status}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}

        {tab === "payments" && permissions.canViewPayments ? (
          <Card>
            <CardContent className="pt-6">
              {payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No payments recorded.</p>
              ) : (
                <div className="space-y-2">
                  {payments.map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                      <div>
                        <Link
                          to="/payments/$paymentId"
                          params={{ paymentId: p.id }}
                          className="font-medium text-primary hover:underline"
                        >
                          {p.paymentNumber}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {p.subscriptionNumber} · {p.methodName}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs">
                          {p.amount} {p.currencyCode}
                        </span>
                        <Badge variant="outline" className="capitalize">{p.status}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}

        {tab === "attendance" && permissions.canViewAttendance ? (
          <Card>
            <CardContent className="pt-6">
              {attendance.length === 0 ? (
                <p className="text-sm text-muted-foreground">No attendance records.</p>
              ) : (
                <div className="space-y-2">
                  {attendance.map((a) => (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                      <div>
                        <span className="font-medium">{a.branchName}</span>
                        <p className="text-xs text-muted-foreground">
                          In: {new Date(a.checkInAt).toLocaleString()}
                          {a.checkOutAt ? ` · Out: ${new Date(a.checkOutAt).toLocaleString()}` : " · Open session"}
                        </p>
                      </div>
                      <Badge variant="secondary" className="capitalize">{a.entryMethod}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}

        {tab === "activity" ? (
          <Card>
            <CardContent className="pt-6">
              {activityTimeline.length === 0 ? (
                <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {activityTimeline.map((l) => (
                    <div key={l.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
                      <span className="font-mono text-xs">{l.action}</span>
                      <span className="text-xs text-muted-foreground">
                        {l.actorName} · {new Date(l.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}

        <Dialog
          open={statusDialog !== null}
          onOpenChange={(open) => {
            if (!open) setStatusDialog(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="capitalize">Set member status to {statusDialog}</DialogTitle>
              <DialogDescription>
                A reason is required and recorded in the immutable audit log.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="status-reason">Reason</Label>
              <Textarea
                id="status-reason"
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="Enter reason (minimum 3 characters)"
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setStatusDialog(null)}>
                Cancel
              </Button>
              <Button
                disabled={statusMutation.isPending || statusReason.trim().length < 3}
                onClick={() => {
                  if (!statusDialog) return;
                  statusMutation.mutate({
                    data: { memberId: member.id, status: statusDialog, reason: statusReason.trim() },
                  });
                }}
              >
                Confirm
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
