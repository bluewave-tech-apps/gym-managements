import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { MemberRegistrationWizard } from "@/features/members/components/registration-wizard";
import { MembersTourMenu } from "@/features/members/onboarding/members-tour-menu";
import { MEMBERS_TOURS } from "@/features/members/onboarding/members-tours";
import { useModuleTour } from "@/components/onboarding/use-module-tour";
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
  const tour = useModuleTour({
    definition: MEMBERS_TOURS["members-register"],
    ready: true,
  });

  return (
    <ProtectedRoute permission="members.create" screenCode="SCR-MEM-02">
      <div className="space-y-6">
        <PageHeader
          title={t("members.register")}
          description={t("members.wizard.pageDescription")}
          actions={
            <div className="flex items-center gap-2">
              <MembersTourMenu
                currentTourId="members-register"
                userId={tour.userId}
                onStartCurrent={() => tour.startTour({ startIndex: 0 })}
              />
              <Button variant="outline" size="sm" asChild>
                <Link to="/members">
                  <ArrowLeft className="size-4 rtl:rotate-180" />
                  {t("members.wizard.backToMembers")}
                </Link>
              </Button>
            </div>
          }
        />
        <MemberRegistrationWizard
          branches={auth.accessibleBranches.map((b) => ({ id: b.id, name: b.name }))}
        />
      </div>
    </ProtectedRoute>
  );
}
