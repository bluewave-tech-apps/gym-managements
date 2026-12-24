import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Edit, QrCode, RefreshCw, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MemberAvatarUploader } from "@/features/members/components/member-avatar-uploader";
import { MemberQrCardDialog } from "@/features/members/components/member-qr-card";
import {
  MemberAttendanceSummaryPanel,
  MemberQrCredentialsPanel,
} from "@/features/members/components/member-qr-attendance-panels";
import { MemberStatusDialog } from "@/features/members/components/member-status-dialog";
import {
  MemberAddressesPanel,
  MemberConsentsPanel,
  MemberContactsPanel,
  MemberDocumentsPanel,
  MemberEmergencyPanel,
  MemberGuardiansPanel,
  MemberMedicalPanel,
  MemberNotesPanel,
  MemberStatusHistoryPanel,
  MemberTagsControl,
} from "@/features/members/components/profile-tabs-panels";
import { memberProfileQueryOptions } from "@/features/members/queries";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDate, formatLocaleDateTime } from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { issueMemberQrCredentialFn } from "@/server/functions/members";

export const Route = createFileRoute("/_app/members/$memberId")({
  head: () => ({ meta: [{ title: `Member Profile · ${APP_NAME}` }] }),
  component: MemberProfilePage,
});

function MemberProfilePage() {
  const { memberId } = Route.useParams();
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const profileQ = useQuery(memberProfileQueryOptions(memberId));
  const [statusOpen, setStatusOpen] = React.useState(false);
  const [qrToken, setQrToken] = React.useState<string | null>(null);

  const issueQr = useMutation({
    mutationFn: () => issueMemberQrCredentialFn({ data: { memberId } }),
    onSuccess: async (res) => {
      setQrToken(res.rawToken);
      await qc.invalidateQueries({ queryKey: membershipKeys.members.detail(memberId) });
      toast.success("New QR credential issued");
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (profileQ.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  if (profileQ.error || !profileQ.data) {
    return <ErrorState error={profileQ.error ?? new Error("Member not found")} onRetry={() => void profileQ.refetch()} />;
  }

  const { member, permissions, currentSubscription, subscriptions, payments, activityTimeline } =
    profileQ.data;

  return (
    <ProtectedRoute permission="members.view" screenCode="SCR-MEM-03">
      <div className="space-y-6">
        <PageHeader
          title={member.fullName}
          description={`${member.memberNumber} · ${member.registrationBranchName ?? "—"} · ${formatLocaleDate(member.joinedAt ?? member.createdAt, locale)}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/members">
                  <ArrowLeft className="size-4 rtl:rotate-180" />
                  {t("common.back", "Members")}
                </Link>
              </Button>
              <PermissionGuard permission="membership_access.credentials.manage">
                <Button variant="outline" size="sm" disabled={issueQr.isPending} onClick={() => issueQr.mutate()}>
                  <QrCode className="size-4" />
                  {member.activeQrCredential ? "Rotate QR" : "Issue QR"}
                </Button>
              </PermissionGuard>
              <Button variant="outline" size="sm" onClick={() => setStatusOpen(true)}>
                <ShieldAlert className="size-4" />
                {t("members.changeStatus", "Change Status")}
              </Button>
              <PermissionGuard permission="members.update">
                <Button size="sm" asChild>
                  <Link to="/members/$memberId/edit" params={{ memberId }}>
                    <Edit className="size-4" />
                    {t("common.edit", "Edit")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
            <div className="flex flex-wrap items-center gap-4">
              <MemberAvatarUploader
                memberId={memberId}
                fullName={member.fullName}
                signedAvatarUrl={member.signedAvatarUrl}
                canUpload={permissions.canUploadDocuments}
                onUploaded={() => void qc.invalidateQueries({ queryKey: membershipKeys.members.detail(memberId) })}
              />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={member.status === "active" ? "default" : member.status === "suspended" || member.status === "blocked" ? "destructive" : "outline"}>
                    {t(`members.status.${member.status}`, member.status)}
                  </Badge>
                  {member.mergedIntoMemberId ? (
                    <Badge variant="destructive">Merged record</Badge>
                  ) : null}
                  {currentSubscription ? (
                    <Badge variant="secondary">Sub: {currentSubscription.status}</Badge>
                  ) : (
                    <Badge variant="outline">{t("members.noSubscription", "No subscription")}</Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  <span className="font-mono">{member.primaryPhone ?? "—"}</span>
                  {member.email ? ` · ${member.email}` : ""}
                </p>
                <MemberTagsControl
                  memberId={memberId}
                  assignedTagIds={member.tags.map((t) => t.id)}
                  canManage={permissions.canManageTags}
                />
              </div>
            </div>
            <Button variant="ghost" size="icon-sm" onClick={() => void profileQ.refetch()} aria-label="Refresh profile">
              <RefreshCw className="size-4" />
            </Button>
          </CardContent>
        </Card>

        <Tabs defaultValue="overview" className="w-full">
          <TabsList>
            <TabsTrigger value="overview">{t("members.tab.overview", "Overview")}</TabsTrigger>
            <TabsTrigger value="personal">{t("members.tab.personal", "Personal")}</TabsTrigger>
            <TabsTrigger value="contacts">{t("members.tab.contacts", "Contacts")}</TabsTrigger>
            <TabsTrigger value="addresses">{t("members.tab.addresses", "Addresses")}</TabsTrigger>
            <TabsTrigger value="emergency">{t("members.tab.emergency", "Emergency")}</TabsTrigger>
            <TabsTrigger value="guardians">{t("members.tab.guardians", "Guardians")}</TabsTrigger>
            {permissions.canViewMedical ? (
              <TabsTrigger value="medical">{t("members.tab.medical", "Medical")}</TabsTrigger>
            ) : null}
            <TabsTrigger value="documents">{t("members.tab.documents", "Documents")}</TabsTrigger>
            <TabsTrigger value="consents">{t("members.tab.consents", "Consents")}</TabsTrigger>
            <TabsTrigger value="notes">{t("members.tab.notes", "Notes")}</TabsTrigger>
            {permissions.canViewSubscriptions ? (
              <TabsTrigger value="memberships">{t("members.tab.memberships", "Memberships")}</TabsTrigger>
            ) : null}
            {permissions.canViewAttendance ? (
              <TabsTrigger value="attendance">{t("members.tab.attendance", "Attendance")}</TabsTrigger>
            ) : null}
            <TabsTrigger value="qr">{t("members.tab.qr", "QR Credentials")}</TabsTrigger>
            <TabsTrigger value="training">{t("members.tab.training", "Training")}</TabsTrigger>
            {permissions.canViewPayments ? (
              <TabsTrigger value="payments">{t("members.tab.payments", "Payments")}</TabsTrigger>
            ) : null}
            {permissions.canViewHistory ? (
              <TabsTrigger value="history">{t("members.tab.history", "Status History")}</TabsTrigger>
            ) : null}
            {permissions.canViewHistory ? (
              <TabsTrigger value="timeline">{t("members.tab.timeline", "Timeline")}</TabsTrigger>
            ) : null}
          </TabsList>

          <TabsContent value="overview">
            <div className="grid gap-4 md:grid-cols-3">
              <Card>
                <CardHeader><CardTitle className="text-sm">Identity</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <p>Code: <span className="font-mono">{member.memberNumber}</span></p>
                  <p>Status: {t(`members.status.${member.status}`, member.status)}</p>
                  <p>Registered: {formatLocaleDate(member.joinedAt ?? member.createdAt, locale)}</p>
                  <p>Branch: {member.registrationBranchName ?? "—"}</p>
                  <p>Preferred: {member.preferredBranchName ?? "—"}</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-sm">Contact Summary</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <p>Phone: <span className="font-mono">{member.primaryPhone ?? "—"}</span></p>
                  <p>Email: {member.email ?? "—"}</p>
                  <p>Preferred Channel: {member.preferredContactMethod}</p>
                  <p>QR Credential: {member.activeQrCredential ? `Active (${member.activeQrCredential.credentialPrefix}…)` : "Not issued"}</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-sm">Current Subscription (Read-Only)</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  {currentSubscription ? (
                    <>
                      <p className="font-medium">{currentSubscription.planName}</p>
                      <p className="text-xs text-muted-foreground">
                        {currentSubscription.startDate} → {currentSubscription.endDate}
                      </p>
                      <Badge>{currentSubscription.status}</Badge>
                    </>
                  ) : (
                    <p className="text-muted-foreground">{t("members.noSubscription", "No active subscription")}</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="personal">
            <Card>
              <CardHeader><CardTitle className="text-base">Personal Information</CardTitle></CardHeader>
              <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div><span className="text-xs text-muted-foreground">First Name</span><p className="font-medium">{member.firstName}</p></div>
                <div><span className="text-xs text-muted-foreground">Middle Name</span><p className="font-medium">{member.middleName ?? "—"}</p></div>
                <div><span className="text-xs text-muted-foreground">Last Name</span><p className="font-medium">{member.lastName}</p></div>
                <div><span className="text-xs text-muted-foreground">Date of Birth</span><p className="font-medium">{formatLocaleDate(member.dateOfBirth, locale)}</p></div>
                <div><span className="text-xs text-muted-foreground">Gender</span><p className="font-medium">{member.gender ?? "—"}</p></div>
                <div><span className="text-xs text-muted-foreground">Nationality</span><p className="font-medium">{locale === "ar" ? member.nationalityNameAr ?? "—" : member.nationalityNameEn ?? "—"}</p></div>
                <div><span className="text-xs text-muted-foreground">National ID</span><p className="font-mono font-medium">{member.nationalId ?? (permissions.canViewSensitive ? "—" : "Restricted")}</p></div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="contacts">
            <MemberContactsPanel memberId={memberId} canManage={permissions.canManageContacts} />
          </TabsContent>

          <TabsContent value="addresses">
            <MemberAddressesPanel memberId={memberId} canView={permissions.canViewSensitive} canManage={permissions.canManageContacts} />
          </TabsContent>

          <TabsContent value="emergency">
            <MemberEmergencyPanel memberId={memberId} canView={permissions.canViewSensitive} canManage={permissions.canManageContacts} />
          </TabsContent>

          <TabsContent value="guardians">
            <MemberGuardiansPanel memberId={memberId} canManage={permissions.canManageGuardians} />
          </TabsContent>

          {permissions.canViewMedical ? (
            <TabsContent value="medical">
              <MemberMedicalPanel memberId={memberId} canView={permissions.canViewMedical} canUpdate={permissions.canUpdateMedical} />
            </TabsContent>
          ) : null}

          <TabsContent value="documents">
            <MemberDocumentsPanel memberId={memberId} canView={permissions.canViewDocuments} canUpload={permissions.canUploadDocuments} />
          </TabsContent>

          <TabsContent value="consents">
            <MemberConsentsPanel memberId={memberId} canManage={permissions.canManageContacts} />
          </TabsContent>

          <TabsContent value="notes">
            <MemberNotesPanel memberId={memberId} canView={permissions.canViewNotes} canManage={permissions.canManageNotes} />
          </TabsContent>

          {permissions.canViewSubscriptions ? (
            <TabsContent value="memberships">
              <Card>
                <CardHeader><CardTitle className="text-base">Memberships (Read-Only Integration)</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  {subscriptions.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No subscriptions found.</p>
                  ) : (
                    subscriptions.map((s) => (
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                        <div>
                          <Link to="/subscriptions/$subscriptionId" params={{ subscriptionId: s.id }} className="font-medium hover:underline">
                            {s.planName} ({s.subscriptionNumber})
                          </Link>
                          <p className="text-xs text-muted-foreground">{s.branchName} · {s.startDate} → {s.endDate}</p>
                        </div>
                        <Badge variant="outline">{s.status}</Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          ) : null}

          {permissions.canViewAttendance ? (
            <TabsContent value="attendance">
              <MemberAttendanceSummaryPanel memberId={memberId} />
            </TabsContent>
          ) : null}

          <TabsContent value="qr">
            <MemberQrCredentialsPanel
              memberId={memberId}
              memberName={member.fullName}
              memberNumber={member.memberNumber}
              branchName={member.registrationBranchName}
            />
          </TabsContent>

          <TabsContent value="training">
            <Card>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
                  <span>Training Assessments & Programs</span>
                  <div className="flex gap-2">
                    <PermissionGuard permission="training_programs.assessments.view">
                      <Button asChild size="sm" variant="outline">
                        <Link to="/assessments">Assessments</Link>
                      </Button>
                    </PermissionGuard>
                    <PermissionGuard permission="training_programs.assignments.create">
                      <Button asChild size="sm">
                        <Link to="/program-assignments/new">Assign Program</Link>
                      </Button>
                    </PermissionGuard>
                  </div>
                </CardTitle>
              </CardHeader>
              <CardContent className="text-muted-foreground text-sm">
                View this member&apos;s assessments, active personalized program snapshots, workouts,
                and progress from the Training Programs module.
              </CardContent>
            </Card>
          </TabsContent>

          {permissions.canViewPayments ? (
            <TabsContent value="payments">
              <Card>
                <CardHeader><CardTitle className="text-base">Payments History (Read-Only)</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  {payments.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No payments recorded.</p>
                  ) : (
                    payments.map((p) => (
                      <div key={p.id} className="flex items-center justify-between rounded-md border p-2.5 text-sm">
                        <span>{p.paymentNumber} · {p.methodName}</span>
                        <span className="font-mono text-xs">{p.amount} {p.currencyCode} · {p.status}</span>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          ) : null}

          {permissions.canViewHistory ? (
            <TabsContent value="history">
              <MemberStatusHistoryPanel memberId={memberId} canView={permissions.canViewHistory} />
            </TabsContent>
          ) : null}

          {permissions.canViewHistory ? (
            <TabsContent value="timeline">
              <Card>
                <CardHeader><CardTitle className="text-base">Activity Timeline</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  {activityTimeline.map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between rounded-md border p-2.5 text-sm">
                      <span className="font-mono text-xs">{ev.action}</span>
                      <span className="text-xs text-muted-foreground">{ev.actorName} · {formatLocaleDateTime(ev.createdAt, locale)}</span>
                    </div>
                  ))}
                  {activityTimeline.length === 0 ? <p className="text-sm text-muted-foreground">No audit events yet.</p> : null}
                </CardContent>
              </Card>
            </TabsContent>
          ) : null}
        </Tabs>

        <MemberStatusDialog
          open={statusOpen}
          onOpenChange={setStatusOpen}
          memberId={memberId}
          currentStatus={member.status}
          memberName={member.fullName}
        />

        {qrToken ? (
          <MemberQrCardDialog
            open={Boolean(qrToken)}
            onOpenChange={(open) => { if (!open) setQrToken(null); }}
            memberName={member.fullName}
            memberNumber={member.memberNumber}
            branchName={member.registrationBranchName}
            rawToken={qrToken}
          />
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
