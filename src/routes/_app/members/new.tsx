import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import {
  IssuedQrTokenBanner,
  MemberForm,
  type MemberFormValues,
} from "@/features/members/components/member-form";
import { useAuthorization } from "@/hooks/use-permission";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { registerMemberFn, type DuplicateWarning } from "@/server/functions/members";

export const Route = createFileRoute("/_app/members/new")({
  head: () => ({ meta: [{ title: `Register Member · ${APP_NAME}` }] }),
  component: NewMemberPage,
});

function NewMemberPage() {
  const auth = useAuthorization();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [warnings, setWarnings] = React.useState<DuplicateWarning[]>([]);
  const [createdInfo, setCreatedInfo] = React.useState<{
    memberId: string;
    memberNumber: string;
    qrToken: string | null;
  } | null>(null);

  const registerMutation = useMutation({
    mutationFn: registerMemberFn,
    onSuccess: async (res) => {
      if (!res.created) {
        setWarnings(res.warnings);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: membershipKeys.members.all() });
      toast.success(`Member ${res.memberNumber} registered`);
      if (res.issuedQrToken) {
        setCreatedInfo({
          memberId: res.memberId,
          memberNumber: res.memberNumber,
          qrToken: res.issuedQrToken,
        });
      } else {
        await navigate({ to: "/members/$memberId", params: { memberId: res.memberId } });
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handleSubmit = (values: MemberFormValues, confirmDuplicateOverride: boolean) => {
    registerMutation.mutate({
      data: {
        registrationBranchId: values.registrationBranchId,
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
        sendInvitation: values.sendInvitation,
        issueQrCredential: values.issueQrCredential,
        confirmDuplicateOverride,
      },
    });
  };

  return (
    <ProtectedRoute permission="members.create" screenCode="SCR-MEM-02">
      <div className="space-y-6 max-w-3xl">
        <PageHeader
          title="Register Member"
          description="Create a new gym member profile with optional QR credential issuance."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/members">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to Members
              </Link>
            </Button>
          }
        />

        {createdInfo ? (
          <div className="space-y-4">
            {createdInfo.qrToken ? <IssuedQrTokenBanner token={createdInfo.qrToken} /> : null}
            <div className="flex gap-2">
              <Button asChild>
                <Link to="/members/$memberId" params={{ memberId: createdInfo.memberId }}>
                  Open Member Profile ({createdInfo.memberNumber})
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/subscriptions/new" search={{ memberId: createdInfo.memberId }}>
                  Create Subscription
                </Link>
              </Button>
            </div>
          </div>
        ) : (
          <MemberForm
            mode="create"
            branches={auth.accessibleBranches}
            isPending={registerMutation.isPending}
            duplicateWarnings={warnings}
            onClearWarnings={() => setWarnings([])}
            onSubmit={handleSubmit}
            onCancel={() => void navigate({ to: "/members" })}
          />
        )}
      </div>
    </ProtectedRoute>
  );
}
