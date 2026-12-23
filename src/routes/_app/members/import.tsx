import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { MemberImportWizard } from "@/features/members/components/member-import-wizard";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/members/import")({
  head: () => ({ meta: [{ title: `Import Members · ${APP_NAME}` }] }),
  component: ImportMembersPage,
});

function ImportMembersPage() {
  const auth = useAuthorization();
  const { t } = useI18n();
  return (
    <ProtectedRoute permission="members.import" screenCode="SCR-MEM-07">
      <div className="space-y-6">
        <PageHeader
          title={t("members.import", "Import Members")}
          description="Upload CSV or Excel files with column mapping, duplicate checks, partial import, and full audit logging."
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link to="/members">
                <ArrowLeft className="size-4 rtl:rotate-180" />
                {t("common.back", "Back")}
              </Link>
            </Button>
          }
        />
        <MemberImportWizard
          branches={auth.accessibleBranches.map((b) => ({ id: b.id, name: b.name }))}
        />
      </div>
    </ProtectedRoute>
  );
}
