import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { MemberRegistrationWizard } from "@/features/members/components/registration-wizard";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/members/new")({
  head: () => ({ meta: [{ title: `Register Member · ${APP_NAME}` }] }),
  component: NewMemberPage,
});

function NewMemberPage() {
  const auth = useAuthorization();
  const { t } = useI18n();
  useDocumentTitle("members.register");

  return (
    <ProtectedRoute permission="members.create" screenCode="SCR-MEM-02">
      <div className="space-y-6">
        <PageHeader
          title={t("members.register")}
          description={t("members.wizard.pageDescription")}
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link to="/members">
                <ArrowLeft className="size-4 rtl:rotate-180" />
                {t("members.wizard.backToMembers")}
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
