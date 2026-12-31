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
import { MembersTourMenu } from "@/features/members/onboarding/members-tour-menu";
import { MEMBERS_TOURS } from "@/features/members/onboarding/members-tours";
import { useModuleTour } from "@/components/onboarding/use-module-tour";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleDateTime,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { formatStatusLabel } from "@/lib/i18n/index";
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
  useDocumentTitle("members.profile.title");
  const profileQ = useQuery(memberProfileQueryOptions(memberId));
  const [statusOpen, setStatusOpen] = React.useState(false);
  const [qrToken, setQrToken] = React.useState<string | null>(null);
  const tour = useModuleTour({
    definition: MEMBERS_TOURS["members-profile"],
    ready: !profileQ.isLoading && Boolean(profileQ.data),
  });

  const issueQr = useMutation({
    mutationFn: () => issueMemberQrCredentialFn({ data: { memberId } }),
    onSuccess: async (res) => {
      setQrToken(res.rawToken);
      await qc.invalidateQueries({ queryKey: membershipKeys.members.detail(memberId) });
      toast.success(t("members.qr.issued"));
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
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
    return (
      <ErrorState
        error={profileQ.error ?? new Error(t("members.notFound"))}
        onRetry={() => void profileQ.refetch()}
      />
    );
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
            <div className="flex flex-wrap items-center gap-2" data-tour="members-profile-actions">
              <MembersTourMenu
                currentTourId="members-profile"
                userId={tour.userId}
                onStartCurrent={() => tour.startTour({ startIndex: 0 })}
              />
              <Button variant="outline" size="sm" asChild>
                <Link to="/members">
                  <ArrowLeft className="size-4 rtl:rotate-180" />
                  {t("common.back")}
                </Link>
              </Button>
              <PermissionGuard permission="membership_access.credentials.manage">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={issueQr.isPending}
                  onClick={() => issueQr.mutate()}
                >
                  <QrCode className="size-4" />
                  {member.activeQrCredential ? t("members.qr.rotateQr") : t("members.qr.issueQr")}
                </Button>
              </PermissionGuard>
              <Button variant="outline" size="sm" onClick={() => setStatusOpen(true)}>
                <ShieldAlert className="size-4" />
                {t("members.changeStatus")}
              </Button>
              <PermissionGuard permission="members.update">
                <Button size="sm" asChild>
                  <Link to="/members/$memberId/edit" params={{ memberId }}>
                    <Edit className="size-4" />
                    {t("common.edit")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <Card data-tour="members-profile-summary">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
            <div className="flex flex-wrap items-center gap-4">
              <MemberAvatarUploader
                memberId={memberId}
                fullName={member.fullName}
                signedAvatarUrl={member.signedAvatarUrl}
                canUpload={permissions.canUploadDocuments}
                onUploaded={() =>
                  void qc.invalidateQueries({ queryKey: membershipKeys.members.detail(memberId) })
                }
              />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={
                      member.status === "active"
                        ? "default"
                        : member.status === "suspended" || member.status === "blocked"
                          ? "destructive"
                          : "outline"
                    }
                  >
                    {formatStatusLabel(member.status, locale, "members.status")}
                  </Badge>
                  {member.mergedIntoMemberId ? (
                    <Badge variant="destructive">{t("members.profile.mergedRecord")}</Badge>
                  ) : null}
                  {currentSubscription ? (
                    <Badge variant="secondary">
                      {t("members.profile.subBadge", {
                        status: formatStatusLabel(
                          currentSubscription.status,
                          locale,
                          "members.subStatus",
                        ),
                      })}
                    </Badge>
                  ) : (
                    <Badge variant="outline">{t("members.noSubscription")}</Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  <span className="font-mono" dir="ltr">
                    {member.primaryPhone ?? "—"}
                  </span>
                  {member.email ? (
                    <>
                      {" · "}
                      <span dir="ltr">{member.email}</span>
                    </>
                  ) : null}
                </p>
                <MemberTagsControl
                  memberId={memberId}
                  assignedTagIds={member.tags.map((tag) => tag.id)}
                  canManage={permissions.canManageTags}
                />
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => void profileQ.refetch()}
              aria-label={t("members.profile.refreshAria")}
            >
              <RefreshCw className="size-4" />
            </Button>
          </CardContent>
        </Card>

        <Tabs defaultValue="overview" className="w-full">
          <TabsList data-tour="members-profile-tabs">
            <TabsTrigger value="overview">{t("members.tab.overview")}</TabsTrigger>
            <TabsTrigger value="personal">{t("members.tab.personal")}</TabsTrigger>
            <TabsTrigger value="contacts">{t("members.tab.contacts")}</TabsTrigger>
            <TabsTrigger value="addresses">{t("members.tab.addresses")}</TabsTrigger>
            <TabsTrigger value="emergency">{t("members.tab.emergency")}</TabsTrigger>
            <TabsTrigger value="guardians">{t("members.tab.guardians")}</TabsTrigger>
            {permissions.canViewMedical ? (
              <TabsTrigger value="medical">{t("members.tab.medical")}</TabsTrigger>
            ) : null}
            <TabsTrigger value="documents">{t("members.tab.documents")}</TabsTrigger>
            <TabsTrigger value="consents">{t("members.tab.consents")}</TabsTrigger>
            <TabsTrigger value="notes">{t("members.tab.notes")}</TabsTrigger>
            {permissions.canViewSubscriptions ? (
              <TabsTrigger value="memberships">{t("members.tab.memberships")}</TabsTrigger>
            ) : null}
            {permissions.canViewAttendance ? (
              <TabsTrigger value="attendance">{t("members.tab.attendance")}</TabsTrigger>
            ) : null}
            <TabsTrigger value="qr">{t("members.tab.qr")}</TabsTrigger>
            <TabsTrigger value="training">{t("members.tab.training")}</TabsTrigger>
            {permissions.canViewPayments ? (
              <TabsTrigger value="payments">{t("members.tab.payments")}</TabsTrigger>
            ) : null}
            {permissions.canViewHistory ? (
              <TabsTrigger value="history">{t("members.tab.history")}</TabsTrigger>
            ) : null}
            {permissions.canViewHistory ? (
              <TabsTrigger value="timeline">{t("members.tab.timeline")}</TabsTrigger>
            ) : null}
          </TabsList>

          <TabsContent value="overview">
            <div className="grid gap-4 md:grid-cols-3" data-tour="members-profile-overview">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">{t("members.profile.identity")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <p>
                    {t("members.profile.codeLabel")}{" "}
                    <span className="font-mono" dir="ltr">
                      {member.memberNumber}
                    </span>
                  </p>
                  <p>
                    {t("members.profile.statusLabel")}{" "}
                    {formatStatusLabel(member.status, locale, "members.status")}
                  </p>
                  <p>
                    {t("members.profile.registeredLabel")}{" "}
                    {formatLocaleDate(member.joinedAt ?? member.createdAt, locale)}
                  </p>
                  <p>
                    {t("members.profile.branchLabel")} {member.registrationBranchName ?? "—"}
                  </p>
                  <p>
                    {t("members.profile.preferredBranchLabel")} {member.preferredBranchName ?? "—"}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">{t("members.profile.contactSummary")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <p>
                    {t("members.profile.phoneLabel")}{" "}
                    <span className="font-mono" dir="ltr">
                      {member.primaryPhone ?? "—"}
                    </span>
                  </p>
                  <p>
                    {t("members.profile.emailLabel")}{" "}
                    <span dir="ltr">{member.email ?? "—"}</span>
                  </p>
                  <p>
                    {t("members.profile.preferredChannelLabel")}{" "}
                    {t(
                      `members.contactMethod.${member.preferredContactMethod}`,
                      member.preferredContactMethod,
                    )}
                  </p>
                  <p>
                    {t("members.profile.qrCredentialLabel")}{" "}
                    {member.activeQrCredential ? (
                      <>
                        {t("members.profile.qrActive", {
                          prefix: member.activeQrCredential.credentialPrefix,
                        })}
                      </>
                    ) : (
                      t("members.profile.qrNotIssued")
                    )}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">
                    {t("members.profile.currentSubscription")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-1 text-sm">
                  {currentSubscription ? (
                    <>
                      <p className="font-medium">{currentSubscription.planName}</p>
                      <p className="text-xs text-muted-foreground" dir="ltr">
                        {formatLocaleDate(currentSubscription.startDate, locale)} →{" "}
                        {formatLocaleDate(currentSubscription.endDate, locale)}
                      </p>
                      <Badge>
                        {formatStatusLabel(
                          currentSubscription.status,
                          locale,
                          "members.subStatus",
                        )}
                      </Badge>
                    </>
                  ) : (
                    <p className="text-muted-foreground">{t("members.noSubscription")}</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="personal">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("members.profile.personalInfo")}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <span className="text-xs text-muted-foreground">
                    {t("members.profile.firstName")}
                  </span>
                  <p className="font-medium">{member.firstName}</p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">
                    {t("members.profile.middleName")}
                  </span>
                  <p className="font-medium">{member.middleName ?? "—"}</p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">
                    {t("members.profile.lastName")}
                  </span>
                  <p className="font-medium">{member.lastName}</p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">
                    {t("members.profile.dateOfBirth")}
                  </span>
                  <p className="font-medium">{formatLocaleDate(member.dateOfBirth, locale)}</p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">
                    {t("members.profile.gender")}
                  </span>
                  <p className="font-medium">
                    {member.gender ? t(`members.gender.${member.gender}`, member.gender) : "—"}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">
                    {t("members.profile.nationality")}
                  </span>
                  <p className="font-medium">
                    {locale === "ar"
                      ? (member.nationalityNameAr ?? "—")
                      : (member.nationalityNameEn ?? "—")}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">
                    {t("members.profile.nationalId")}
                  </span>
                  <p className="font-mono font-medium" dir="ltr">
                    {member.nationalId ??
                      (permissions.canViewSensitive ? "—" : t("members.profile.restricted"))}
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="contacts">
            <MemberContactsPanel memberId={memberId} canManage={permissions.canManageContacts} />
          </TabsContent>

          <TabsContent value="addresses">
            <MemberAddressesPanel
              memberId={memberId}
              canView={permissions.canViewSensitive}
              canManage={permissions.canManageContacts}
            />
          </TabsContent>

          <TabsContent value="emergency">
            <MemberEmergencyPanel
              memberId={memberId}
              canView={permissions.canViewSensitive}
              canManage={permissions.canManageContacts}
            />
          </TabsContent>

          <TabsContent value="guardians">
            <MemberGuardiansPanel memberId={memberId} canManage={permissions.canManageGuardians} />
          </TabsContent>

          {permissions.canViewMedical ? (
            <TabsContent value="medical">
              <MemberMedicalPanel
                memberId={memberId}
                canView={permissions.canViewMedical}
                canUpdate={permissions.canUpdateMedical}
              />
            </TabsContent>
          ) : null}

          <TabsContent value="documents">
            <MemberDocumentsPanel
              memberId={memberId}
              canView={permissions.canViewDocuments}
              canUpload={permissions.canUploadDocuments}
            />
          </TabsContent>

          <TabsContent value="consents">
            <MemberConsentsPanel memberId={memberId} canManage={permissions.canManageContacts} />
          </TabsContent>

          <TabsContent value="notes">
            <MemberNotesPanel
              memberId={memberId}
              canView={permissions.canViewNotes}
              canManage={permissions.canManageNotes}
            />
          </TabsContent>

          {permissions.canViewSubscriptions ? (
            <TabsContent value="memberships">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    {t("members.profile.membershipsTitle")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {subscriptions.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t("members.profile.noSubscriptions")}
                    </p>
                  ) : (
                    subscriptions.map((s) => (
                      <div
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                      >
                        <div>
                          <Link
                            to="/subscriptions/$subscriptionId"
                            params={{ subscriptionId: s.id }}
                            className="font-medium hover:underline"
                          >
                            {s.planName}{" "}
                            <span dir="ltr">({s.subscriptionNumber})</span>
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            {s.branchName} ·{" "}
                            <span dir="ltr">
                              {formatLocaleDate(s.startDate, locale)} →{" "}
                              {formatLocaleDate(s.endDate, locale)}
                            </span>
                          </p>
                        </div>
                        <Badge variant="outline">
                          {formatStatusLabel(s.status, locale, "members.subStatus")}
                        </Badge>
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
                  <span>{t("members.profile.trainingTitle")}</span>
                  <div className="flex gap-2">
                    <PermissionGuard permission="training_programs.assessments.view">
                      <Button asChild size="sm" variant="outline">
                        <Link to="/assessments">{t("members.profile.assessments")}</Link>
                      </Button>
                    </PermissionGuard>
                    <PermissionGuard permission="training_programs.assignments.create">
                      <Button asChild size="sm">
                        <Link to="/program-assignments/new">
                          {t("members.profile.assignProgram")}
                        </Link>
                      </Button>
                    </PermissionGuard>
                  </div>
                </CardTitle>
              </CardHeader>
              <CardContent className="text-muted-foreground text-sm">
                {t("members.profile.trainingDescription")}
              </CardContent>
            </Card>
          </TabsContent>

          {permissions.canViewPayments ? (
            <TabsContent value="payments">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("members.profile.paymentsTitle")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {payments.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t("members.profile.noPayments")}
                    </p>
                  ) : (
                    payments.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between rounded-md border p-2.5 text-sm"
                      >
                        <span>
                          <span dir="ltr">{p.paymentNumber}</span> · {p.methodName}
                        </span>
                        <span className="font-mono text-xs" dir="ltr">
                          {formatLocaleNumber(p.amount, locale)} {p.currencyCode} ·{" "}
                          {formatStatusLabel(p.status, locale, "payments.status")}
                        </span>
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
                <CardHeader>
                  <CardTitle className="text-base">
                    {t("members.profile.activityTimeline")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {activityTimeline.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between rounded-md border p-2.5 text-sm"
                    >
                      <span className="font-mono text-xs" dir="ltr">
                        {ev.action}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {ev.actorName} · {formatLocaleDateTime(ev.createdAt, locale)}
                      </span>
                    </div>
                  ))}
                  {activityTimeline.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t("members.profile.noAuditEvents")}
                    </p>
                  ) : null}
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
            onOpenChange={(open) => {
              if (!open) setQrToken(null);
            }}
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
