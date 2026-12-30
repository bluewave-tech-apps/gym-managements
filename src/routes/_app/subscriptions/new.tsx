import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { SubscriptionWizard } from "@/features/subscriptions/components/subscription-wizard";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";

const searchSchema = z.object({
  memberId: z.string().uuid().optional(),
});

export const Route = createFileRoute("/_app/subscriptions/new")({
  validateSearch: searchSchema,
  head: () => ({ meta: [{ title: `Create Subscription · ${APP_NAME}` }] }),
  component: NewSubscriptionPage,
});

function NewSubscriptionPage() {
  const { t } = useI18n();
  useDocumentTitle("subscriptions.new");
  const { memberId } = Route.useSearch();

  return (
    <ProtectedRoute permission="subscriptions.create" screenCode="SCR-SUB-02">
      <div className="space-y-6 max-w-4xl">
        <PageHeader
          title={t("subscriptions.new")}
          description={t("subscriptions.newSubtitle")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/subscriptions">
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                {t("subscriptions.title")}
              </Link>
            </Button>
          }
        />
        <SubscriptionWizard defaultMemberId={memberId} />
      </div>
    </ProtectedRoute>
  );
}
