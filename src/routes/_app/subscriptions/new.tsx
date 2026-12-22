import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { SubscriptionWizard } from "@/features/subscriptions/components/subscription-wizard";

const searchSchema = z.object({
  memberId: z.string().uuid().optional(),
});

export const Route = createFileRoute("/_app/subscriptions/new")({
  validateSearch: searchSchema,
  head: () => ({ meta: [{ title: `Create Subscription · ${APP_NAME}` }] }),
  component: NewSubscriptionPage,
});

function NewSubscriptionPage() {
  const { memberId } = Route.useSearch();

  return (
    <ProtectedRoute permission="subscriptions.create" screenCode="SCR-SUB-02">
      <div className="space-y-6 max-w-4xl">
        <PageHeader
          title="Create Subscription"
          description="6-step wizard with immutable plan/price/benefit snapshots and full-payment enforcement."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/subscriptions">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Subscriptions
              </Link>
            </Button>
          }
        />
        <SubscriptionWizard defaultMemberId={memberId} />
      </div>
    </ProtectedRoute>
  );
}
