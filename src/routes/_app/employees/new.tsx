import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { EmployeeOnboardingWizard } from "@/features/employees/components/employee-onboarding-wizard";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/employees/new")({
  validateSearch: z.object({
    mode: z.enum(["invite", "direct"]).optional(),
  }),
  head: () => ({ meta: [{ title: `New Employee · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="employees.create">
      <NewEmployeePage />
    </ProtectedRoute>
  ),
});

function NewEmployeePage() {
  const { mode } = Route.useSearch();
  const { t } = useI18n();
  const initialMode = mode === "direct" ? "direct" : "invite";

  return (
    <div className="space-y-6">
      <PageHeader
        title={initialMode === "invite" ? t("emp.wizard.titleInvite") : t("emp.wizard.titleDirect")}
        description={t("emp.wizard.subtitle")}
        actions={
          <Button asChild variant="outline">
            <Link to="/employees">
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t("emp.title")}
            </Link>
          </Button>
        }
      />
      <EmployeeOnboardingWizard initialMode={initialMode} />
    </div>
  );
}
