import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmployeeDetailTabs } from "@/features/employees/components/employee-detail-tabs";
import {
  ApprovalStatusBadge,
  EmployeeStatusBadge,
  MfaStatusBadge,
} from "@/features/employees/components/employee-status-badges";
import { employeeDetailQueryOptions } from "@/features/employees/queries";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/employees/$employeeId")({
  head: () => ({ meta: [{ title: `Employee Details · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="employees.view">
      <EmployeeDetailPage />
    </ProtectedRoute>
  ),
});

function EmployeeDetailPage() {
  const { employeeId } = Route.useParams();
  const { t } = useI18n();
  const query = useQuery(employeeDetailQueryOptions(employeeId));

  if (query.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-80" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  const detail = query.data;
  return (
    <div className="space-y-6">
      <PageHeader
        title={detail.profile.fullName}
        description={`${detail.profile.employeeNumber} · ${detail.profile.jobTitle}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <EmployeeStatusBadge status={detail.profile.status} />
            <ApprovalStatusBadge status={detail.profile.approvalStatus} />
            <MfaStatusBadge
              enrolled={detail.security.mfaEnrolled}
              hasAccount={Boolean(detail.profile.userId)}
            />
            <Button asChild variant="outline" size="sm">
              <Link to="/employees">
                <ArrowLeft className="size-4" aria-hidden="true" />
                {t("emp.title")}
              </Link>
            </Button>
          </div>
        }
      />
      <EmployeeDetailTabs detail={detail} onRefresh={() => void query.refetch()} />
    </div>
  );
}
