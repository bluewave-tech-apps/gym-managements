import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { MemberRegistrationWizard } from "@/features/members/components/registration-wizard";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/members/new")({
  head: () => ({ meta: [{ title: `Register Member · ${APP_NAME}` }] }),
  component: NewMemberPage,
});

function NewMemberPage() {
  const auth = useAuthorization();
  const { t } = useI18n();

  return (
    <ProtectedRoute permission="members.create" screenCode="SCR-MEM-02">
      <div className="space-y-6">
        <PageHeader
          title={t("members.register", "Register Member")}
          description="Complete the 5-step registration workflow. Subscriptions and payments are managed separately."
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link to="/members">
                <ArrowLeft className="size-4 rtl:rotate-180" />
                {t("common.back", "Back to Members")}
              </Link>
            </Button>
          }
        />
        <MemberRegistrationWizard
          branches={auth.accessibleBranches.map((b) => ({ id: b.id, name: b.name }))}
        />
      </div>
    </ProtectedRoute>
  );
}
