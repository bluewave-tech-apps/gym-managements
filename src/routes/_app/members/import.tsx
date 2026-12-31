import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { MemberImportWizard } from "@/features/members/components/member-import-wizard";
import { MembersTourMenu } from "@/features/members/onboarding/members-tour-menu";
import { MEMBERS_TOURS } from "@/features/members/onboarding/members-tours";
import { useModuleTour } from "@/components/onboarding/use-module-tour";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/members/import")({
  head: () => ({ meta: [{ title: `Import Members · ${APP_NAME}` }] }),
  component: ImportMembersPage,
});

function ImportMembersPage() {
  const auth = useAuthorization();
  const { t } = useI18n();
  useDocumentTitle("members.import");
  const tour = useModuleTour({
    definition: MEMBERS_TOURS["members-import"],
    ready: true,
  });

  return (
    <ProtectedRoute permission="members.import" screenCode="SCR-MEM-07">
      <div className="space-y-6">
        <PageHeader
          title={t("members.import")}
          description={t("members.import.description")}
          actions={
            <div className="flex items-center gap-2">
              <MembersTourMenu
                currentTourId="members-import"
                userId={tour.userId}
                onStartCurrent={() => tour.startTour({ startIndex: 0 })}
              />
              <Button variant="outline" size="sm" asChild>
                <Link to="/members">
                  <ArrowLeft className="size-4 rtl:rotate-180" />
                  {t("common.back")}
                </Link>
              </Button>
            </div>
          }
        />
        <MemberImportWizard
          branches={auth.accessibleBranches.map((b) => ({ id: b.id, name: b.name }))}
        />
      </div>
    </ProtectedRoute>
  );
}
