import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MemberForm, type MemberFormValues } from "@/features/members/components/member-form";
import { memberProfileQueryOptions } from "@/features/members/queries";
import { MembersTourMenu } from "@/features/members/onboarding/members-tour-menu";
import { MEMBERS_TOURS } from "@/features/members/onboarding/members-tours";
import { useModuleTour } from "@/components/onboarding/use-module-tour";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { updateMemberFn } from "@/server/functions/members";

export const Route = createFileRoute("/_app/members/$memberId_/edit")({
  head: () => ({ meta: [{ title: `Edit Member · ${APP_NAME}` }] }),
  component: EditMemberPage,
});

function EditMemberPage() {
  const { memberId } = Route.useParams();
  const auth = useAuthorization();
  const { t, locale } = useI18n();
  useDocumentTitle("members.edit");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const profileQ = useQuery(memberProfileQueryOptions(memberId));
  const tour = useModuleTour({
    definition: MEMBERS_TOURS["members-edit"],
    ready: !profileQ.isLoading && Boolean(profileQ.data),
  });

  const updateMutation = useMutation({
    mutationFn: updateMemberFn,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: membershipKeys.members.all() });
      toast.success(t("common.updated"));
      await navigate({ to: "/members/$memberId", params: { memberId } });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (profileQ.isLoading) return <Skeleton className="h-96 w-full" />;
  if (profileQ.error || !profileQ.data) {
    return (
      <ErrorState
        error={profileQ.error ?? new Error(t("members.notFound"))}
        onRetry={() => void profileQ.refetch()}
      />
    );
  }

  const m = profileQ.data.member;

  const handleSubmit = (values: MemberFormValues, confirmDuplicateOverride: boolean) => {
    updateMutation.mutate({
      data: {
        memberId,
        firstName: values.firstName,
        lastName: values.lastName,
        primaryPhone: values.primaryPhone || null,
        alternativePhone: values.alternativePhone || null,
        email: values.email || null,
        nationalId: values.nationalId || null,
        address: values.address || null,
        dateOfBirth: values.dateOfBirth || null,
        gender: values.gender || null,
        emergencyContactName: values.emergencyContactName || null,
        emergencyContactPhone: values.emergencyContactPhone || null,
        notes: values.notes || null,
        confirmDuplicateOverride,
      },
    });
  };

  return (
    <ProtectedRoute permission="members.update" screenCode="SCR-MEM-04">
      <div className="space-y-6">
        <PageHeader
          title={`${t("members.edit")} — ${m.fullName}`}
          description={m.memberNumber}
          actions={
            <div className="flex items-center gap-2" data-tour="members-edit-actions">
              <MembersTourMenu
                currentTourId="members-edit"
                userId={tour.userId}
                onStartCurrent={() => tour.startTour({ startIndex: 0 })}
              />
              <Button variant="outline" size="sm" asChild>
                <Link to="/members/$memberId" params={{ memberId }}>
                  <ArrowLeft className="size-4 rtl:rotate-180" />
                  {t("common.back")}
                </Link>
              </Button>
            </div>
          }
        />
        <div data-tour="members-edit-form">
          <MemberForm
          mode="edit"
          branches={auth.accessibleBranches}
          isPending={updateMutation.isPending}
          initialValues={{
            registrationBranchId: m.registrationBranchId ?? auth.accessibleBranches[0]?.id ?? "",
            firstName: m.firstName,
            lastName: m.lastName,
            primaryPhone: m.primaryPhone ?? "",
            alternativePhone: m.alternativePhone ?? "",
            email: m.email ?? "",
            nationalId: m.nationalId ?? "",
            address: m.address ?? "",
            dateOfBirth: m.dateOfBirth ?? "",
            gender: (m.gender as MemberFormValues["gender"]) ?? "",
            emergencyContactName: m.emergencyContactName ?? "",
            emergencyContactPhone: m.emergencyContactPhone ?? "",
            notes: m.notes ?? "",
          }}
          onSubmit={handleSubmit}
          onCancel={() => void navigate({ to: "/members/$memberId", params: { memberId } })}
        />
        </div>
      </div>
    </ProtectedRoute>
  );
}
