import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/shared/error-state";
import { useI18n } from "@/lib/i18n";
import { getSelfCheckinSuccessRecordFn } from "@/server/functions/member-portal";

export const Route = createFileRoute("/_portal/portal/check-in/success/$recordId")({
  head: () => ({ meta: [{ title: `Check-in Confirmed · ${APP_NAME}` }] }),
  component: CheckinSuccessDetailPage,
});

function CheckinSuccessDetailPage() {
  const { recordId } = Route.useParams();
  const { locale, t } = useI18n();

  const q = useQuery({
    queryKey: ["portal", "checkin-record", recordId],
    queryFn: () => getSelfCheckinSuccessRecordFn({ data: { recordId } }),
  });

  if (q.isLoading) return <Skeleton className="h-72 w-full rounded-2xl" />;
  if (q.isError || !q.data) {
    return (
      <ErrorState
        error={q.error}
        onRetry={() => void q.refetch()}
      />
    );
  }

  const r = q.data;
  const fmtTime = (iso: string) =>
    new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));

  return (
    <Card className="mx-auto max-w-md border-emerald-500/30 shadow-lg">
      <CardContent className="space-y-5 p-6 text-center">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-9" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-emerald-700 dark:text-emerald-300">
            {t("checkin.state.successTitle")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("checkin.state.successSubtitle")}</p>
        </div>

        <dl className="divide-y rounded-xl border bg-muted/30 text-start text-sm">
          <div className="flex justify-between px-4 py-2.5">
            <dt className="text-muted-foreground">{t("checkin.meta.member")}</dt>
            <dd className="font-semibold">{r.memberName}</dd>
          </div>
          <div className="flex justify-between px-4 py-2.5">
            <dt className="text-muted-foreground">{t("checkin.meta.branch")}</dt>
            <dd className="font-medium">{r.branchName}</dd>
          </div>
          <div className="flex justify-between px-4 py-2.5">
            <dt className="text-muted-foreground">{t("checkin.meta.time")}</dt>
            <dd className="font-medium">{fmtTime(r.checkInAt)}</dd>
          </div>
          {r.subscription ? (
            <>
              <div className="flex justify-between px-4 py-2.5">
                <dt className="text-muted-foreground">{t("checkin.meta.status")}</dt>
                <dd>
                  <Badge>{r.subscription.status.toUpperCase()}</Badge>
                </dd>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <dt className="text-muted-foreground">{t("checkin.meta.expiry")}</dt>
                <dd className="font-medium">{r.subscription.endDate}</dd>
              </div>
            </>
          ) : null}
        </dl>

        <Button asChild className="w-full">
          <Link to="/portal">{t("checkin.state.openPortal")}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
